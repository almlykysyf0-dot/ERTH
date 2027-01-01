"""Media primitives. All caller supplied operations are validated before dispatch."""

import hashlib
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import time
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import ExifTags, Image, ImageOps

cv.setNumThreads(2)
ROOT = Path(__file__).resolve().parents[1]
OPS = json.loads((ROOT / "web/app/ops.json").read_text("utf-8"))
FORMATS = {
    "image": ["png", "jpg", "webp", "pdf"],
    "document": ["png", "jpg", "webp", "pdf"],
    "audio": ["wav", "mp3", "flac", "ogg"],
    "video": ["mp4", "webm"],
    "model": ["glb", "obj", "ply"],
}
IMAGE_EXT = {
    "jpg": "JPEG",
    "jpeg": "JPEG",
    "png": "PNG",
    "webp": "WEBP",
    "tif": "TIFF",
    "tiff": "TIFF",
    "bmp": "BMP",
}
AUDIO = {"wav", "mp3", "aac", "m4a", "ogg", "flac", "opus", "weba"}
VIDEO = {"webm", "mp4", "mov", "mkv", "avi"}
MODEL = {"glb", "gltf", "obj", "ply"}
PIXELS = 24_000_000
Image.MAX_IMAGE_PIXELS = PIXELS


def require(ok, code="invalid"):
    if not ok:
        raise ValueError(code)


def sha256(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def execute(argv, seconds=90):
    proc = subprocess.run(
        argv,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=seconds,
        check=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if proc.returncode:
        raise ValueError("codec")
    return proc.stdout


def probe(path):
    require(shutil.which("ffprobe"), "ffmpeg")
    data = json.loads(
        execute(
            [
                "ffprobe",
                "-v",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-format_whitelist",
                "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,mp3,wav,aac,flac,ogg",
                "-show_entries",
                "format=duration,bit_rate,format_name:stream=width,height,codec_name,codec_type,sample_rate,channels,r_frame_rate",
                "-of",
                "json",
                str(path),
            ],
            20,
        )
    )
    v = next(
        (
            s
            for s in data["streams"]
            if s["codec_type"] == "video" and s["codec_name"] not in ("mjpeg", "png")
        ),
        None,
    )
    a = next((s for s in data["streams"] if s["codec_type"] == "audio"), None)
    require(v or a)
    form = data["format"]
    res = {"duration": round(float(form.get("duration", 0)), 3), "bitrate": int(form.get("bit_rate", 0))}
    require(0 <= res["duration"] <= 7200, "limit")
    if a:
        res.update(rate=int(a["sample_rate"]), channels=a["channels"], audio=a["codec_name"])
    if v:
        num, den = map(int, v["r_frame_rate"].split("/"))
        res.update(
            width=v["width"], height=v["height"], video=v["codec_name"], fps=round(num / max(1, den), 3)
        )
        require(v["width"] * v["height"] <= 9000000 and res["fps"] <= 240, "limit")
    return res, form["format_name"]


def pdf_image(path, page):
    import pypdfium2 as pdf

    with pdf.PdfDocument(path) as doc:
        require(0 <= page < len(doc) <= 300, "limit")
        sheet = doc[page]
        scale = min(2.5, 3300 / max(sheet.get_size()))
        return sheet.render(scale=scale).to_pil().convert("RGB"), len(doc)


def read_image(path, page=0):
    if path.suffix == ".pdf":
        return pdf_image(path, page)[0]
    with Image.open(path) as im:
        return ImageOps.exif_transpose(im).convert("RGB")


def rgb(im):
    return np.ascontiguousarray(np.asarray(im)[:, :, ::-1])


def pil(x):
    return Image.fromarray(cv.cvtColor(x, cv.COLOR_BGR2RGB))


def gray(x):
    return cv.cvtColor(x, cv.COLOR_BGR2GRAY)


def colored(x):
    return cv.cvtColor(x, cv.COLOR_GRAY2BGR)


def inspect_image(im):
    w, h = im.size
    small = im.copy()
    small.thumbnail((800, 800))
    m = gray(rgb(small))
    diff = np.asarray(small.convert("L").resize((9, 8)))
    dh = np.packbits(diff[:, 1:] > diff[:, :-1]).tobytes().hex()
    return dict(
        width=w,
        height=h,
        brightness=round(float(m.mean()), 2),
        contrast=round(float(m.std()), 2),
        focus=round(float(cv.Laplacian(m, cv.CV_64F).var()), 2),
        noise=round(float(np.median(np.abs(m.astype(float) - cv.medianBlur(m, 3)))), 2),
    ), dh


def model(path):
    import trimesh

    raw = path.read_bytes()
    ext = path.suffix[1:]
    if ext == "glb":
        require(raw[:4] == b"glTF" and raw[16:20] == b"JSON")
        meta = json.loads(raw[20 : 20 + struct.unpack("<I", raw[12:16])[0]])
    elif ext == "gltf":
        meta = json.loads(raw)
    elif ext == "obj":
        require(not re.search(rb"(?im)^\s*(mtllib|call|csh)\b", raw), "external")
        require(len(raw) < 35000000, "limit")
        meta = {}
    else:
        require(raw.startswith(b"ply"))
        count = re.findall(rb"element (?:vertex|face) (\d+)", raw[:2048])
        require(count and max(map(int, count)) <= 2000000, "limit")
        meta = {}
    for uri in re.findall(r'"uri"\s*:\s*"([^"]*)"', json.dumps(meta)):
        require(uri.startswith("data:"), "external")
    require(sum(x.get("count", 0) for x in meta.get("accessors", [])) < 12000000, "limit")
    import io

    mesh = trimesh.load(
        io.BytesIO(raw), file_type=ext, force="mesh", resolver=None, process=False, skip_materials=True
    )
    require(0 < len(mesh.vertices) < 2000000 and 0 < len(mesh.faces) < 3000000, "limit")
    return mesh


def inspect_file(path, hint="", thumb=None):
    ext = path.suffix[1:]
    dh = None
    if ext in IMAGE_EXT or ext == "pdf":
        kind = "document" if hint == "document" or ext == "pdf" else "image"
        if ext == "pdf":
            im, pages = pdf_image(path, 0)
            extra = {"pages": pages}
        else:
            with Image.open(path) as src:
                require(src.format == IMAGE_EXT[ext] and src.width * src.height <= PIXELS, "limit")
                extra = {
                    "mode": src.mode,
                    "exif": {
                        ExifTags.TAGS[t]: str(v)[:150]
                        for t, v in src.getexif().items()
                        if ExifTags.TAGS.get(t)
                        in (
                            "DateTime",
                            "Make",
                            "Model",
                            "Software",
                            "Artist",
                            "Copyright",
                            "Orientation",
                        )
                    },
                }
                im = ImageOps.exif_transpose(src).convert("RGB")
        info, dh = inspect_image(im)
        info.update(extra)
        if thumb:
            im.thumbnail((900, 900))
            im.save(thumb, "WEBP", quality=84)
    elif ext in AUDIO | VIDEO:
        info, form = probe(path)
        expected = {
            "mp4": "mov",
            "m4a": "mov",
            "mov": "mov",
            "webm": "matroska",
            "weba": "matroska",
            "mkv": "matroska",
            "opus": "ogg",
        }.get(ext, ext)
        require(expected in form.split(","))
        kind = "video" if "video" in info else "audio"
        require(
            (kind == "audio" and ext in AUDIO | {"webm", "mp4"}) or (kind == "video" and ext in VIDEO)
        )
        if thumb and kind == "video":
            execute(ffbase(path) + ["-frames:v", "1", "-vf", "scale=600:-2", "-an", str(thumb)], 30)
    elif ext in MODEL:
        mesh = model(path)
        kind = "model"
        info = {
            "vertices": len(mesh.vertices),
            "faces": len(mesh.faces),
            "bounds": mesh.bounds.round(3).tolist(),
        }
    else:
        raise ValueError("format")
    return kind, info, dh


def validate(kind, steps, fmt):
    require(kind in FORMATS and fmt in FORMATS[kind] and len(steps) <= 30)
    for step in steps:
        spec = OPS.get(step["op"])
        require(spec and kind[0] in spec["kinds"], "incompatible")
        if spec.get("min") is not None:
            require(spec["min"] <= step["value"] <= spec["max"])
        if step["op"] == "trim":
            require(step.get("end", 0) > step["value"])
    require(sum(s["op"] == "trim" for s in steps) <= 1)
    require(sum(s["op"] in ("extract", "frame") for s in steps) <= 1)


def cast(x):
    return np.clip(x, 0, 255).astype("uint8")


def local(x, amount):
    lab = cv.cvtColor(x, cv.COLOR_BGR2LAB)
    lab[:, :, 0] = cv.createCLAHE(clipLimit=amount, tileGridSize=(8, 8)).apply(lab[:, :, 0])
    return cv.cvtColor(lab, cv.COLOR_LAB2BGR)


def warp(x, m):
    return cv.warpAffine(x, np.float32(m), (x.shape[1], x.shape[0]), borderMode=cv.BORDER_REPLICATE)


def quad(x, points):
    h, w = x.shape[:2]
    dst = np.float32([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]])
    return cv.warpPerspective(
        x, cv.getPerspectiveTransform(np.float32(points), dst), (w, h), borderMode=cv.BORDER_REPLICATE
    )


def apply(x, s):
    op = s["op"]
    v = s.get("value", 0)
    h, w = x.shape[:2]
    a, b = s.get("x", 50) / 100, s.get("y", 50) / 100
    if op == "restore":
        y = cv.bilateralFilter(x, 5, 25, 25)
        return cv.addWeighted(x, 1 - v / 100, local(y, 1.8), v / 100, 0)
    if op == "light":
        return cast(x.astype("int16") + int(v))
    if op == "contrast":
        return cast((x.astype("float32") - 128) * v / 100 + 128)
    if op == "balance":
        means = np.maximum(x.mean((0, 1)), 1)
        return cast(x * (means.mean() / means).clip(0.55, 1.7).astype("float32"))
    if op == "gamma":
        return cv.LUT(x, cast((np.arange(256) / 255) ** (100 / v) * 255))
    if op in ("saturation", "hue"):
        hsv = cv.cvtColor(x, cv.COLOR_BGR2HSV)
        if op == "saturation":
            hsv[:, :, 1] = cast(hsv[:, :, 1].astype("float32") * v / 100)
        else:
            hsv[:, :, 0] = (hsv[:, :, 0].astype(int) + v / 2) % 180
        return cv.cvtColor(hsv, cv.COLOR_HSV2BGR)
    if op == "equalize":
        y = cv.cvtColor(x, cv.COLOR_BGR2YCrCb)
        y[:, :, 0] = cv.equalizeHist(y[:, :, 0])
        return cv.cvtColor(y, cv.COLOR_YCrCb2BGR)
    if op == "clahe":
        return local(x, v)
    if op == "denoise":
        return cv.bilateralFilter(x, 7, v * 3, 35)
    if op == "sharpen":
        return cv.addWeighted(x, 1 + v / 100, cv.GaussianBlur(x, (0, 0), 1.5), -v / 100, 0)
    if op == "median":
        return cv.medianBlur(x, 2 * int(v) + 1)
    if op == "bilateral":
        return cv.bilateralFilter(x, int(v), 50, 50)
    if op == "blur":
        return cv.GaussianBlur(x, (0, 0), v)
    if op in ("scratch", "repair"):
        if op == "scratch":
            mask = cv.morphologyEx(
                gray(x), cv.MORPH_TOPHAT, cv.getStructuringElement(cv.MORPH_ELLIPSE, (5, 5))
            )
            mask = cv.threshold(mask, v, 255, cv.THRESH_BINARY)[1]
        else:
            mask = np.zeros((h, w), np.uint8)
            cv.circle(mask, (round(w * a), round(h * b)), max(1, round(v * w / 100)), 255, -1)
        return cv.inpaint(x, mask, 3, cv.INPAINT_TELEA)
    if op == "gray":
        return colored(gray(x))
    if op == "sepia":
        return cv.transform(
            x, np.array([[0.131, 0.534, 0.272], [0.168, 0.686, 0.349], [0.189, 0.769, 0.393]])
        )
    if op == "negative":
        return 255 - x
    if op in ("blue", "green", "red"):
        i = ["blue", "green", "red"].index(op)
        y = np.zeros_like(x)
        y[:, :, i] = x[:, :, i]
        return y
    if op == "bgr":
        return cv.cvtColor(x, cv.COLOR_BGR2RGB)
    if op == "edges":
        return colored(cv.Canny(gray(x), v, v * 2))
    if op in ("binary", "otsu"):
        return colored(
            cv.threshold(gray(x), v, 255, cv.THRESH_BINARY + (cv.THRESH_OTSU if op == "otsu" else 0))[1]
        )
    if op == "threshold":
        return colored(
            cv.adaptiveThreshold(gray(x), 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, 35, v)
        )
    if op == "shadows":
        g = gray(x)
        base = cv.GaussianBlur(cv.dilate(g, np.ones((9, 9), np.uint8)), (51, 51), 0)
        return colored(cv.divide(g, base, scale=248))
    if op == "deskew":
        lines = cv.HoughLinesP(
            cv.Canny(gray(x), 60, 180), 1, np.pi / 360, 70, minLineLength=w // 6, maxLineGap=20
        )
        angles = (
            []
            if lines is None
            else [math.degrees(math.atan2(y2 - y1, x2 - x1)) for x1, y1, x2, y2 in lines[:, 0]]
        )
        angles = [n for n in angles if abs(n) < 30]
        require(angles, "noedges")
        return warp(x, cv.getRotationMatrix2D((w / 2, h / 2), float(np.median(angles)), 1))
    if op == "paper":
        contours = cv.findContours(
            cv.Canny(cv.GaussianBlur(gray(x), (7, 7), 0), 30, 120), cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE
        )[0]
        for c in sorted(contours, key=cv.contourArea, reverse=True)[:10]:
            p = cv.approxPolyDP(c, 0.025 * cv.arcLength(c, True), True).reshape(-1, 2)
            if len(p) == 4 and cv.contourArea(c) > w * h * 0.2 and cv.isContourConvex(p):
                d = p[:, 0] - p[:, 1]
                t = p.sum(axis=1)
                order = [t.argmin(), d.argmax(), t.argmax(), d.argmin()]
                if len(set(order)) == 4:
                    return quad(x, p[order])
        raise ValueError("noedges")
    if op == "crop":
        cw, ch = max(1, int(w * v / 100)), max(1, int(h * s.get("height", v) / 100))
        u = min(w - cw, max(0, round(a * w - cw / 2)))
        t = min(h - ch, max(0, round(b * h - ch / 2)))
        return x[t : t + ch, u : u + cw].copy()
    if op == "rotate":
        if v % 90 == 0:
            return np.ascontiguousarray(np.rot90(x, -round(v / 90)))
        return warp(x, cv.getRotationMatrix2D((w / 2, h / 2), -v, 1))
    if op == "resize":
        require(w * h * (v / 100) ** 2 <= PIXELS, "limit")
        return cv.resize(
            x,
            (max(1, int(w * v / 100)), max(1, int(h * v / 100))),
            interpolation=cv.INTER_LANCZOS4 if v > 100 else cv.INTER_AREA,
        )
    if op == "mirror":
        return cv.flip(x, 1)
    if op == "flip":
        return cv.flip(x, 0)
    if op == "shift":
        return warp(x, [[1, 0, v * w / 100], [0, 1, 0]])
    if op == "shear":
        return warp(x, [[1, v / 100, -v * h / 200], [0, 1, 0]])
    if op == "perspective":
        u = max(0, v * w / 100)
        t = max(0, -v * w / 100)
        return quad(x, [[u, 0], [w - 1 - u, 0], [w - 1 - t, h - 1], [t, h - 1]])
    if op == "analyze":
        return x
    raise ValueError("incompatible")


def metrics(original, x):
    res, _ = inspect_image(pil(x))
    res["hist"] = [
        cv.calcHist([x], [i], None, [64], [0, 256]).ravel().astype(int).tolist() for i in (2, 1, 0)
    ]
    if original.shape == x.shape:
        mse = cv.norm(original, x, cv.NORM_L2SQR) / original.size
        res.update(mse=round(mse, 4), psnr=round(10 * math.log10(65025 / mse), 3) if mse else None)
        if min(x.shape[:2]) >= 7:
            from skimage.metrics import structural_similarity

            a, b = gray(original), gray(x)
            if max(a.shape) > 1600:
                scale = 1600 / max(a.shape)
                a, b = [
                    cv.resize(m, None, fx=scale, fy=scale, interpolation=cv.INTER_AREA) for m in (a, b)
                ]
            if min(a.shape) >= 7:
                res["ssim"] = round(float(structural_similarity(a, b, data_range=255)), 6)
    return res


def ocr(path, out):
    require(shutil.which("node") and (ROOT / "server/ocr/node_modules/tesseract.js").exists(), "ocr")
    from . import textread

    prepared = out / "ocr-input.png"
    size = textread.prepare(path, prepared)
    try:
        raw = execute(["node", str(ROOT / "server/ocr/read.cjs"), str(prepared), str(out)], 180)
        return textread.clean(json.loads(raw.decode("utf-8")), *size)
    finally:
        prepared.unlink(missing_ok=True)


def process_image(path, out, req, stage):
    x = original = rgb(read_image(path, req.get("page", 0)))
    extra = {}
    txt = ""
    times = []
    for j, s in enumerate(req["steps"]):
        start = time.perf_counter()
        if s["op"] == "ocr":
            pil(x).save(out / "read.png")
            extra = ocr(out / "read.png", out)
            txt = extra.pop("text").strip()
            require(txt, "unreadable")
        else:
            x = apply(x, s)
        times.append(round((time.perf_counter() - start) * 1000, 2))
        im = pil(x)
        im.thumbnail((480, 480))
        im.save(out / f"stage-{j}.webp", quality=80)
        stage(j + 1)
    target = out / ("result." + req["fmt"])
    pil(x).save(target, quality=req["quality"], resolution=150)
    ref = rgb(read_image(target)) if req["fmt"] != "pdf" else x
    return (
        target,
        {**metrics(original, ref), **extra, "times": times, "page": req.get("page", 0) + 1},
        txt,
    )


def ffbase(path):
    return [
        "ffmpeg",
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-y",
        "-threads",
        "2",
        "-filter_threads",
        "2",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        str(path),
    ]


def waveform(path):
    data = execute(
        ffbase(path) + ["-t", "60", "-vn", "-ar", "16000", "-ac", "1", "-f", "s16le", "pipe:1"]
    )
    arr = np.frombuffer(data, "<i2").astype(np.float32) / 32768
    if len(arr) < 512:
        return {}
    win = np.lib.stride_tricks.sliding_window_view(arr, 512)[::256]
    spec = np.abs(np.fft.rfft(win * np.hanning(512), axis=1))[:, :256]
    spectrum = spec.mean(0).reshape(64, 4).max(1)
    small = cv.resize(np.log1p(spec), (160, 64), interpolation=cv.INTER_AREA)
    return {
        "fft": (spectrum / max(1e-10, spectrum.max()) * 100).astype(int).tolist(),
        "gram": (small / max(1e-10, small.max()) * 255).astype(int).tolist(),
        "sample_seconds": round(len(arr) / 16000, 3),
    }


def speech(path):
    from faster_whisper import WhisperModel

    folder = os.environ.get("WHISPER_PATH", "")
    require(folder and Path(folder).is_dir(), "speech")
    engine = WhisperModel(folder, device="cpu", compute_type="int8", local_files_only=True)
    segments, _ = engine.transcribe(str(path), beam_size=2)
    return "\n".join(f"[{s.start:.2f} - {s.end:.2f}] {s.text.strip()}" for s in segments)


def process_av(path, out, req, stage):
    info, _ = probe(path)
    video = "video" in info
    audio = "audio" in info
    af = []
    vf = []
    fmt = req["fmt"]
    args = ffbase(path)
    txt = ""
    crf = round(36 - req["quality"] * 0.2)
    for j, s in enumerate(req["steps"]):
        op = s["op"]
        v = s["value"]
        if op in ("extract", "volume", "normalize", "speech"):
            require(audio, "nosound")
        if op == "trim":
            require(not info["duration"] or v < info["duration"], "invalid")
            args += ["-ss", str(v), "-t", str(s["end"] - v)]
        if op == "speed":
            if audio:
                af.append(f"atempo={v / 100}")
            if video:
                vf.append(f"setpts={100 / v}*PTS")
        if op == "denoise":
            if video:
                vf.append(f"hqdn3d={v / 3}:{v / 4}:{v / 2}:{v / 3}")
            else:
                af.append(f"afftdn=nr={v}:nf=-35")
        if op == "frame":
            args += ["-ss", str(v), "-frames:v", "1"]
            fmt = "png"
        if op == "extract":
            fmt = "wav"
        if op == "compress":
            crf = int(v)
        if op == "speech":
            txt = speech(path)
            require(txt, "unreadable")
        filters = {
            "light": f"eq=brightness={v / 100}",
            "contrast": f"eq=contrast={v / 100}",
            "saturation": f"eq=saturation={v / 100}",
            "mirror": "hflip",
            "flip": "vflip",
            "gray": "hue=s=0",
            "fps": f"fps={v}",
            "resolution": f"scale=-2:{int(v) // 2 * 2}",
            "sharpen": f"unsharp=5:5:{v / 100}",
            "stabilize": "deshake",
        }
        if op in filters:
            vf.append(filters[op])
        filters = {
            "volume": f"volume={v / 100}",
            "normalize": "loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000",
            "silence": "silenceremove=start_periods=1:start_silence=0.12:start_threshold=-42dB:stop_periods=-1:stop_duration=0.5:stop_silence=0.2:stop_threshold=-42dB",
            "high": f"highpass=f={v}",
            "low": f"lowpass=f={v}",
            "bass": f"bass=g={v}",
            "treble": f"treble=g={v}",
            "fadein": f"afade=t=in:st=0:d={v}",
            "fadeout": f"areverse,afade=t=in:st=0:d={v},areverse",
        }
        if op in filters:
            af.append(filters[op])
    target = out / ("result." + fmt)
    if fmt in ("mp4", "webm", "png"):
        if fmt != "png":
            vf.append("pad=ceil(iw/2)*2:ceil(ih/2)*2")
        if vf:
            args += ["-vf", ",".join(vf)]
        if fmt == "mp4":
            args += [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-crf",
                str(crf),
                "-movflags",
                "+faststart",
                "-c:a",
                "aac",
            ]
        if fmt == "webm":
            args += [
                "-c:v",
                "libvpx-vp9",
                "-deadline",
                "realtime",
                "-cpu-used",
                "5",
                "-crf",
                str(crf),
                "-b:v",
                "0",
                "-c:a",
                "libopus",
            ]
    else:
        args += ["-vn"]
    if af and audio and fmt != "png":
        args += ["-af", ",".join(af)]
    execute(args + ["-map_metadata", "-1", "-threads", "2", "-fs", "500M", str(target)], 600)
    require(target.exists() and 0 < target.stat().st_size < 499_000_000, "limit")
    stage(len(req["steps"]))
    result = inspect_file(target)[1]
    if "audio" in result:
        result.update(waveform(target))
    return target, result, txt


def process(path, out, req, stage):
    start = time.perf_counter()
    k = req["kind"]
    validate(k, req["steps"], req["fmt"])
    if k in ("image", "document"):
        target, report, txt = process_image(path, out, req, stage)
    elif k == "model":
        m = model(path)
        for j, s in enumerate(req["steps"]):
            if s["op"] == "simplenormals":
                m.fix_normals()
            stage(j + 1)
        target = out / ("result." + req["fmt"])
        m.export(str(target))
        report = {"vertices": len(m.vertices), "faces": len(m.faces), "area": round(float(m.area), 4)}
        txt = ""
    else:
        target, report, txt = process_av(path, out, req, stage)
    report["ms"] = round((time.perf_counter() - start) * 1000, 2)
    return {
        "ext": target.suffix[1:],
        "size": target.stat().st_size,
        "sha": sha256(target),
        "report": report,
        "text": txt,
    }


if __name__ == "__main__":
    wd = Path(sys.argv[1])

    def stage(i):
        (wd / "progress").write_text(str(i), encoding="ascii")

    try:
        req = json.loads((wd / "request.json").read_text(encoding="utf-8"))
        src = Path(req["path"])
        if req.get("inspect"):
            k, info, dh = inspect_file(src, req["hint"], wd / "thumb.webp")
            res = {"kind": k, "info": info, "dhash": dh}
        else:
            res = process(src, wd, req, stage)
    except Exception as e:
        err = (
            str(e)
            if str(e)
            in (
                "noedges",
                "nosound",
                "external",
                "unreadable",
                "ocr",
                "format",
                "limit",
                "speech",
                "ffmpeg",
                "codec",
                "incompatible",
            )
            else "invalid"
        )
        res = {"error": err}
    (wd / "response.json").write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")
