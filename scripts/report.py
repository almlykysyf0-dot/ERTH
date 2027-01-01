"""Rebuild the OpenAPI snapshot, measured filter comparison and client attribution."""

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server import media
from server.api import app


def write(name, value):
    (ROOT / "docs" / name).write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def measure():
    src = ROOT / "web/public/media/aged.jpg"
    original = media.rgb(media.read_image(src))
    outcomes = {}
    for op in ("median", "clahe", "sharpen"):
        level = media.OPS[op]["def"]
        start = time.perf_counter()
        image = media.apply(original, {"op": op, "value": level})
        elapsed = round((time.perf_counter() - start) * 1000, 2)
        m = media.metrics(original, image)
        outcomes[op] = dict(
            value=level,
            filter_ms=elapsed,
            **{k: m[k] for k in ["mse", "psnr", "ssim", "contrast", "focus"]},
        )
    result = {
        "source": src.name,
        "sha256": media.sha256(src),
        "width": original.shape[1],
        "height": original.shape[0],
        "filters": outcomes,
    }
    write("results.json", result)
    print(result)


def notices():
    modules = ROOT / "web/node_modules"
    names = [
        "@fontsource-variable/inter",
        "@fontsource/cairo",
        "@fontsource/tajawal",
        "@fontsource/lalezar",
        "@fontsource/lateef",
        "@fontsource/reem-kufi",
        "@fontsource/noto-naskh-arabic",
        "@fontsource/montserrat",
        "@fontsource/playfair-display",
        "@fontsource/amiri",
        "@fontsource/ibm-plex-sans-arabic",
        "@xyflow/react",
        "@xyflow/system",
        "lucide-react",
        "react",
        "react-dom",
        "scheduler",
        "three",
        "wavesurfer.js",
        "zustand",
        "use-sync-external-store",
        "classcat",
    ]
    names.extend(sorted(d.name for d in modules.glob("d3-*")))
    notices = []
    for name in names:
        d = modules / name
        if not d.is_dir():
            continue
        meta = json.loads((d / "package.json").read_text(encoding="utf-8"))
        for source in d.glob("LICENSE*"):
            if source.is_file():
                notices.extend([name + " " + meta["version"], source.read_text(encoding="utf-8")])
    (ROOT / "docs/THIRD_PARTY.txt").write_text("\n\n".join(notices), encoding="utf-8")


if __name__ == "__main__":
    write("openapi.json", app.openapi())
    measure()
    if (ROOT / "web/node_modules").is_dir():
        notices()
