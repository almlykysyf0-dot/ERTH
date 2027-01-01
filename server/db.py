"""SQL schema shared by Alembic, the API and local maintenance commands."""

import os
import time
import uuid
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    create_engine,
    event,
)
from sqlalchemy import Column as C
from sqlalchemy.orm import DeclarativeBase, sessionmaker

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
DATA = Path(os.getenv("ERTH_DATA", ROOT / "data")).resolve()
STORE = DATA / "vault"
WORK = DATA / "temp"
PUBLIC = ROOT / "web" / "public"
for folder in (STORE, WORK):
    folder.mkdir(exist_ok=True, parents=True)


def uid():
    return uuid.uuid4().hex


def now():
    return int(time.time())


def ident():
    return C(String(32), primary_key=True, default=uid)


def ref(t, nullable=False):
    return C(String(32), ForeignKey(t + ".id", ondelete="CASCADE"), index=True, nullable=nullable)


def created():
    return C(BigInteger, nullable=False, default=now, index=True)


def user_id():
    return ref("users")


class Base(DeclarativeBase):
    pass


class Role(Base):
    __tablename__ = "roles"
    id = C(String(32), primary_key=True)
    permissions = C(JSON, nullable=False)


class User(Base):
    __tablename__ = "users"
    id = ident()
    name = C(String(80), nullable=False)
    email = C(String(254), nullable=True, unique=True)
    password = C(Text)
    role = C(String(32), ForeignKey("roles.id"), nullable=False)
    verified = C(Boolean, default=False, nullable=False)
    active = C(Boolean, default=True, nullable=False)
    settings = C(JSON, default=dict)
    created = created()


class Session(Base):
    __tablename__ = "sessions"
    id = ident()
    owner = user_id()
    token = C(String(64), unique=True, nullable=False)
    client = C(String(150))
    expires = C(BigInteger, index=True)
    created = created()


class Challenge(Base):
    __tablename__ = "challenges"
    id = ident()
    owner = user_id()
    token = C(String(64), unique=True, nullable=False)
    purpose = C(String(16))
    expires = C(BigInteger)


class Asset(Base):
    __tablename__ = "media_assets"
    id = ident()
    owner = user_id()
    name = C(String(200), nullable=False)
    kind = C(String(16), nullable=False, index=True)
    ext = C(String(12), nullable=False)
    size = C(BigInteger, nullable=False)
    sha = C(String(64), index=True, nullable=False)
    dhash = C(String(16), index=True)
    info = C(JSON, default=dict)
    place = C(String(128), default="")
    date = C(String(32), default="")
    source = C(String(200), default="")
    rights = C(String(200), default="")
    notes = C(Text, default="")
    tags = C(String(400), default="")
    folder = C(String(100), default="")
    transcript = C(Text, default="")
    favorite = C(Boolean, default=False)
    trash = C(Boolean, default=False)
    created = created()
    __table_args__ = (Index("library", "owner", "trash", "created"),)


class Version(Base):
    __tablename__ = "media_versions"
    id = ident()
    asset = ref("media_assets")
    parent = C(String(32))
    ext = C(String(12), nullable=False)
    size = C(BigInteger)
    sha = C(String(64))
    steps = C(JSON, default=list)
    report = C(JSON, default=dict)
    text = C(Text, default="")
    created = created()


class Job(Base):
    __tablename__ = "processing_jobs"
    id = ident()
    asset = ref("media_assets")
    owner = user_id()
    state = C(String(20), index=True)
    stage = C(Integer, default=0)
    total = C(Integer)
    error = C(String(100))
    result = C(String(32))
    created = created()


class Record(Base):
    """Owner-scoped aggregates. Members are ordered by position in links."""

    __tablename__ = "collections"
    id = ident()
    owner = user_id()
    kind = C(String(20), index=True, nullable=False)
    name = C(String(120), nullable=False)
    details = C(JSON, nullable=False, default=dict)
    created = created()


class Link(Base):
    __tablename__ = "collection_items"
    id = ident()
    record = ref("collections")
    asset = ref("media_assets")
    position = C(Integer)
    __table_args__ = (UniqueConstraint("record", "asset"),)


class Share(Base):
    __tablename__ = "share_links"
    id = ident()
    owner = user_id()
    asset = ref("media_assets", True)
    record = ref("collections", True)
    version = C(String(32))
    token = C(String(64), unique=True, nullable=False)
    expires = C(BigInteger)
    created = created()


class Event(Base):
    __tablename__ = "activity"
    id = ident()
    owner = user_id()
    code = C(String(50), nullable=False)
    asset = C(String(32))
    seen = C(Boolean, default=False)
    created = created()


class Setting(Base):
    __tablename__ = "system_settings"
    id = C(String(40), primary_key=True)
    value = C(JSON)


class Backup(Base):
    __tablename__ = "backups"
    id = ident()
    owner = user_id()
    size = C(BigInteger)
    created = created()


class Exhibit(Base):
    __tablename__ = "exhibits"
    id = C(String(32), primary_key=True)
    data = C(JSON, nullable=False)
    visible = C(Boolean, default=True)


URL = os.getenv("DATABASE_URL", f"sqlite:///{DATA / 'erth.db'}")
engine = create_engine(
    URL,
    pool_pre_ping=True,
    **(
        {"connect_args": {"check_same_thread": False, "timeout": 30}} if URL.startswith("sqlite") else {}
    ),
)
if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def sqlite_connect(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA journal_mode=WAL")


Db = sessionmaker(engine, expire_on_commit=False)

ROLES = {
    "guest": ["work"],
    "user": ["work", "share"],
    "researcher": ["work", "share", "research"],
    "archivist": ["work", "share", "research", "curate"],
    "institution": ["work", "share", "research", "exhibit"],
    "admin": ["work", "share", "research", "curate", "exhibit", "manage"],
}


def seed():
    import json

    with Db() as db:
        for role, perms in ROLES.items():
            db.merge(Role(id=role, permissions=perms))
        for item in json.loads((ROOT / "server" / "museum.json").read_text("utf-8")):
            obj = db.get(Exhibit, item["id"])
            if obj:
                obj.data = item
            else:
                db.add(Exhibit(id=item["id"], data=item))
        db.commit()


def migrate():
    from alembic import command
    from alembic.config import Config

    config = Config()
    config.set_main_option("script_location", str(ROOT / "server" / "migrations"))
    command.upgrade(config, "head")
    seed()
