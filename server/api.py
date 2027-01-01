"""Same-origin FastAPI service. Files are only served after an ownership or capability check."""

import hashlib
import importlib.util
import io
import json
import logging
import os
import re
import secrets
import shutil
import smtplib
import ssl
import tempfile
import time
import zipfile
from collections import Counter, defaultdict, deque
from contextlib import asynccontextmanager
from email.message import EmailMessage
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

import psutil
import qrcode
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete, func, inspect, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import enhancement, jobs, media, photo, vectors
from . import types_api as t
from .db import (
    PUBLIC,
    ROOT,
    STORE,
    WORK,
    Asset,
    Backup,
    Challenge,
    Db,
    Event,
    Exhibit,
    Job,
    Link,
    Record,
    Role,
    Session,
    Share,
    User,
    Version,
    migrate,
    now,
    uid,
)
from .jobs import note, source

PROD = os.getenv("ERTH_ENV") == "production"
ORIGIN = os.getenv("ERTH_ORIGIN", "").rstrip("/")
if PROD and not ORIGIN.startswith("https://"):
    raise RuntimeError("Set ERTH_ORIGIN to an HTTPS origin")
PWH = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
COOKIE = "__Host-erth" if PROD else "erth"


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def fail(code, status=400):
    raise HTTPException(status, code)


def fields(obj, *names):
    return {k: getattr(obj, k) for k in names}


def row(obj, *exclude):
    return {k.key: getattr(obj, k.key) for k in inspect(obj).mapper.column_attrs if k.key not in exclude}


def connection():
    with Db() as db:
        yield db


DB = Annotated[DBSession, Depends(connection)]


def current(request: Request, db: DB):
    token = request.cookies.get(COOKIE, "")
    if token:
        s = db.scalar(select(Session).where(Session.token == digest(token), Session.expires > now()))
        if s and s.owner:
            u = db.get(User, s.owner)
            if u and u.active:
                request.state.session = s.id
                return u


def user(u: Annotated[User | None, Depends(current)]):
    if not u:
        fail("login", 401)
    return u


U = Annotated[User, Depends(user)]


def permit(db, u, perm):
    if perm not in db.get(Role, u.role).permissions:
        fail("denied", 403)


def owned(db, cls, key, u):
    obj = db.get(cls, key) if key else None
    if not obj or obj.owner != u.id:
        fail("missing", 404)
    return obj


def get_version(db, a, key):
    if not key:
        return
    v = db.get(Version, key)
    if not v or v.asset != a.id:
        fail("missing", 404)
    return v


def profile(u, db):
    if not u:
        return None
    return {
        **fields(u, "id", "email", "name", "role", "verified", "settings", "created"),
        "permissions": db.get(Role, u.role).permissions,
        "quota": jobs.quota(u),
    }


def login_cookie(request, response, u, db):
    if request.cookies.get(COOKIE):
        db.execute(delete(Session).where(Session.token == digest(request.cookies[COOKIE])))
    token = secrets.token_urlsafe(48)
    age = 7 * 86400 if u.role == "guest" else 30 * 86400
    db.add(
        Session(
            owner=u.id,
            token=digest(token),
            expires=now() + age,
            client=request.headers.get("user-agent", "")[:150],
        )
    )
    response.set_cookie(COOKIE, token, max_age=age, httponly=True, secure=PROD, samesite="lax", path="/")
    note(db, u.id, "login")
    db.commit()
    return profile(u, db)


def mail_on():
    return bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_FROM") and ORIGIN)


def challenge(db, u, purpose):
    if not mail_on():
        return False
    token = secrets.token_urlsafe(36)
    db.execute(delete(Challenge).where(Challenge.owner == u.id, Challenge.purpose == purpose))
    db.add(Challenge(owner=u.id, token=digest(token), purpose=purpose, expires=now() + 1800))
    db.commit()
    m = EmailMessage()
    m["From"] = os.environ["SMTP_FROM"]
    m["To"] = u.email
    m["Subject"] = "ERTH | " + ("تأكيد البريد" if purpose == "verify" else "استعادة كلمة المرور")
    m.set_content(
        f"{ORIGIN}/#{purpose}/{token}\n\nرابط خاص، صالح لنصف ساعة. Private link valid for 30 minutes."
    )
    try:
        with smtplib.SMTP(
            os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT", "587")), timeout=10
        ) as client:
            client.starttls(context=ssl.create_default_context())
            if os.getenv("SMTP_USER"):
                client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            client.send_message(m)
        return True
    except (OSError, smtplib.SMTPException):
        return False


@asynccontextmanager
async def lifespan(app):
    migrate()
    enhancement.cleanup_interrupted()
    with Db() as db:
        db.execute(
            update(Job)
            .where(Job.state.in_(["running", "queued"]))
            .values(state="failed", error="restart")
        )
        db.execute(delete(Session).where(Session.expires < now()))
        for guest in db.scalars(
            select(User).where(User.role == "guest", User.created < now() - 7 * 86400)
        ):
            shutil.rmtree(STORE / guest.id, ignore_errors=True)
            db.delete(guest)
        db.commit()
    yield


app = FastAPI(
    title="ERTH",
    version="1.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url="/api/openapi.json",
)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=[urlsplit(ORIGIN).hostname]
    if PROD
    else ["127.0.0.1", "localhost", "testserver", "[::1]"],
)
buckets = defaultdict(deque)
log = logging.getLogger("uvicorn.error")


@app.middleware("http")
async def policy(request, call_next):
    start = time.monotonic()
    path = request.url.path
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        allowed = ORIGIN if PROD else str(request.base_url).rstrip("/")
        if request.headers.get("x-erth") != "1" or (origin and origin != allowed):
            return JSONResponse({"detail": "denied"}, 403)
        sensitive = path.startswith("/api/auth/")
        bucket = buckets[(request.client.host if request.client else "-", sensitive)]
        while bucket and start - bucket[0] > 60:
            bucket.popleft()
        if len(bucket) >= (20 if sensitive else 150):
            return JSONResponse({"detail": "rate"}, 429)
        bucket.append(start)
        limit = (
            jobs.LIMIT + 65536 if path == "/api/upload" or path.startswith("/api/photo/") else 2_000_000
        )
        if (
            not request.headers.get("content-length", "0").isdigit()
            or int(request.headers.get("content-length", 0)) > limit
        ):
            return JSONResponse({"detail": "limit"}, 413)
    res = await call_next(request)
    res.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
            "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
        }
    )
    if path.startswith("/api/"):
        res.headers["Cache-Control"] = "no-store"
        log.info(
            json.dumps(
                dict(
                    method=request.method,
                    status=res.status_code,
                    area=path.split("/")[2],
                    ms=round((time.monotonic() - start) * 1000),
                )
            )
        )
    if PROD:
        res.headers["Strict-Transport-Security"] = "max-age=31536000"
    return res


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "invalid"}, 422)


@app.exception_handler(ValueError)
async def rejected(request, exc):
    code = str(exc)
    if code not in [
        "quota",
        "limit",
        "external",
        "ffmpeg",
        "invalid",
        "codec",
        "format",
        "incompatible",
        "timeout",
        "mask",
        "emptytrace",
        "neural3d",
        "missing3d",
        "busy3d",
        "stereo",
        "duplicateview",
        "ocr",
        "unreadable",
    ]:
        code = "invalid"
    return JSONResponse({"detail": code}, 422)


@app.exception_handler(OSError)
async def storage(request, exc):
    return JSONResponse({"detail": "storage"}, 507)


@app.get("/api/health")
def health(db: DB):
    db.execute(select(1))
    return {
        "database": True,
        "ffmpeg": bool(shutil.which("ffmpeg") and shutil.which("ffprobe")),
        "ocr": bool(
            shutil.which("node")
            and all(
                (ROOT / f"server/ocr/node_modules/{x}/package.json").exists()
                for x in ("tesseract.js", "@tesseract.js-data/ara", "@tesseract.js-data/eng")
            )
        ),
        "speech": bool(
            os.getenv("WHISPER_PATH")
            and Path(os.getenv("WHISPER_PATH")).is_dir()
            and importlib.util.find_spec("faster_whisper")
        ),
        "mail": mail_on(),
        "max": jobs.LIMIT,
        "workers": jobs.CAP,
        "gpu": False,
    }


@app.get("/api/home")
def home(request: Request, db: DB):
    user = current(request, db)
    return {
        "me": profile(user, db),
        "services": health(db),
        "museum": [e.data for e in db.scalars(select(Exhibit).where(Exhibit.visible == True))],
        "stats": {
            "assets": db.scalar(select(func.count()).select_from(Asset).where(Asset.trash == False)),
            "versions": db.scalar(select(func.count()).select_from(Version)),
            "exhibits": db.scalar(
                select(func.count()).select_from(Exhibit).where(Exhibit.visible == True)
            ),
        },
    }


@app.post("/api/auth/guest")
def guest(request: Request, response: Response, db: DB):
    u = current(request, db)
    if u:
        return profile(u, db)
    u = User(name="ERTH", role="guest")
    db.add(u)
    db.flush()
    return login_cookie(request, response, u, db)


@app.post("/api/auth/register")
def register(data: t.Login, request: Request, response: Response, db: DB):
    if not data.name:
        fail("invalid")
    u = current(request, db)
    if u and u.role != "guest":
        fail("denied", 403)
    if not u:
        u = User()
    u.role = "user"
    u.name = data.name
    u.email = data.email.lower()
    u.password = PWH.hash(data.password)
    db.add(u)
    try:
        db.flush()
    except IntegrityError:
        fail("exists", 409)
    db.execute(delete(Session).where(Session.owner == u.id))
    res = login_cookie(request, response, u, db)
    if mail_on():
        res["sent"] = challenge(db, u, "verify")
    return res


@app.post("/api/auth/login")
def signin(data: t.Login, request: Request, response: Response, db: DB):
    u = db.scalar(select(User).where(User.email == data.email.lower()))
    if not u or not u.active:
        fail("credentials", 401)
    try:
        PWH.verify(u.password, data.password)
    except VerificationError:
        fail("credentials", 401)
    if PWH.check_needs_rehash(u.password):
        u.password = PWH.hash(data.password)
    return login_cookie(request, response, u, db)


@app.post("/api/auth/logout")
def logout(request: Request, response: Response, db: DB):
    db.execute(delete(Session).where(Session.token == digest(request.cookies.get(COOKIE, ""))))
    db.commit()
    response.delete_cookie(COOKIE, path="/", secure=PROD, httponly=True, samesite="lax")
    return {"ok": True}


def full(db, a):
    return {
        **row(a, "owner", "dhash"),
        "versions": [
            row(v)
            for v in db.scalars(
                select(Version).where(Version.asset == a.id).order_by(Version.created.desc())
            )
        ],
    }


def item(db, r):
    ids = db.scalars(
        select(Link.asset)
        .join(Asset)
        .where(Link.record == r.id, Asset.trash == False)
        .order_by(Link.position)
    ).all()
    return {**row(r, "owner"), "items": ids}


def catalog(db, u):
    return [
        item(db, r)
        for r in db.scalars(select(Record).where(Record.owner == u.id).order_by(Record.created.desc()))
    ]


def brief(a):
    return row(a, "owner", "dhash", "transcript")


@app.get("/api/library")
def library(
    db: DB,
    u: U,
    q: str = Query("", max_length=200),
    kind: str = "",
    trash: bool = False,
    favorite: bool = False,
    sort: str = "new",
    similar: str = "",
    folder: str = "",
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):
    filt = [Asset.owner == u.id, Asset.trash == trash]
    if kind:
        filt.append(Asset.kind == kind)
    if favorite:
        filt.append(Asset.favorite == True)
    if folder:
        filt.append(Asset.folder == folder)
    if q:
        for term in q.lower().split()[:10]:
            filt.append(
                or_(
                    *(
                        func.lower(col).contains(term, autoescape=True)
                        for col in [
                            Asset.name,
                            Asset.tags,
                            Asset.notes,
                            Asset.date,
                            Asset.source,
                            Asset.place,
                            Asset.transcript,
                            Asset.folder,
                            Asset.ext,
                        ]
                    )
                )
            )
    order = {"old": Asset.created, "name": Asset.name, "size": Asset.size.desc()}.get(
        sort, Asset.created.desc()
    )
    query = select(Asset).where(*filt).order_by(order, Asset.id)
    if similar:
        a = owned(db, Asset, similar, u)

        def distance(b):
            if a.sha == b.sha:
                return 0
            return (int(a.dhash, 16) ^ int(b.dhash, 16)).bit_count() if a.dhash and b.dhash else 65

        found = sorted(
            (b for b in db.scalars(query) if b.id != a.id and distance(b) <= 14), key=distance
        )
        total = len(found)
        items = found[offset : offset + limit]
    else:
        total = db.scalar(select(func.count()).select_from(Asset).where(*filt))
        items = db.scalars(query.offset(offset).limit(limit))
    return {"items": [brief(a) for a in items], "total": total}


@app.get("/api/dashboard")
def dashboard(db: DB, u: U):
    kinds = dict(
        db.execute(
            select(Asset.kind, func.count())
            .where(Asset.owner == u.id, Asset.trash == False)
            .group_by(Asset.kind)
        ).all()
    )
    backup = db.scalar(select(Backup).where(Backup.owner == u.id).order_by(Backup.created.desc()))
    return {
        "kinds": kinds,
        "used": jobs.used(db, u.id),
        "quota": jobs.quota(u),
        "backup": backup.created if backup else None,
        "versions": db.scalar(
            select(func.count())
            .select_from(Version)
            .join(Asset)
            .where(Asset.owner == u.id, Asset.trash == False)
        ),
        "jobs": [
            row(j, "owner")
            for j in db.scalars(
                select(Job).where(Job.owner == u.id).order_by(Job.created.desc()).limit(50)
            )
        ],
        "events": [
            row(e, "owner")
            for e in db.scalars(
                select(Event).where(Event.owner == u.id).order_by(Event.created.desc()).limit(50)
            )
        ],
        "recent": [
            brief(a)
            for a in db.scalars(
                select(Asset)
                .where(Asset.owner == u.id, Asset.trash == False)
                .order_by(Asset.created.desc())
                .limit(8)
            )
        ],
        "favorites": [
            brief(a)
            for a in db.scalars(
                select(Asset)
                .where(Asset.owner == u.id, Asset.favorite == True, Asset.trash == False)
                .limit(8)
            )
        ],
        "records": catalog(db, u),
    }


@app.post("/api/seen")
def seen(db: DB, u: U):
    db.execute(update(Event).where(Event.owner == u.id).values(seen=True))
    db.commit()
    return {"ok": True}


def ingest(db, u, fp, name, hint):
    safe = re.sub(r'[\x00-\x1f<>:"/\\|?*\u202a-\u202e]', "_", name).strip()[-190:]
    ext = Path(safe).suffix.lower()[1:]
    if ext not in set(media.IMAGE_EXT) | media.VIDEO | media.AUDIO | media.MODEL | {"pdf"}:
        fail("format", 415)
    with tempfile.TemporaryDirectory(dir=WORK) as tmp:
        file = Path(tmp) / ("original." + ext)
        with file.open("wb") as dest:
            while chunk := fp.read(1024**2):
                if dest.tell() + len(chunk) > jobs.LIMIT:
                    fail("limit", 413)
                dest.write(chunk)
        size = file.stat().st_size
        if not size:
            fail("invalid")
        if shutil.disk_usage(STORE).free < max(250_000_000, size * 3):
            fail("storage", 507)
        sha = media.sha256(file)
        existing = db.scalar(
            select(Asset).where(Asset.owner == u.id, Asset.sha == sha, Asset.trash == False)
        )
        if existing:
            return {**full(db, existing), "duplicate": True}
        res = jobs.launch({"inspect": True, "path": str(file), "hint": hint}, tmp)
        with jobs.LOCK:
            if jobs.used(db, u.id) + size > jobs.quota(u):
                fail("quota", 413)
            a = Asset(id=uid(), owner=u.id, name=safe, size=size, ext=ext, sha=sha, **res)
            folder = source(a).parent
            folder.mkdir(parents=True)
            try:
                shutil.move(file, source(a))
                thumb = Path(tmp) / "thumb.webp"
                if thumb.is_file():
                    shutil.move(thumb, folder / thumb.name)
                db.add(a)
                note(db, u.id, "upload", a.id)
                db.commit()
            except Exception:
                shutil.rmtree(folder, ignore_errors=True)
                raise
        return full(db, a)


@app.post("/api/upload")
def upload(db: DB, u: U, file: UploadFile = File(...), hint: str = ""):
    return ingest(db, u, file.file, file.filename or "", hint)


@app.post("/api/sample/{kind}")
def sample(kind: str, db: DB, u: U):
    samples = {
        "image": "sanaa.webp",
        "audio": "voice.wav",
        "document": "page.png",
        "video": "film.mp4",
        "model": "vessel.obj",
        "damaged": "aged.jpg",
    }
    samples["product"] = "product.webp"
    name = samples.get(kind)
    if not name:
        fail("missing", 404)
    with (PUBLIC / "media" / name).open("rb") as fp:
        res = ingest(db, u, fp, name, kind)
    a = owned(db, Asset, res["id"], u)
    if not res.get("duplicate"):
        a.source = "ERTH · عيّنة تعليمية / Teaching sample"
        a.rights = "ERTH"
        db.commit()
    return full(db, a)


@app.get("/api/asset/{key}")
def asset(key: str, db: DB, u: U):
    return full(db, owned(db, Asset, key, u))


@app.patch("/api/asset/{key}")
def edit(key: str, data: t.Meta, db: DB, u: U):
    a = owned(db, Asset, key, u)
    for k, v in data.model_dump(exclude_none=True).items():
        setattr(a, k, v)
    if data.trash:
        with jobs.LOCK:
            db.execute(delete(Share).where(Share.owner == u.id, Share.asset == a.id))
            active = db.scalars(enhancement.active_query(u.id).where(Job.asset == a.id)).all()
            for job in active:
                job.state = "cancelled"
                note(db, u.id, "cancelled", a.id)
            note(db, u.id, "trash", a.id)
            db.commit()
            for job in active:
                enhancement.cancel(job.id)
    else:
        db.commit()
    return full(db, a)


@app.delete("/api/asset/{key}")
def purge(key: str, db: DB, u: U):
    a = owned(db, Asset, key, u)
    if not a.trash:
        fail("denied", 403)
    with jobs.LOCK:
        folder = source(a).parent
        db.delete(a)
        db.commit()
        shutil.rmtree(folder, ignore_errors=True)
    return {"ok": True}


@app.post("/api/asset/{key}/copy")
def copy(key: str, db: DB, u: U):
    a = owned(db, Asset, key, u)
    with jobs.LOCK:
        if jobs.used(db, u.id) + a.size > jobs.quota(u):
            fail("quota", 413)
        b = Asset(id=uid(), **row(a, "id", "created", "name"), name="(2) " + a.name[:196])
        source(b).parent.mkdir()
        for p in (source(a), source(a).parent / "thumb.webp"):
            if p.exists():
                shutil.copyfile(p, source(b).parent / p.name)
        db.add(b)
        db.commit()
        return full(db, b)


def export_stem(value):
    name = re.sub(r'[\x00-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]', "_", value)
    name = re.sub(r"\.(jpe?g|webp|tiff?|png|bmp|svg|pdf)$", "", name.strip(), flags=re.I)
    return name[:90].strip(". ") or "ERTH"


def deliver(a, v=None, download=False):
    path = source(a, v)
    if not path.is_file():
        fail("missing", 404)
    ext = v.ext if v else a.ext
    name = re.sub(r'[\\/:*?"<>|\n\r]', "_", a.name)
    name = re.sub(r"\.[^.]{1,8}$", "", name) + ("-ERTH" if v else "") + "." + ext
    if download and v and (v.report or {}).get("exportName"):
        name = export_stem(v.report["exportName"]) + "." + ext
    mime = {
        "obj": "text/plain",
        "glb": "model/gltf-binary",
        "gltf": "model/gltf+json",
        "ply": "application/octet-stream",
        "weba": "audio/webm",
        "webm": a.kind + "/webm",
        "wav": "audio/wav",
        "m4a": "audio/mp4",
        "flac": "audio/flac",
        "mp3": "audio/mpeg",
        "mp4": "video/mp4",
        "webp": "image/webp",
        "svg": "image/svg+xml",
        "pdf": "application/pdf",
        "ogg": "audio/ogg",
    }.get(ext)
    return FileResponse(
        path,
        media_type=mime,
        filename=name,
        content_disposition_type="attachment" if download else "inline",
    )


@app.get("/api/file/{key}")
def file(
    key: str, db: DB, u: U, v: str = "", thumb: bool = False, download: bool = False, stage: int = -1
):
    a = owned(db, Asset, key, u)
    ver = get_version(db, a, v)
    if stage >= 0 and ver:
        f = source(a, ver).parent / f"stage-{stage}.webp"
        if not f.is_file():
            fail("missing", 404)
        return FileResponse(f, media_type="image/webp")
    if thumb:
        f = source(a).parent / "thumb.webp"
        if f.is_file():
            return FileResponse(f, media_type="image/webp")
    return deliver(a, ver, download)


@app.get("/api/qr/{key}")
def qr(key: str, db: DB, u: U, request: Request):
    a = owned(db, Asset, key, u)
    b = io.BytesIO()
    qrcode.make((ORIGIN or str(request.base_url).rstrip("/")) + "/#passport/" + a.id).save(
        b, format="PNG"
    )
    return Response(b.getvalue(), media_type="image/png")


@app.post("/api/asset/{key}/verify")
def integrity(key: str, db: DB, u: U):
    a = owned(db, Asset, key, u)
    return {"ok": source(a).exists() and media.sha256(source(a)) == a.sha}


def image_source(db, u, key, version=""):
    a = owned(db, Asset, key, u)
    if a.ext not in media.IMAGE_EXT or a.trash:
        fail("incompatible")
    v = get_version(db, a, version)
    if v and v.ext not in media.IMAGE_EXT:
        fail("incompatible")
    info = v.report if v else a.info
    if info["width"] * info["height"] > 16_000_000 or max(info["width"], info["height"]) > 8192:
        fail("limit")
    return source(a, v), info


@app.post("/api/photo/{key}/cancel-enhance")
def cancel_enhance(key: str, u: U, token: str = Form(..., pattern=r"^[a-f0-9]{32}$")):
    from . import upscale

    return {"cancelled": upscale.cancel((u.id, key, token))}


@app.post("/api/photo/{key}/enhance")
def enhance_image(
    key: str,
    db: DB,
    u: U,
    v: str = Form(""),
    scale: str = Form("2"),
    method: str = Form("esrgan"),
    strength: int = Form(85, ge=1, le=100),
    token: str | None = Form(None, pattern=r"^[a-f0-9]{32}$"),
    background: bool = Form(False),
    file: UploadFile | None = File(None),
):
    from . import upscale

    path, info = image_source(db, u, key, v)
    size = upscale.dimensions(info["width"], info["height"], scale, method)

    if background:
        if not file or not token:
            fail("invalid", 422)
        asset = owned(db, Asset, key, u)
        name = export_stem(asset.name)[:70] + "-ERTH-" + str(size[0])
        try:
            job = enhancement.enqueue(
                db,
                u,
                asset,
                v,
                token,
                file.file,
                (info["width"], info["height"]),
                size,
                method,
                strength,
                scale,
                name,
            )
        except ValueError as exc:
            if str(exc) == "busySR":
                fail("busySR", 429)
            if str(exc) == "quota":
                fail("quota", 413)
            raise
        return row(job, "owner")
    ticket = (u.id, key, token or uid())

    async def response():
        stop = upscale.register(ticket)
        parts = upscale.stream(path, size, method, strength, wait=2.5, stop=stop)
        try:
            while (part := await run_in_threadpool(next, parts, None)) is not None:
                yield part
        finally:
            stop.set()
            upscale.release(ticket)
            parts.close()

    return StreamingResponse(
        response(), media_type="application/octet-stream", headers={"X-Accel-Buffering": "no"}
    )


def store_photo_version(db, u, a, target, values):
    with jobs.LOCK:
        if jobs.used(db, u.id) + values["size"] > jobs.quota(u):
            fail("quota", 413)
        v = Version(id=uid(), asset=a.id, **values)
        folder = source(a, v).parent
        folder.mkdir()
        try:
            shutil.move(target, source(a, v))
            db.add(v)
            note(db, u.id, "done", a.id)
            db.commit()
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        return row(v)


@app.post("/api/photo/{key}/enhanced-version")
def keep_enhanced(
    key: str,
    db: DB,
    u: U,
    file: UploadFile = File(...),
    v: str = Form(""),
    scale: str = Form("2"),
    method: str = Form("esrgan"),
    strength: int = Form(85, ge=1, le=100),
):
    from PIL import Image

    from . import upscale

    a = owned(db, Asset, key, u)
    _, info = image_source(db, u, key, v)
    size = upscale.dimensions(info["width"], info["height"], scale, method)
    with (
        jobs.GATE,
        tempfile.TemporaryDirectory(dir=WORK) as tmp,
        Image.open(file.file, formats=["PNG"]) as raw,
    ):
        media.require(raw.size == size)
        target = Path(tmp) / "enhanced.png"
        raw.convert("RGBA").save(target, compress_level=3)
        report = dict(
            width=size[0],
            height=size[1],
            mode="RGBA",
            enhancement=method,
            strength=strength if method == "esrgan" else None,
            scale=scale,
        )
        values = dict(
            parent=v or None,
            ext="png",
            size=target.stat().st_size,
            sha=media.sha256(target),
            report=report,
            steps=[dict(op="upscale", value=scale, method=method)],
        )
        return store_photo_version(db, u, a, target, values)


@app.post("/api/photo/motion-background")
def motion_background(u: U, file: UploadFile = File(...), method: str = Form("clean")):
    from . import motion

    with jobs.GATE:
        return Response(motion.refine(file.file, method), media_type="image/png")


@app.post("/api/photo/motion-render")
def motion_render(
    u: U,
    file: UploadFile = File(...),
    fmt: str = Form("mp4"),
    fps: int = Form(24, ge=1, le=60),
    rate: int = Form(5500, ge=200, le=40000),
):
    from . import motion

    with jobs.GATE:
        data = motion.render(file.file, fmt, fps, rate)
        mime = {"mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm", "gif": "image/gif"}
        return Response(data, media_type=mime[fmt])


@app.post("/api/photo/neural3d")
def neural_model(
    u: U,
    file: UploadFile = File(...),
    quality: str = Form("balanced"),
    detail: bool = Form(True),
    symmetry: bool = Form(False),
    hair: int = Form(0, ge=-1, le=40),
):
    from . import depth, neural3d

    media.require(quality in neural3d.LEVELS)
    if not neural3d.INFERENCE.acquire(blocking=False):
        fail("busy3d", 429)
    try:
        with jobs.GATE:
            image, _ = depth.read(file.file)
            data = neural3d.generate(image, quality, detail, symmetry, hair)
            return Response(data, media_type="model/gltf-binary", headers={"Cache-Control": "no-store"})
    finally:
        neural3d.INFERENCE.release()


@app.post("/api/photo/depth")
def reconstruct(
    u: U,
    files: list[UploadFile] = File(...),
    method: str = Form("hull"),
    rounding: int = Form(65, ge=0, le=100),
    textured: bool = Form(False),
    seating: bool = Form(True),
    hair: int = Form(0, ge=-1, le=40),
    quality: str = Form("balanced"),
):
    import numpy as np

    from . import depth, neural3d

    media.require(2 <= len(files) <= 4 and method in ("hull", "stereo", "fusion"))
    if method == "fusion":
        media.require(quality in neural3d.LEVELS)
    with jobs.GATE:
        images = [depth.read(f.file, trim=method != "stereo") for f in files]
        for i, (img, _) in enumerate(images):
            if any(np.array_equal(img, other) for other, _ in images[:i]):
                fail("duplicateview", 422)
        if method == "stereo":
            return depth.stereo(images)
        if method == "fusion":
            from . import fusion

            if not neural3d.INFERENCE.acquire(blocking=False):
                fail("busy3d", 429)
            try:
                data = fusion.reconstruct(images, quality, hair, seating)
            finally:
                neural3d.INFERENCE.release()
        else:
            data = depth.hull(images, rounding, textured)
        return Response(data, media_type="model/gltf-binary", headers={"Cache-Control": "no-store"})


@app.post("/api/photo/{key}/suggest")
def suggest_photo(key: str, db: DB, u: U, kind: str = "old", v: str = ""):
    path, _ = image_source(db, u, key, v)
    media.require(kind in ("old", "document"))
    with jobs.GATE:
        return photo.suggest(path, kind)


@app.post("/api/photo/{key}/ocr")
def scan_photo(key: str, db: DB, u: U, file: UploadFile = File(...)):
    from PIL import Image

    image_source(db, u, key)
    with (
        jobs.GATE,
        tempfile.TemporaryDirectory(dir=WORK) as folder,
        Image.open(file.file, formats=["PNG"]) as raw,
    ):
        media.require(raw.width * raw.height <= 16_000_000 and max(raw.size) <= 8192, "limit")
        im = raw.convert("RGBA")
        base = Image.new("RGB", im.size, "white")
        base.paste(im, mask=im.getchannel("A"))
        long = max(im.size)
        if long < 1300:
            scale = min(3, 1500 / long)
            base = base.resize(tuple(round(a * scale) for a in im.size), Image.Resampling.LANCZOS)
        path = Path(folder) / "ocr.png"
        base.save(path)
        result = media.ocr(path, path.parent)
        media.require(result["text"].strip(), "unreadable")
        return {**result, "width": base.width, "height": base.height}


@app.post("/api/photo/{key}/render")
def render_layer(key: str, settings: photo.Adjust, db: DB, u: U, v: str = ""):
    path, _ = image_source(db, u, key, v)
    with jobs.GATE:
        buf = io.BytesIO()
        photo.render(path, settings).save(buf, "PNG", compress_level=2)
        return Response(buf.getvalue(), media_type="image/png")


@app.post("/api/photo/{key}/previews")
def preview_styles(key: str, settings: photo.PreviewSet, db: DB, u: U, v: str = ""):
    path, _ = image_source(db, u, key, v)
    with jobs.GATE:
        buf = io.BytesIO()
        photo.previews(path, settings.styles).save(buf, "PNG", compress_level=1)
        return Response(buf.getvalue(), media_type="image/png")


@app.post("/api/photo/{key}/trace", summary="Preview editable SVG layers and gradients")
def preview_vector(key: str, db: DB, u: U, file: UploadFile = File(...), options: str = Form("{}")):
    from PIL import Image

    image_source(db, u, key)
    opts = vectors.Trace.model_validate_json(options)
    with jobs.GATE, Image.open(file.file, formats=["PNG"]) as raw:
        media.require(raw.width * raw.height <= 16_000_000 and max(raw.size) <= 8192, "limit")
        data, _ = vectors.trace(raw.convert("RGBA"), opts)
        return Response(data, media_type="image/svg+xml")


@app.post("/api/photo/{key}/save")
def render_export(
    key: str,
    db: DB,
    u: U,
    file: UploadFile = File(...),
    design: str = Form(...),
    fmt: str = Form(...),
    quality: int = Form(90),
    options: str = Form("{}"),
    resolution: str = Form("native"),
    archive: bool = Form(True),
    filename: str = Form("", max_length=120),
    matte: str = Form("#ffffff", pattern=r"^#[0-9a-fA-F]{6}$"),
):
    a = owned(db, Asset, key, u)
    if a.trash or a.ext not in media.IMAGE_EXT:
        fail("incompatible")
    if len(design) > 950000:
        fail("limit", 413)
    design_obj = photo.Design.model_validate_json(design)
    if design_obj.back.startswith("asset:"):
        image_source(db, u, design_obj.back[6:])
    trace_options = vectors.Trace.model_validate_json(options)
    scene = json.loads(design)
    if len(set(layer.uid for layer in design_obj.layers)) != len(design_obj.layers):
        fail("invalid")
    if sum(l.nw * l.nh for l in design_obj.layers) > 64_000_000:
        fail("limit")
    for layer in design_obj.layers:
        if layer.nw * layer.nh > 16_000_000:
            fail("limit")
        if layer.kind == "photo":
            _, info = image_source(db, u, layer.asset, layer.sourceVersion)
            if (layer.nw, layer.nh) != (info["width"], info["height"]):
                fail("invalid")
        elif layer.asset or layer.sourceVersion:
            fail("invalid")
    if fmt not in photo.FORMATS:
        fail("format")
    with jobs.GATE, tempfile.TemporaryDirectory(dir=WORK) as tmp:
        target = Path(tmp) / ("result." + fmt)
        values = photo.export(file.file, target, fmt, quality, scene, trace_options, resolution, matte)
        if filename:
            values["report"]["exportName"] = export_stem(filename)
        if not archive:
            tmpfile = WORK / (uid() + "." + fmt)
            shutil.move(target, tmpfile)
            return download_temp(
                tmpfile,
                export_stem(filename) + "." + fmt,
                {
                    "png": "image/png",
                    "jpg": "image/jpeg",
                    "webp": "image/webp",
                    "pdf": "application/pdf",
                    "bmp": "image/bmp",
                    "tiff": "image/tiff",
                    "svg": "image/svg+xml",
                }[fmt],
            )
        return store_photo_version(db, u, a, target, values)


@app.post("/api/preview/{key}")
def preview(key: str, data: t.Process, db: DB, u: U):
    a = owned(db, Asset, key, u)
    if a.kind not in ("image", "document") or a.trash:
        fail("incompatible")
    v = get_version(db, a, data.parent)
    payload = data.model_dump()
    media.validate(a.kind, payload["steps"], data.fmt)
    with jobs.GATE:
        im = media.read_image(source(a, v), data.page)
        im.thumbnail((930, 930))
        x = media.rgb(im)
        for s in payload["steps"]:
            if s["op"] != "ocr":
                x = media.apply(x, s)
                if max(x.shape) > 1200:
                    im = media.pil(x)
                    im.thumbnail((960, 960))
                    x = media.rgb(im)
        buf = io.BytesIO()
        media.pil(x).save(buf, "WEBP", quality=87)
        return Response(buf.getvalue(), media_type="image/webp")


@app.post("/api/process/{key}")
def process(key: str, data: t.Process, db: DB, u: U):
    a = owned(db, Asset, key, u)
    if a.trash:
        fail("missing", 404)
    parent = get_version(db, a, data.parent)
    if parent and parent.ext not in media.FORMATS[a.kind]:
        fail("incompatible")
    payload = data.model_dump()
    media.validate(a.kind, payload["steps"], data.fmt)
    if any(s.op == "speech" for s in data.steps) and not health(db)["speech"]:
        fail("speech", 503)
    if any(s.op == "ocr" for s in data.steps) and not health(db)["ocr"]:
        fail("ocr", 503)
    active = db.scalar(
        select(func.count())
        .select_from(Job)
        .where(Job.owner == u.id, Job.state.in_(["running", "queued"]))
    )
    if active >= 20:
        fail("rate", 429)
    j = Job(id=uid(), owner=u.id, asset=a.id, state="queued", total=len(data.steps))
    db.add(j)
    db.commit()
    jobs.POOL.submit(
        jobs.work, j.id, {**payload, "path": str(source(a, parent)), "kind": a.kind}, jobs.quota(u)
    )
    return row(j, "owner")


@app.get("/api/enhancements")
def enhancements(db: DB, u: U):
    query = (
        select(Job, Asset.name)
        .join(Asset, Job.asset == Asset.id)
        .where(
            Job.owner == u.id, Asset.owner == u.id, Asset.trash == False, Job.total == enhancement.TOTAL
        )
        .order_by(Job.created.desc(), Job.id.desc())
        .limit(8)
    )
    return [{**row(job, "owner"), "name": name} for job, name in db.execute(query)]


@app.get("/api/job/{key}/before")
def before_enhancement(key: str, db: DB, u: U):
    job = owned(db, Job, key, u)
    asset = owned(db, Asset, job.asset, u)
    if job.total != enhancement.TOTAL or job.state != "done" or not job.result or asset.trash:
        fail("missing", 404)
    version = get_version(db, asset, job.result)
    path = source(asset, version).parent / "before.webp"
    if not path.is_file():
        fail("missing", 404)
    return FileResponse(path, media_type="image/webp")


@app.get("/api/job/{key}")
def status(key: str, db: DB, u: U):
    return row(owned(db, Job, key, u), "owner")


@app.delete("/api/job/{key}")
def cancel(key: str, db: DB, u: U):
    with jobs.LOCK:
        j = owned(db, Job, key, u)
        if j.state in ("queued", "running"):
            j.state = "cancelled"
            note(db, u.id, "cancelled", j.asset)
            db.commit()
            if j.total == enhancement.TOTAL:
                enhancement.cancel(j.id)
        return row(j, "owner")


@app.post("/api/assist/{key}")
def assist(key: str, data: t.Ask, db: DB, u: U):
    a = owned(db, Asset, key, u)
    m = a.info
    q = data.question.lower()
    if a.kind in ("image", "document"):
        ops = (
            ["shadows", "threshold", "ocr"]
            if a.kind == "document" or re.search("نص|وثيق|ocr|text", q)
            else []
        )
        if not ops:
            if m["brightness"] < 108:
                ops.append("light")
            if m["noise"] > 3 or re.search("ضوضاء|noise", q):
                ops.append("denoise")
            if re.search("خد|scratch", q):
                ops.append("scratch")
            if m["contrast"] < 46:
                ops.append("clahe")
            if m["focus"] < 180:
                ops.append("sharpen")
            if not ops:
                ops = ["restore"]
    elif a.kind == "video":
        ops = ["denoise", "compress"]
    elif a.kind == "audio":
        ops = ["high", "denoise", "normalize"]
    else:
        ops = ["analyze", "simplenormals"]
    text = a.transcript[:12000].strip()
    words = Counter(re.findall(r"[^\W\d_]{4,}", text.lower()))
    sentences = re.split(r"[.!?؟\n]+", text)
    top = sorted(
        enumerate(sentences),
        key=lambda p: sum(words[w] for w in p[1].lower().split()) / max(len(p[1].split()), 1) ** 0.5,
        reverse=True,
    )[:3]
    return {
        "ops": ops,
        "info": m,
        "tags": [w for w, n in words.most_common(5)],
        "summary": " · ".join(s.strip() for i, s in sorted(top) if s.strip())[:500],
    }


@app.post("/api/auth/forgot")
def forgot(data: t.Recover, db: DB):
    if not mail_on():
        fail("mail", 503)
    u = db.scalar(select(User).where(User.email == data.email.lower()))
    if u:
        challenge(db, u, "reset")
    return {"ok": True}


@app.post("/api/auth/confirm")
def confirm(data: t.Recover, db: DB):
    c = db.scalar(
        select(Challenge).where(Challenge.token == digest(data.token), Challenge.expires > now())
    )
    if not c:
        fail("expired")
    u = db.get(User, c.owner)
    if c.purpose == "reset":
        if len(data.password) < 10:
            fail("invalid")
        u.password = PWH.hash(data.password)
        db.execute(delete(Session).where(Session.owner == u.id))
    else:
        u.verified = True
    db.delete(c)
    db.commit()
    return {"ok": True}


@app.get("/api/account")
def account(u: U, request: Request, db: DB):
    return {
        "me": profile(u, db),
        "sessions": [
            dict(row(s, "token", "owner"), current=s.id == request.state.session)
            for s in db.scalars(select(Session).where(Session.owner == u.id, Session.expires > now()))
        ],
        "shares": [
            row(x, "token", "owner")
            for x in db.scalars(select(Share).where(Share.owner == u.id, Share.expires > now()))
        ],
    }


@app.delete("/api/session/{key}")
def revoke_session(key: str, u: U, db: DB):
    db.delete(owned(db, Session, key, u))
    db.commit()
    return {"ok": True}


@app.patch("/api/account")
def update_profile(data: t.Profile, u: U, db: DB):
    if len(json.dumps(data.settings)) > 10000:
        fail("limit")
    u.name = data.name
    u.settings = data.settings
    db.commit()
    return profile(u, db)


@app.delete("/api/account")
def erase(data: t.Recover, u: U, db: DB, response: Response):
    if u.role != "guest":
        try:
            PWH.verify(u.password, data.password)
        except VerificationError:
            fail("credentials", 401)
    with jobs.LOCK:
        active = db.scalars(enhancement.active_query(u.id)).all()
        db.delete(u)
        db.commit()
        for job in active:
            enhancement.cancel(job.id)
        shutil.rmtree(STORE / u.id, ignore_errors=True)
    response.delete_cookie(COOKIE, path="/", secure=PROD, httponly=True)
    return {"ok": True}


@app.get("/api/records")
def records(db: DB, u: U):
    return catalog(db, u)


def save_record(db, u, r, data):
    if data.kind == "organization":
        permit(db, u, "exhibit")
    if len(json.dumps(data.details)) > 80000:
        fail("limit")
    if data.kind == "filter":
        if data.items:
            fail("invalid")
        values = photo.Adjust.model_validate(data.details)
        data.details = values.model_dump(
            exclude={"cut", "seed", "pick", "spill", "tolerance", "feather", "recovery", "strength"}
        )
    if data.kind == "backdrop":
        if len(data.items) == 1:
            image_source(db, u, data.items[0])
            data.details = {}
        elif not data.items and re.fullmatch(r"#[0-9a-fA-F]{6}", str(data.details.get("color", ""))):
            data.details = {"color": data.details["color"]}
        else:
            fail("invalid")
    if data.kind == "workflow":
        steps = data.details.get("steps", [])
        if len(steps) > 30:
            fail("limit")
        for s in steps:
            if t.Step.model_validate(s).op not in media.OPS:
                fail("invalid")
    for asset in data.items:
        owned(db, Asset, asset, u)
    r.kind = data.kind
    r.name = data.name
    r.details = data.details
    db.add(r)
    db.flush()
    db.execute(delete(Link).where(Link.record == r.id))
    for i, key in enumerate(data.items):
        db.add(Link(record=r.id, asset=key, position=i))
    note(db, u.id, "save")
    db.commit()
    return item(db, r)


@app.post("/api/records")
def add_record(data: t.Group, db: DB, u: U):
    return save_record(db, u, Record(owner=u.id), data)


@app.put("/api/records/{key}")
def change_record(key: str, data: t.Group, db: DB, u: U):
    return save_record(db, u, owned(db, Record, key, u), data)


@app.delete("/api/records/{key}")
def delete_record(key: str, db: DB, u: U):
    db.delete(owned(db, Record, key, u))
    db.commit()
    return {"ok": True}


@app.post("/api/share")
def share(data: t.Sharing, db: DB, u: U):
    permit(db, u, "share")
    if bool(data.asset) == bool(data.record):
        fail("invalid")
    if data.asset:
        a = owned(db, Asset, data.asset, u)
        if a.trash:
            fail("missing", 404)
        get_version(db, a, data.version)
    else:
        r = owned(db, Record, data.record, u)
        if r.kind not in ("album", "exhibit") or data.version:
            fail("invalid")
    token = secrets.token_urlsafe(32)
    s = Share(
        owner=u.id,
        token=digest(token),
        asset=data.asset,
        record=data.record,
        version=data.version,
        expires=now() + 3600 * data.hours,
    )
    db.add(s)
    note(db, u.id, "share", data.asset)
    db.commit()
    return {"key": token, "id": s.id, "expires": s.expires}


@app.delete("/api/share/{key}")
def revoke(key: str, db: DB, u: U):
    db.delete(owned(db, Share, key, u))
    db.commit()
    return {"ok": True}


def capability(request, db):
    token = request.query_params.get("t", "")
    s = db.scalar(select(Share).where(Share.token == digest(token), Share.expires > now()))
    if not s or not db.get(User, s.owner).active:
        fail("expired", 404)
    record = db.get(Record, s.record) if s.record else None
    keys = item(db, record)["items"] if record else [s.asset]
    return s, record, keys


@app.get("/api/view")
def public_list(request: Request, db: DB):
    s, r, keys = capability(request, db)
    items = []
    for key in keys:
        a = db.get(Asset, key)
        if a and a.owner == s.owner and not a.trash:
            v = get_version(db, a, s.version)
            items.append({**fields(a, "id", "name", "kind"), "ext": v.ext if v else a.ext})
    return {"name": r.name if r else "ERTH", "items": items, "expires": s.expires}


@app.get("/api/view/{key}")
def public_file(key: str, request: Request, db: DB):
    s, _, keys = capability(request, db)
    a = db.get(Asset, key)
    if not a or key not in keys or a.trash or s.owner != a.owner:
        fail("expired", 404)
    return deliver(a, get_version(db, a, s.version))


def download_temp(file, name, mime):
    return FileResponse(
        file,
        filename=name,
        media_type=mime,
        background=BackgroundTask(Path(file).unlink, missing_ok=True),
    )


def pack(db, u, assets, whole=False):
    out = WORK / (uid() + ".zip")
    if shutil.disk_usage(WORK).free < jobs.used(db, u.id) + 250000000:
        fail("storage", 507)
    try:
        with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED, allowZip64=True) as z:
            index = {"format": "erth-1", "items": []}
            for a in assets:
                data = full(db, a)
                index["items"].append(data)
                z.write(source(a), f"{a.id}/original.{a.ext}")
                for v in db.scalars(select(Version).where(Version.asset == a.id)):
                    z.write(source(a, v), f"{a.id}/{v.id}.{v.ext}")
            if whole:
                index.update(
                    records=catalog(db, u),
                    account=profile(u, db),
                    activity=[
                        row(e, "owner") for e in db.scalars(select(Event).where(Event.owner == u.id))
                    ],
                )
            z.writestr(
                "erth.json",
                json.dumps(index, ensure_ascii=False, indent=2),
                compress_type=zipfile.ZIP_DEFLATED,
            )
        if whole:
            db.add(Backup(owner=u.id, size=out.stat().st_size))
        note(db, u.id, "backup" if whole else "export")
        db.commit()
        return download_temp(out, "ERTH.zip", "application/zip")
    except Exception:
        out.unlink(missing_ok=True)
        raise


@app.get("/api/backup")
def backup(db: DB, u: U):
    return pack(db, u, db.scalars(select(Asset).where(Asset.owner == u.id)).all(), True)


@app.post("/api/zip")
def bulk(data: t.Selection, db: DB, u: U):
    return pack(db, u, [owned(db, Asset, k, u) for k in dict.fromkeys(data.items)])


@app.post("/api/pdf")
def pdf(data: t.Selection, db: DB, u: U):
    pages = []
    out = WORK / (uid() + ".pdf")
    for k in data.items:
        a = owned(db, Asset, k, u)
        if a.kind not in ("image", "document"):
            fail("incompatible")
        if len(pages) + (a.info.get("pages") or 1) > 32:
            fail("limit")
        for i in range(a.info.get("pages") or 1):
            im = media.read_image(source(a), i)
            im.thumbnail((1754, 1754))
            pages.append(im)
    pages[0].save(out, save_all=True, append_images=pages[1:], resolution=150)
    note(db, u.id, "export")
    db.commit()
    return download_temp(out, "ERTH.pdf", "application/pdf")


@app.post("/api/slideshow")
def slideshow(data: t.Selection, db: DB, u: U):
    """Order photos by album position. A single optional audio item starts at zero."""
    from PIL import Image, ImageOps

    if len(data.items) > 25:
        fail("limit")
    items = [owned(db, Asset, k, u) for k in data.items]
    if any(a.trash or a.kind not in ("image", "audio") for a in items):
        fail("incompatible")
    images = [a for a in items if a.kind == "image"]
    audio = [a for a in items if a.kind == "audio"]
    if not 1 <= len(images) <= 24 or len(audio) > 1:
        fail("incompatible")
    if not shutil.which("ffmpeg"):
        fail("ffmpeg", 503)
    out = WORK / (uid() + ".mp4")
    try:
        with jobs.GATE, tempfile.TemporaryDirectory(dir=WORK) as tmp:
            for i, a in enumerate(images):
                im = media.read_image(source(a))
                frame = ImageOps.pad(im, (1280, 720), method=Image.Resampling.LANCZOS, color="#101612")
                frame.save(Path(tmp) / f"{i:04d}.jpg", quality=94)
            args = [
                "ffmpeg",
                "-v",
                "error",
                "-nostdin",
                "-framerate",
                "1/3",
                "-i",
                str(Path(tmp) / "%04d.jpg"),
            ]
            if audio:
                args += [
                    "-protocol_whitelist",
                    "file,pipe",
                    "-i",
                    str(source(audio[0])),
                    "-map",
                    "0:v:0",
                    "-map",
                    "1:a:0",
                    "-af",
                    "apad",
                    "-c:a",
                    "aac",
                ]
            args += [
                "-t",
                str(3 * len(images)),
                "-vf",
                "fps=24,format=yuv420p",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-threads",
                "2",
                "-movflags",
                "+faststart",
                str(out),
            ]
            media.execute(args, 120)
        note(db, u.id, "export")
        db.commit()
        return download_temp(out, "ERTH.mp4", "video/mp4")
    except Exception:
        out.unlink(missing_ok=True)
        raise


@app.get("/api/admin")
def admin(db: DB, u: U):
    permit(db, u, "curate")
    result = {
        "museum": [
            {"id": e.id, "visible": e.visible, "data": e.data} for e in db.scalars(select(Exhibit))
        ]
    }
    if "manage" in db.get(Role, u.role).permissions:
        result.update(
            users=[
                fields(x, "id", "name", "email", "role", "active", "created")
                for x in db.scalars(select(User).where(User.role != "guest"))
            ],
            events=[
                fields(x, "owner", "code", "created")
                for x in db.scalars(select(Event).order_by(Event.created.desc()).limit(100))
            ],
            jobs=[
                fields(x, "id", "state", "error", "created")
                for x in db.scalars(select(Job).order_by(Job.created.desc()).limit(100))
            ],
            messages=[
                fields(x, "name", "details", "created", "owner")
                for x in db.scalars(select(Record).where(Record.kind == "message"))
            ],
            disk=psutil.disk_usage(str(STORE))._asdict(),
            ram=psutil.virtual_memory().percent,
            services=health(db),
        )
    return result


@app.put("/api/admin/user/{key}")
def role_edit(key: str, data: t.RoleEdit, db: DB, u: U):
    permit(db, u, "manage")
    x = db.get(User, key)
    if not x or key == u.id or x.role == "guest":
        fail("denied", 403)
    x.role = data.role
    x.active = data.active
    db.execute(delete(Session).where(Session.owner == key))
    note(db, u.id, "role", x.id)
    db.commit()
    return {"ok": True}


@app.put("/api/admin/museum/{key}")
def museum_edit(key: str, db: DB, u: U):
    permit(db, u, "curate")
    e = db.get(Exhibit, key)
    if not e:
        fail("missing", 404)
    e.visible = not e.visible
    note(db, u.id, "museum", e.id)
    db.commit()
    return {"visible": e.visible}


@app.get("/api/research")
def export_metrics(db: DB, u: U):
    permit(db, u, "research")
    return [
        dict(id=v.id, asset=v.asset, report=v.report)
        for v in db.scalars(select(Version).join(Asset).where(Asset.owner == u.id))
    ]


app.mount("/", StaticFiles(directory=ROOT / "web/out", html=True, check_dir=False), name="web")
