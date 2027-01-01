"""Run a single local instance. Open a browser only when invoked via START.cmd."""

import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
url = "http://127.0.0.1:" + str(int(os.getenv("ERTH_PORT", "8755")))
start = url + "/#editor"


def ready():
    try:
        with urllib.request.urlopen(url + "/api/health", timeout=1) as r:
            data = json.load(r)
            return data.get("database") and "ocr" in data and "ffmpeg" in data
    except Exception:
        return False


def browse():
    for i in range(80):
        if ready():
            webbrowser.open_new_tab(start)
            return
        time.sleep(0.3)


if ready():
    webbrowser.open_new_tab(start)
else:
    print("ERTH", url, " - keep this window open. Press Ctrl+C to stop.")
    threading.Thread(target=browse, daemon=True).start()
    try:
        sys.exit(subprocess.call([sys.executable, "-m", "server"], cwd=ROOT))
    except KeyboardInterrupt:
        pass
