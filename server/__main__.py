"""Single-host runner. See docs/OPERATIONS.md before network deployment."""

import os

import uvicorn

from .db import ROOT

if __name__ == "__main__":
    if not (ROOT / "web/out/index.html").exists():
        raise SystemExit("Build the web client first (npm run compact).")
    uvicorn.run(
        "server.api:app",
        host="127.0.0.1",
        port=int(os.getenv("ERTH_PORT", "8755")),
        access_log=False,
        workers=1,
    )
