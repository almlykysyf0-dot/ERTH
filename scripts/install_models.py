"""Install only the two large ERTH models. No downloads at server startup."""
import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile
import urllib.request

WEIGHTS = Path(__file__).resolve().parents[1] / "server" / "weights"
MODELS = {
    "triposr_encoder_int8.onnx": (
        436065556,
        "0439dd35121fde195e73f93b0d81113be67ef9c1caa1db6498ae6c16e12fe089",
        "https://huggingface.co/fernandotonon/QtMeshEditor-triposr-onnx/resolve/"
        "01b2f1add36601f964a89fd8a3159919ced4aa40/triposr_encoder_int8.onnx",
    ),
    "u2net.onnx": (
        175997641,
        "8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491",
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net.onnx",
    ),
}


def valid(path, size, digest):
    if not path.is_file() or path.stat().st_size != size:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == digest


def install(filename, check=False):
    size, digest, url = MODELS[filename]
    target = WEIGHTS / filename
    if valid(target, size, digest):
        print(f"Verified {filename}")
        return
    if check:
        raise ValueError("model missing or checksum mismatch")
    WEIGHTS.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(WEIGHTS).free < size + 10_000_000:
        raise OSError("insufficient free space")
    print(f"Downloading {filename} ({size/1e6:.0f} MB)...", flush=True)
    request = urllib.request.Request(url, headers={"User-Agent": "ERTH-local-installer/1.0"})
    path = None
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            if not response.url.startswith("https://") or response.status != 200:
                raise ValueError("unexpected model response")
            with tempfile.NamedTemporaryFile(dir=WEIGHTS, delete=False, suffix=".tmp") as output:
                path = Path(output.name)
                while chunk := response.read(1024 * 1024):
                    if output.tell() + len(chunk) > size:
                        raise ValueError("larger than expected")
                    output.write(chunk)
                    if output.tell() % (32 * 1024 * 1024) == 0:
                        print(f"  {output.tell()/size:.0%}", flush=True)
        if not valid(path, size, digest):
            raise ValueError("model checksum mismatch")
        os.replace(path, target)
        print(f"Installed {filename}")
    finally:
        if path is not None:
            path.unlink(missing_ok=True)


if __name__ == "__main__":
    failed = False
    for name in MODELS:
        try:
            install(name, "--check" in sys.argv)
        except (OSError, ValueError) as exc:
            print(f"{name}: {exc}. See docs/OPERATIONS.md for manual installation.", file=sys.stderr)
            failed = True
    sys.exit(1 if failed else 0)
