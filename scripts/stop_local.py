"""Stop only this folder's interactive ERTH server after explicit user confirmation."""

import os
import sys
from pathlib import Path

import psutil
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
PORT = int(os.getenv("ERTH_PORT", "8755"))


def local_server():
    for sock in psutil.net_connections(kind="tcp4"):
        if not sock.pid or sock.status != psutil.CONN_LISTEN or sock.laddr != ("127.0.0.1", PORT):
            continue
        try:
            process = psutil.Process(sock.pid)
            args = process.cmdline()
            if args[1:] != ["-m", "server"] or Path(process.cwd()).resolve() != ROOT:
                continue
            if Path(args[0]).resolve() != Path(sys.executable).resolve():
                continue
            return process
        except (OSError, psutil.Error):
            continue
    return None


if __name__ == "__main__":
    server = local_server()
    if server is None:
        print("No matching local ERTH server found.")
        raise SystemExit(1)
    print("Save your work and let active jobs finish before stopping ERTH.")
    if input("Type STOP to close ERTH on this computer: ").strip() == "STOP":
        if local_server() != server:
            raise SystemExit("Server changed. Nothing was stopped.")
        server.terminate()
        server.wait(timeout=10)
        print("ERTH stopped.")
