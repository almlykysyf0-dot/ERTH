"""Persistent job state and bounded, cancellable media subprocesses for single-host mode."""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psutil
from sqlalchemy import func, select, update

from .db import ROOT, STORE, WORK, Asset, Db, Event, Job, Version, uid

CAP = max(1, min(int(os.getenv("ERTH_WORKERS", "2")), 4))
POOL = ThreadPoolExecutor(max_workers=CAP, thread_name_prefix="erth")
GATE = threading.BoundedSemaphore(CAP)
LOCK = threading.RLock()
LIMIT = int(os.getenv("ERTH_LIMIT_MB", "180")) * 1024**2
QUOTA = int(os.getenv("ERTH_QUOTA_MB", "2048")) * 1024**2


def quota(u):
    return min(QUOTA, 300 * 1024**2) if u.role == "guest" else QUOTA


def used(db, owner):
    originals = db.scalar(select(func.sum(Asset.size)).where(Asset.owner == owner)) or 0
    before = func.coalesce(Version.report["beforeBytes"].as_integer(), 0)
    versions = (
        db.scalar(select(func.sum(Version.size + before)).join(Asset).where(Asset.owner == owner)) or 0
    )
    return originals + versions


def source(a, v=None):
    folder = STORE / a.owner / a.id
    return folder / v.id / ("result." + v.ext) if v else folder / ("original." + a.ext)


def note(db, owner, code, asset=None):
    db.add(Event(owner=owner, code=code, asset=asset))


def stop(proc):
    try:
        p = psutil.Process(proc.pid)
        for c in p.children(recursive=True):
            try:
                c.kill()
            except psutil.Error:
                pass
        p.kill()
    except psutil.Error:
        pass
    proc.wait(timeout=8)


def launch(payload, folder, job=None):
    directory = Path(folder)
    (directory / "request.json").write_text(json.dumps(payload), encoding="utf-8")
    env = {
        k: v
        for k, v in os.environ.items()
        if k.upper()
        in (
            "PATH",
            "PATHEXT",
            "SYSTEMROOT",
            "HOME",
            "TEMP",
            "TMP",
            "WINDIR",
            "WHISPER_PATH",
            "USERPROFILE",
            "APPDATA",
            "LOCALAPPDATA",
            "LANG",
            "LD_LIBRARY_PATH",
        )
    }
    env.update(
        OPENBLAS_NUM_THREADS="1",
        OMP_NUM_THREADS="2",
        PYTHONUTF8="1",
        HF_HUB_OFFLINE="1",
        TMPDIR=str(folder),
    )
    with GATE:
        proc = subprocess.Popen(
            [sys.executable, "-m", "server.media", str(folder)],
            cwd=ROOT,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            stdin=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        try:
            start = time.monotonic()
            while proc.poll() is None:
                if time.monotonic() - start > (720 if job else 70):
                    raise ValueError("timeout")
                try:
                    main = psutil.Process(proc.pid)
                    if (
                        sum(p.memory_info().rss for p in [main] + main.children(recursive=True))
                        > 2400 * 1024**2
                    ):
                        raise ValueError("limit")
                except psutil.Error:
                    pass
                if job:
                    with Db() as db:
                        row = db.get(Job, job)
                        if not row or row.state == "cancelled":
                            raise ValueError("cancelled")
                        f = directory / "progress"
                        if f.exists():
                            value = f.read_text().strip()
                            if value.isdigit() and row.stage != int(value):
                                row.stage = int(value)
                                db.commit()
                time.sleep(0.18)
        finally:
            if proc.poll() is None:
                stop(proc)
    resp = directory / "response.json"
    if not resp.exists():
        raise ValueError("invalid")
    data = json.loads(resp.read_text(encoding="utf-8"))
    if data.get("error"):
        raise ValueError(data["error"])
    return data


def work(jid, payload, limit):
    new_folder = None
    try:
        with Db() as db:
            if not db.execute(
                update(Job).where(Job.id == jid, Job.state == "queued").values(state="running")
            ).rowcount:
                return
            db.commit()
        with tempfile.TemporaryDirectory(dir=WORK) as tmp:
            result = launch(payload, tmp, jid)
            with LOCK, Db() as db:
                j = db.get(Job, jid)
                if not j or j.state != "running":
                    return
                if used(db, j.owner) + result["size"] > limit:
                    raise ValueError("quota")
                v = Version(
                    id=uid(),
                    asset=j.asset,
                    parent=payload.get("parent"),
                    steps=payload["steps"],
                    **result,
                )
                new_folder = STORE / j.owner / j.asset / v.id
                new_folder.mkdir()
                for f in Path(tmp).iterdir():
                    if f.name.startswith(("result.", "stage-")):
                        shutil.move(f, new_folder / f.name)
                db.add(v)
                j.state = "done"
                j.stage = j.total
                j.result = v.id
                if v.text:
                    db.get(Asset, j.asset).transcript = v.text
                note(db, j.owner, "done", j.asset)
                db.commit()
    except Exception as e:
        if new_folder:
            shutil.rmtree(new_folder, ignore_errors=True)
        with Db() as db:
            j = db.get(Job, jid)
            if j and j.state not in ("cancelled", "done"):
                j.state = "failed"
                j.error = str(e)[:60] if type(e) == ValueError else "invalid"
                note(db, j.owner, "failed", j.asset)
                db.commit()
