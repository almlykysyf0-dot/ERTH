"""Explicit, offline image enlargement. No session or image retained between requests."""

from __future__ import annotations

import hashlib
import io
import threading
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from . import jobs, media, photo

MODEL = Path(__file__).with_name("weights") / "realesr-general-x4v3.onnx"
SHA = "7b10e80021ec3e0ff35017ae5022791879d93a799b2e201e1010a37510202266"
WORKER = threading.Lock()
_ACTIVE: dict[tuple[str, str, str], threading.Event] = {}
_ACTIVE_LOCK = threading.Lock()


def cancel(ticket):
    with _ACTIVE_LOCK:
        event = _ACTIVE.get(ticket)
        if event:
            event.set()
        return event is not None


def register(ticket):
    with _ACTIVE_LOCK:
        media.require(ticket not in _ACTIVE)
        _ACTIVE[ticket] = threading.Event()
        return _ACTIVE[ticket]


def release(ticket):
    with _ACTIVE_LOCK:
        _ACTIVE.pop(ticket, None)


CLASSICAL = {
    "lanczos": Image.Resampling.LANCZOS,
    "nearest": Image.Resampling.NEAREST,
    "bilinear": Image.Resampling.BILINEAR,
    "bicubic": Image.Resampling.BICUBIC,
}
TILE = 144
PAD = 30


def dimensions(w, h, scale, method):
    media.require(w > 0 and h > 0)
    media.require(method in CLASSICAL or method == "esrgan")
    media.require(scale in {"1", "2", "4", "4k"})
    k = 3840 / max(w, h) if scale == "4k" else int(scale)
    media.require(k >= 1 and (k > 1 or method == "esrgan"))
    size = (max(1, int(w * k + 0.5)), max(1, int(h * k + 0.5)))
    media.require(max(size) <= 8192 and size[0] * size[1] <= 16_000_000, "limit")
    return size


def load():
    try:
        import onnxruntime as ort

        weights = MODEL.read_bytes()
        media.require(hashlib.sha256(weights).hexdigest() == SHA, "missingSR")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 6
        opts.inter_op_num_threads = 1
        opts.enable_mem_pattern = False
        opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
        return ort.InferenceSession(weights, opts, providers=["CPUExecutionProvider"])
    except (ImportError, OSError) as exc:
        raise ValueError("missingSR") from exc


def edge_fill(tile):
    # Avoid feeding black/white hidden pixels from transparent edges into the CNN.
    rgb = tile[:, :, :3].copy()
    hole = tile[:, :, 3] < 8
    if hole.all():
        hole = tile[:, :, 3] == 0
    if hole.any() and not hole.all():
        _, labels = cv.distanceTransformWithLabels(
            hole.astype(np.uint8), cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
        )
        rgb[hole] = rgb[~hole][labels[hole] - 1]
    return rgb


def infer(im, size, strength, stop=None):
    """Yield completed tile percentages, then the finished RGBA image."""
    if stop is not None and stop.is_set():
        return
    network = load()
    factor = min(4, max(1, round(max(size) / max(im.size))))
    while im.width * im.height * factor**2 > 16_000_000:
        factor -= 1
    w, h = im.size
    rgba = np.asarray(im)
    pixels = np.zeros((h * factor, w * factor, 3), np.uint8)
    done = 0
    total = ((w + TILE - 1) // TILE) * ((h + TILE - 1) // TILE)
    previous = -1
    for y in range(0, h, TILE):
        for x in range(0, w, TILE):
            if stop is not None and stop.is_set():
                return
            x1, y1 = min(x + TILE, w), min(y + TILE, h)
            # Keep a context margin and discard the network's unreliable tile edges.
            a, b, c, d = max(0, x - PAD), max(0, y - PAD), min(w, x1 + PAD), min(h, y1 + PAD)
            chunk = rgba[b:d, a:c]
            if np.any(chunk[:, :, 3]):
                rgb = edge_fill(chunk)
                tensor = np.ascontiguousarray(rgb.transpose(2, 0, 1)[None], dtype=np.float32) / 255.0
                result = network.run(["output"], {"input": tensor})[0][0]
                crop = result[:, (y - b) * 4 : (y1 - b) * 4, (x - a) * 4 : (x1 - a) * 4]
                tile = np.ascontiguousarray(crop.transpose(1, 2, 0))
                if factor < 4:
                    tile = cv.resize(
                        tile, ((x1 - x) * factor, (y1 - y) * factor), interpolation=cv.INTER_AREA
                    )
                pixels[y * factor : y1 * factor, x * factor : x1 * factor] = np.clip(
                    tile * 255 + 0.5, 0, 255
                ).astype(np.uint8)
            done += 1
            percent = (done * 97) // total
            if percent > previous:
                previous = percent
                yield percent
    del network
    if stop is not None and stop.is_set():
        return
    out = Image.fromarray(pixels)
    if out.size != size:
        out = out.resize(size, Image.Resampling.LANCZOS)
    if strength < 100:
        base = im.resize(size, Image.Resampling.LANCZOS).convert("RGB")
        out = Image.blend(base, out, strength / 100)
    out.putalpha(im.getchannel("A").resize(size, Image.Resampling.LANCZOS))
    yield out


def enlarge(im, size, method, strength, stop=None):
    """Run a single operation under WORKER and GATE for both download and archive jobs."""
    if stop is not None and stop.is_set():
        return
    if method == "esrgan":
        yield from infer(im, size, strength, stop)
    else:
        yield im.resize(size, CLASSICAL[method])


def stream(path, size, method, strength, *, wait=0, stop=None):
    """0..99 are individual progress bytes. 100 starts the PNG. 255 starts a UTF-8 error."""
    # A cancelled request may still be finishing one in-flight ONNX tile.
    # Give it a short grace period without starting a competing session.
    if not WORKER.acquire(timeout=wait):
        yield b"\xffbusySR"
        return
    try:
        if not jobs.GATE.acquire(timeout=wait):
            yield b"\xffbusySR"
            return
        try:
            if stop is not None and stop.is_set():
                return
            im = photo.read_rgba(path)
            yield b"\x00"
            for step in enlarge(im, size, method, strength, stop):
                if stop is not None and stop.is_set():
                    return
                if isinstance(step, int):
                    yield bytes([step])
                else:
                    result = step
            if stop is not None and stop.is_set():
                return
            yield b"\x62"
            png = io.BytesIO()
            result.save(png, "PNG", compress_level=2)
        finally:
            jobs.GATE.release()
    except ValueError as error:
        yield b"\xffmissingSR" if str(error) == "missingSR" else b"\xffinvalid"
        return
    except Exception:
        yield b"\xfffailedSR"
        return
    finally:
        WORKER.release()
    yield b"\x64"
    png.seek(0)
    while buf := png.read(256 * 1024):
        yield buf
