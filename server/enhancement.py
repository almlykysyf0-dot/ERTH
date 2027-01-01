"""Owner-scoped, on-demand enhancement of a frozen editor layer in single-host mode."""

import shutil
import tempfile
import threading
from concurrent.futures import CancelledError, ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

from PIL import Image
from sqlalchemy import select, update

from . import jobs, media, upscale
from .db import WORK, Asset, Db, Job, User, Version, uid

# Regular processing workflows have at most 30 steps. Enhancement uses percentage units.
TOTAL = 100
POOL = ThreadPoolExecutor(max_workers=1, thread_name_prefix="erth-enhance")
_SLOTS = threading.BoundedSemaphore(4)
_PENDING = {}  # Guarded by jobs.LOCK. Cancellable until the version transaction commits.


def cleanup_interrupted():
    """Discard only snapshots owned by this worker on a server restart."""
    for folder in WORK.glob("enhance-*"):
        if folder.is_dir() and folder.resolve().parent == WORK.resolve():
            for name in ("snapshot.png", "before.webp", "result.png"):
                (folder / name).unlink(missing_ok=True)
            try:
                folder.rmdir()
            except OSError:
                pass


def active_query(owner):
    return select(Job).where(
        Job.owner == owner, Job.total == TOTAL, Job.state.in_(("queued", "running"))
    )


def cancel(jid):
    with jobs.LOCK:
        if active := _PENDING.get(jid):
            stop, future = active
            stop.set()
            future.cancel()  # The done callback also frees queued snapshots.


def _snapshot(fp, path, original):
    # Validate the PNG envelope and dimensions now. Decompress on the worker only.
    w, h = original
    fp.seek(0, 2)
    media.require(0 < fp.tell() <= min(jobs.LIMIT, 5 * w * h + 1024**2), "limit")
    fp.seek(0)
    try:
        with Image.open(fp, formats=["PNG"]) as source:
            media.require(source.size == original and not source.is_animated)
            source.verify()
    except (SyntaxError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("invalid") from exc
    fp.seek(0)
    with path.open("xb") as dest:
        shutil.copyfileobj(fp, dest, 1024**2)


def enqueue(db, user, asset, parent, token, fp, original, size, method, strength, scale, name):
    """Spool a bounded PNG, then return an immutable queued job without retaining request state."""
    media.require(_SLOTS.acquire(blocking=False), "busySR")
    folder = None
    handed_off = False
    try:
        if shutil.disk_usage(WORK).free < 250_000_000:
            raise OSError("storage")
        folder = Path(tempfile.mkdtemp(dir=WORK, prefix="enhance-"))
        _snapshot(fp, folder / "snapshot.png", original)
        with jobs.LOCK:
            current = db.scalar(
                select(Asset.id).where(
                    Asset.id == asset.id, Asset.owner == user.id, Asset.trash == False
                )
            )
            media.require(current, "incompatible")
            media.require(db.get(Job, token) is None and token not in _PENDING)
            pending = db.scalars(active_query(user.id).limit(2)).all()
            media.require(len(pending) < 2, "busySR")
            media.require(jobs.used(db, user.id) < jobs.quota(user), "quota")
            job = Job(id=token, owner=user.id, asset=asset.id, total=TOTAL, state="queued")
            db.add(job)
            db.commit()
            stop = threading.Event()

            def release(_):
                with jobs.LOCK:
                    _PENDING.pop(token, None)
                shutil.rmtree(folder, ignore_errors=True)
                _SLOTS.release()

            try:
                future = POOL.submit(
                    _work, token, stop, folder, size, method, strength, scale, parent, name
                )
            except RuntimeError:
                job.state, job.error = "failed", "failedSR"
                jobs.note(db, job.owner, "failed", job.asset)
                db.commit()
                return job
            _PENDING[token] = (stop, future)
            future.add_done_callback(release)
            handed_off = True
            return job
    finally:
        if not handed_off:
            if folder is not None:
                shutil.rmtree(folder, ignore_errors=True)
            _SLOTS.release()


@contextmanager
def _acquire(lock, stop):
    while not stop.is_set():
        if lock.acquire(timeout=0.15):
            try:
                yield
            finally:
                lock.release()
            return
    raise CancelledError()


def _advance(jid, stage):
    # Conditional writes prevent a racing DELETE from reviving a cancelled job.
    state = "queued" if stage == 0 else "running"
    with Db() as db:
        changed = db.execute(
            update(Job).where(Job.id == jid, Job.state == state).values(state="running", stage=stage)
        )
        if not changed.rowcount:
            raise CancelledError()
        db.commit()


def _render(jid, stop, folder, size, method, strength):
    with _acquire(upscale.WORKER, stop), _acquire(jobs.GATE, stop):
        _advance(jid, 0)
        with Image.open(folder / "snapshot.png", formats=["PNG"]) as raw:
            im = raw.convert("RGBA")
            im.info.clear()
        if stop.is_set():
            raise CancelledError()
        before = (
            im
            if max(im.size) <= 800
            else im.resize(
                tuple(max(1, round(n * 800 / max(im.size))) for n in im.size), Image.Resampling.LANCZOS
            )
        )
        before.save(folder / "before.webp", "WEBP", quality=88, method=2)
        del before
        for step in upscale.enlarge(im, size, method, strength, stop):
            if stop.is_set():
                raise CancelledError()
            if isinstance(step, int):
                if step:
                    _advance(jid, step)
            else:
                _advance(jid, 98)
                step.save(folder / "result.png", "PNG", compress_level=2)
                return
        if stop.is_set():
            raise CancelledError()
        raise ValueError("failedSR")


def _work(jid, stop, folder, size, method, strength, scale, parent, name):
    try:
        _render(jid, stop, folder, size, method, strength)
        if stop.is_set():
            return
        _advance(jid, 99)
        target = folder / "result.png"
        before = folder / "before.webp"
        report = dict(
            width=size[0],
            height=size[1],
            mode="RGBA",
            enhancement=method,
            strength=strength if method == "esrgan" else None,
            scale=scale,
            exportName=name,
            beforeBytes=before.stat().st_size,
        )
        values = dict(
            id=uid(),
            ext="png",
            parent=parent or None,
            size=target.stat().st_size,
            sha=media.sha256(target),
            report=report,
            steps=[dict(op="upscale", value=scale, method=method)],
        )
        with jobs.LOCK, Db() as db:
            job = db.get(Job, jid)
            if not job or job.state != "running" or stop.is_set():
                return
            asset = db.get(Asset, job.asset)
            user = db.get(User, job.owner)
            media.require(user and user.active and asset and asset.owner == user.id and not asset.trash)
            media.require(
                jobs.used(db, user.id) + values["size"] + report["beforeBytes"] <= jobs.quota(user),
                "quota",
            )
            version = Version(asset=asset.id, **values)
            destination = jobs.source(asset, version)
            destination.parent.mkdir()
            try:
                target.replace(destination)
                before.replace(destination.parent / "before.webp")
                db.add(version)
                job.state, job.stage, job.result = "done", TOTAL, version.id
                jobs.note(db, user.id, "done", asset.id)
                db.commit()
            except Exception:
                shutil.rmtree(destination.parent, ignore_errors=True)
                raise
    except CancelledError:
        return
    except Exception as exc:
        with jobs.LOCK, Db() as db:
            job = db.get(Job, jid)
            if job and job.state in ("queued", "running"):
                job.state = "failed"
                if isinstance(exc, ValueError) and str(exc) in {"quota", "missingSR", "invalid"}:
                    job.error = str(exc)
                else:
                    job.error = "storage" if isinstance(exc, OSError) else "failedSR"
                jobs.note(db, job.owner, "failed", job.asset)
                db.commit()
