"""Pixel operations and alpha segmentation for the layer editor."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Literal

import cv2 as cv
import numpy as np
from PIL import Image, ImageOps
from pydantic import Field

from . import foreground as saliency
from . import media, vectors
from .types_api import Input


class Adjust(Input):
    recovery: Literal["none", "classic", "faded", "detail", "dim", "dust", "silk", "paper"] = "none"
    strength: int = Field(82, ge=0, le=100)
    light: int = Field(0, ge=-100, le=100)
    contrast: int = Field(100, ge=10, le=250)
    saturation: int = Field(100, ge=0, le=240)
    gamma: int = Field(100, ge=20, le=300)
    red: int = Field(0, ge=-100, le=100)
    green: int = Field(0, ge=-100, le=100)
    blue: int = Field(0, ge=-100, le=100)
    filter: Literal[
        "none",
        "gray",
        "negative",
        "sepia",
        "edges",
        "binary",
        "clahe",
        "balance",
        "equalize",
        "otsu",
        "threshold",
        "amber",
        "polar",
        "velvet",
        "studio",
        "chrome",
        "matte",
        "sunrise",
    ] = "none"
    threshold: int = Field(127, ge=1, le=254)
    blur: int = Field(0, ge=0, le=15)
    median: int = Field(0, ge=0, le=5)
    smooth: int = Field(0, ge=0, le=25)
    sharp: int = Field(0, ge=0, le=250)
    clarity: int = Field(0, ge=0, le=100)
    noise: int = Field(0, ge=0, le=20)
    tone: int = Field(0, ge=0, le=100)
    seed: tuple[float, float] | None = None
    cut: Literal["off", "auto", "solid", "grab", "ai", "pro", "object", "remove"] = "off"
    cleanup: int = Field(75, ge=0, le=100)
    tolerance: int = Field(45, ge=2, le=175)
    feather: int = Field(2, ge=0, le=15)
    spill: int = Field(0, ge=-10, le=10)
    pick: tuple[int, int, int] | None = None


class PreviewSet(Input):
    styles: list[Adjust] = Field(min_length=1, max_length=24)


class Point(Input):
    x: float
    y: float


class Stroke(Input):
    mode: Literal["brush", "erase", "restore", "line", "rect", "ellipse"]
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    size: float = Field(gt=0, le=8192)
    opacity: int = Field(ge=0, le=100)
    points: list[Point] = Field(min_length=1, max_length=60000)


class Plane(Point):
    w: float = Field(gt=0)
    h: float = Field(gt=0)
    rotation: float = Field(ge=-360, le=360)


class Layer(Plane):
    uid: str = Field(min_length=1, max_length=60)
    asset: str = Field(max_length=32)
    sourceVersion: str = Field(default="", max_length=32)
    font: str = Field(
        default="plex",
        pattern=r"^(plex|amiri|cairo|tajawal|naskh|reem|lalezar|lateef|playfair|montserrat|custom_[a-f0-9]{32})$",
    )
    mask: Literal[
        "none", "square", "circle", "rounded", "diamond", "star", "heart", "phone", "arch", "rect"
    ] = "none"
    rim: str = Field("#d5b070", pattern=r"^#[0-9a-fA-F]{6}$")
    border: float = Field(3, ge=0, le=18)
    zoom: float = Field(100, ge=100, le=500)
    panX: float = Field(0, ge=-100, le=100)
    panY: float = Field(0, ge=-100, le=100)
    fit: Literal["cover", "contain", "stretch"] = "cover"
    kind: Literal["photo", "ink", "text"]
    name: str = Field(max_length=300)
    nw: int = Field(ge=1, le=8192)
    nh: int = Field(ge=1, le=8192)
    flipX: bool
    flipY: bool
    opacity: int = Field(ge=0, le=100)
    hidden: bool
    blend: Literal[
        "source-over",
        "multiply",
        "screen",
        "overlay",
        "soft-light",
        "darken",
        "lighten",
        "difference",
        "color",
    ]
    shadow: int = Field(ge=0, le=100)
    fx: Adjust
    marks: list[Stroke]
    text: str = Field(max_length=1200)
    align: Literal["left", "center", "right"] = "center"
    spacing: float = Field(1.25, ge=0.8, le=2.5)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    weight: int = Field(ge=100, le=900)


class Design(Input):
    w: int = Field(ge=1, le=8192)
    h: int = Field(ge=1, le=8192)
    frame: Plane | None = None
    backFit: Literal["cover", "contain", "stretch"] = "cover"
    back: str = Field(pattern=r"^(color|none|stone|velvet|pearl|sanaa|asset:[a-f0-9]{32})$")
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    layers: list[Layer] = Field(min_length=1, max_length=30)


def segment(bgr: np.ndarray, adj: Adjust, original=None, *, cache=True) -> np.ndarray:
    """Combine colour, local saliency and edge matting, or isolate a clicked object."""
    h, w = bgr.shape[:2]
    factor = min(1, (1180 if adj.cut != "grab" else 820) / max(h, w))
    small = cv.resize(
        bgr, (max(1, round(w * factor)), max(1, round(h * factor))), interpolation=cv.INTER_AREA
    )
    rows, cols = small.shape[:2]
    media.require(min(rows, cols) >= 12, "limit")
    lab = cv.cvtColor(cv.GaussianBlur(small, (3, 3), 0), cv.COLOR_BGR2LAB)
    rim = np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    base = np.median(rim, axis=0)
    if adj.pick is not None:
        media.require(all(0 <= p <= 255 for p in adj.pick))
        base = cv.cvtColor(np.uint8([[adj.pick]]), cv.COLOR_RGB2LAB)[0, 0]
    score = np.linalg.norm(lab.astype(np.float32) - np.float32(base), axis=2)
    near = (score <= adj.tolerance).astype(np.uint8)
    _, cc = cv.connectedComponents(near)
    ids = np.unique(np.concatenate([cc[0], cc[-1], cc[:, 0], cc[:, -1]]))
    bg = np.isin(cc, ids[ids > 0])
    uniform = np.mean(np.linalg.norm(rim - base.astype(float), axis=1) <= adj.tolerance) > 0.63
    # A broad tolerance can accidentally classify patterned walls as plain.
    varied = np.percentile(np.linalg.norm(rim.astype(float) - base, axis=1), 90) > 19
    use_grab = adj.cut == "grab" or (
        adj.cut == "auto" and (not uniform or varied or bg.mean() < 0.04 or bg.mean() > 0.985)
    )
    pointed = adj.cut in ("object", "remove")
    if pointed:
        media.require(adj.seed is not None and all(0 <= v <= 1 for v in adj.seed), "mask")
        x, y = [min(n - 1, round(v * n)) for v, n in zip(adj.seed, (cols, rows))]
        if original is not None and np.mean(original < 20) > 0.02:
            bg = cv.resize(original, (cols, rows)) < 110
            uniform = True
        use_grab = not uniform or bool(bg[y, x])
    neural = None
    if adj.cut in ("ai", "pro") or use_grab and adj.cut != "grab":
        estimate = saliency.consensus if adj.cut == "pro" else saliency.matte
        neural = estimate(small) if cache else estimate(small, cache=False)
        if pointed and neural is not None and neural[y, x] < 110:
            neural = None
        if adj.cut in ("ai", "pro"):
            media.require(neural is not None, "mask")
        if neural is not None and adj.cut in ("pro", "auto"):
            # A clean studio background is a precise geometric cue. Only use
            # it if the colour and neural estimates have substantial overlap.
            if uniform and not varied:
                support = neural > 127
                iou = (support & ~bg).sum() / max(1, (support | ~bg).sum())
                if iou > 0.85:
                    neural = cv.addWeighted(neural, 0.38, np.uint8(~bg) * 255, 0.62, 0)
            if adj.cut == "pro" and (not uniform or varied):
                neural = saliency.colour_prior(small, neural)
            neural = saliency.boundary(small, neural)
    if neural is not None:
        foreground = neural > 100
    elif use_grab:
        pad = max(1, min(rows, cols) // 55)
        labels = np.full((rows, cols), cv.GC_PR_FGD, np.uint8)
        labels[bg] = cv.GC_PR_BGD
        if np.sum(labels == cv.GC_PR_FGD) < 0.03 * labels.size or bg.mean() < 0.03:
            labels[:] = cv.GC_PR_BGD
            labels[rows // 10 : rows * 9 // 10, cols // 10 : cols * 9 // 10] = cv.GC_PR_FGD
        labels[:pad] = labels[-pad:] = cv.GC_BGD
        labels[:, :pad] = labels[:, -pad:] = cv.GC_BGD
        if pointed:
            # Initialize a probable region near the click, keeping the seed definite.
            r = max(4, min(rows, cols) // 5)
            if not uniform or bg[y, x]:
                labels[:] = cv.GC_PR_BGD
                cv.circle(labels, (x, y), r, cv.GC_PR_FGD, -1)
                labels[0, :] = labels[-1, :] = cv.GC_BGD
                labels[:, 0] = labels[:, -1] = cv.GC_BGD
            cv.circle(labels, (x, y), max(1, r // 18), cv.GC_FGD, -1)
        model = lambda: np.zeros((1, 65), np.float64)
        cv.grabCut(small, labels, None, model(), model(), 4, cv.GC_INIT_WITH_MASK)
        foreground = (labels == cv.GC_FGD) | (labels == cv.GC_PR_FGD)
        if foreground.mean() < 0.001 and uniform:
            foreground = ~bg
    else:
        foreground = ~bg
    if pointed:
        _, objects = cv.connectedComponents(foreground.astype("uint8"))
        media.require(objects[y, x] != 0, "mask")
        foreground = objects == objects[y, x]
    media.require(0.0005 < foreground.mean() < 0.9999, "mask")
    raw = foreground.astype(np.uint8) * 255
    if neural is not None:
        raw = cv.min(neural, cv.dilate(raw, np.ones((7, 7), np.uint8))) if pointed else neural
    studio = (
        saliency.studio_mask(small, raw, adj.tolerance)
        if adj.cut in ("auto", "pro") and uniform and adj.pick is None
        else None
    )
    if studio is not None:
        alpha = saliency.studio_alpha(bgr, studio)
    else:
        alpha = cv.resize(raw, (w, h), interpolation=cv.INTER_LINEAR)
        if factor < 1 or neural is not None:
            alpha = saliency.guided_alpha(bgr, alpha, colour=adj.cut == "pro")
    if adj.cut in ("auto", "pro"):
        alpha[alpha <= 5] = 0
        alpha[alpha >= 250] = 255
    if adj.spill:
        radius = abs(adj.spill)
        brush = cv.getStructuringElement(cv.MORPH_ELLIPSE, (radius * 2 + 1, radius * 2 + 1))
        alpha = (cv.dilate if adj.spill > 0 else cv.erode)(alpha, brush)
    if adj.feather:
        alpha = cv.GaussianBlur(alpha, (0, 0), adj.feather * 0.55)
    return alpha


def read_rgba(path: Path):
    with Image.open(path) as src:
        media.require(src.width * src.height <= 16_000_000 and max(src.size) <= 8192, "limit")
        return ImageOps.exif_transpose(src).convert("RGBA")


RECIPES = {
    "classic": [("restore", 76), ("sharpen", 30)],
    "faded": [("balance", 0), ("clahe", 2), ("saturation", 125)],
    "detail": [("denoise", 9), ("sharpen", 148)],
    "dim": [("gamma", 175), ("restore", 55), ("light", 5)],
    "dust": [("scratch", 55), ("denoise", 9)],
    "silk": [("median", 1), ("denoise", 21)],
    "paper": [("shadows", 0), ("contrast", 110)],
}
# RGB offsets, contrast, saturation, gamma. The UI and exports share this processor.
LOOKS = {
    "amber": ((16, 5, -14), 106, 113, 104),
    "polar": ((-13, 3, 19), 108, 92, 103),
    "velvet": ((-10, 5, -5), 126, 122, 90),
    "studio": ((6, 3, 0), 109, 108, 121),
    "chrome": ((2, 2, 2), 131, 25, 108),
    "matte": ((10, 6, 7), 80, 77, 108),
    "sunrise": ((23, -6, 6), 96, 118, 114),
}


def suggest(path, kind):
    im = read_rgba(path)
    im.thumbnail((1100, 1100), Image.Resampling.LANCZOS)
    gray = np.asarray(im.convert("L"))
    low, mid, high = np.percentile(gray, [3, 50, 97])
    contrast = high - low
    residual = cv.absdiff(gray, cv.medianBlur(gray, 3))
    noise = float(np.percentile(residual, 68))
    sharp = float(cv.Laplacian(gray, cv.CV_32F).var())
    sat = np.asarray(im.convert("HSV"))[:, :, 1].mean()
    doc = kind == "document"
    if doc:
        # Keep coloured stamps when possible. Paper uses illumination normalization.
        fx = dict(
            recovery="paper",
            strength=70 if sat > 40 else 95,
            contrast=118 if contrast < 150 else 104,
            sharp=35 if sharp < 700 else 12,
            noise=min(9, round(noise)),
            gamma=100,
            clarity=10,
            tone=0,
            saturation=100,
            filter="threshold" if sat < 15 and contrast < 75 and sharp > 35 and mid > 110 else "none",
            light=0,
        )
    else:
        recipe = (
            "dim"
            if mid < 80
            else "faded"
            if contrast < 145 and sat > 12
            else "silk"
            if noise > 11
            else "classic"
        )
        fx = dict(
            recovery=recipe,
            strength=56 if recipe == "dim" else 68,
            contrast=108 if contrast < 148 else 100,
            saturation=110 if 10 < sat < 55 else 100,
            gamma=119 if mid < 85 else 92 if mid > 190 else 100,
            light=0,
            noise=min(15, max(0, round(noise * 1.1))),
            clarity=24 if contrast < 170 else 12,
            tone=22 if contrast < 135 else 0,
            sharp=48 if sharp < 300 else 15,
            filter="none",
        )
    return dict(
        settings=fx,
        brightness=round(mid),
        contrast=round(contrast),
        noise=round(noise),
        sharpness=round(sharp),
    )


def enhance(x, adj):
    # Work on luminance, limiting halos around already sharp edges.
    ycc = cv.cvtColor(x, cv.COLOR_BGR2YCrCb)
    y = ycc[:, :, 0].copy()
    if adj.noise:
        y = cv.fastNlMeansDenoising(y, None, adj.noise, 7, 15)
    if adj.tone:
        k = adj.tone / 100
        y = cv.addWeighted(y, 1 - k, cv.createCLAHE(2.1, (8, 8)).apply(y), k, 0)
    if adj.clarity:
        radius = max(1.2, min(9, min(y.shape) / 95))
        detail = y.astype("float32") - cv.GaussianBlur(y, (0, 0), radius)
        y = media.cast(y + np.clip(detail, -24, 24) * (adj.clarity / 100))
    ycc[:, :, 0] = y
    return cv.cvtColor(ycc, cv.COLOR_YCrCb2BGR)


def adjust(x, adj):
    if adj.noise or adj.clarity or adj.tone:
        x = enhance(x, adj)
    if adj.recovery != "none" and adj.strength:
        original = x
        for op, value in RECIPES[adj.recovery]:
            x = media.apply(x, {"op": op, "value": value})
        mix = adj.strength / 100
        x = cv.addWeighted(original, 1 - mix, x, mix, 0)
    if adj.red or adj.green or adj.blue:
        x = media.cast(x.astype("int16") + np.int16([adj.blue, adj.green, adj.red]))
    for key, default in [("light", 0), ("contrast", 100), ("saturation", 100), ("gamma", 100)]:
        val = getattr(adj, key)
        if val != default:
            x = media.apply(x, {"op": key, "value": val})
    if adj.filter in LOOKS:
        rgb, contrast, saturation, gamma = LOOKS[adj.filter]
        x = media.cast(x.astype("int16") + np.int16(rgb[::-1]))
        for op, value in [("contrast", contrast), ("saturation", saturation), ("gamma", gamma)]:
            x = media.apply(x, {"op": op, "value": value})
    elif adj.filter != "none":
        v = {"clahe": 2, "edges": 55, "threshold": 12, "binary": adj.threshold}.get(adj.filter, 0)
        x = media.apply(x, {"op": adj.filter, "value": v})
    for op, v in [
        ("blur", adj.blur),
        ("median", adj.median),
        ("denoise", adj.smooth),
        ("sharpen", adj.sharp),
    ]:
        if v:
            x = media.apply(x, {"op": op, "value": v})
    return x


def previews(path: Path, styles: list[Adjust]):
    """One decode and one strip per request. The client reapplies current alpha and layers."""
    im = read_rgba(path)
    im.thumbnail((208, 208), Image.Resampling.LANCZOS)
    original = media.rgb(im.convert("RGB"))
    strip = Image.new("RGB", (im.width * len(styles), im.height))
    for i, adj in enumerate(styles):
        strip.paste(media.pil(adjust(original, adj)), (im.width * i, 0))
    return strip


def render(path: Path, adj: Adjust):
    im = read_rgba(path)
    alpha = np.asarray(im.getchannel("A"))
    x = media.rgb(im.convert("RGB"))
    # Respect the supplied silhouette on cut-out PNGs and WebPs. Explicit
    # solid-color and GrabCut modes can still refine a partially masked image.
    already_cut = adj.cut == "auto" and np.count_nonzero(alpha < 10) > alpha.size * 0.02
    if adj.cut != "off" and not already_cut:
        mask = segment(x, adj, alpha)
        if adj.cut == "remove":
            area = cv.dilate(np.uint8(mask > 55) * 255, np.ones((5, 5), np.uint8))
            media.require(np.mean(area > 0) < 0.78, "mask")
            # Bound the cost of filling large objects, preserving all other pixels.
            factor = min(1, 1000 / max(area.shape))
            if factor < 1:
                dims = (max(1, round(im.width * factor)), max(1, round(im.height * factor)))
                fill = cv.inpaint(cv.resize(x, dims), cv.resize(area, dims), 4, cv.INPAINT_TELEA)
                fill = cv.resize(fill, im.size, interpolation=cv.INTER_CUBIC)
                x = np.where(area[:, :, None] > 0, fill, x)
            else:
                x = cv.inpaint(x, area, 4, cv.INPAINT_TELEA)
        else:
            if adj.cut in ("pro", "auto") and np.all(alpha == 255):
                x = saliency.decontaminate(x, mask, adj.cleanup if adj.cut == "pro" else 42)
            alpha = cv.min(alpha, mask)
    output = media.pil(adjust(x, adj))
    output.putalpha(Image.fromarray(alpha))
    return output


FORMATS = {
    "png": "PNG",
    "jpg": "JPEG",
    "webp": "WEBP",
    "tiff": "TIFF",
    "bmp": "BMP",
    "pdf": "PDF",
    "svg": "SVG",
}


def export_size(scene, resolution):
    w, h = scene["w"], scene["h"]
    if resolution.startswith("px-"):
        suffix = resolution[3:]
        media.require(suffix.isascii() and suffix.isdecimal() and len(suffix) <= 4)
        media.require(1 <= int(suffix) <= 8192, "limit")
        k = int(suffix) / max(w, h)
        out = max(1, int(w * k + 0.5)), max(1, int(h * k + 0.5))
        media.require(out[0] * out[1] <= 16_000_000, "limit")
        return out
    media.require(resolution in ("native", "2k", "4k"))
    if resolution == "native":
        return w, h
    longest = 3840 if resolution == "4k" else 2048
    scale = longest / max(w, h)
    return max(1, int(w * scale + 0.5)), max(1, int(h * scale + 0.5))


def export(
    stream, target, fmt, quality, scene, trace_options=None, resolution="native", matte="#ffffff"
):
    start = time.perf_counter()
    media.require(fmt in FORMATS and 10 <= quality <= 100)
    with Image.open(stream, formats=["PNG"]) as raw:
        media.require(raw.width * raw.height <= 16_000_000 and max(raw.size) <= 8192, "limit")
        media.require(raw.size == export_size(scene, resolution))
        media.require(fmt != "svg" or resolution == "native")
        im = raw.convert("RGBA")
    if fmt in ("jpg", "pdf", "bmp"):
        opaque = Image.new("RGB", im.size, matte)
        opaque.paste(im, mask=im.getchannel("A"))
        im = opaque
    kwargs = {"quality": quality} if fmt in ("jpg", "pdf", "webp") else {}
    if fmt == "jpg" and (quality >= 94 or resolution != "native"):
        kwargs["subsampling"] = 0
        kwargs["optimize"] = True
    if fmt == "webp" and resolution != "native":
        kwargs["method"] = 5
        kwargs["exact"] = True
    if fmt == "tiff":
        kwargs["compression"] = "tiff_deflate"
    if fmt == "png":
        kwargs["compress_level"] = 4
    details = {}
    if fmt == "svg":
        data, details = vectors.trace(im, trace_options or vectors.Trace())
        target.write_bytes(data)
    else:
        im.save(target, format=FORMATS[fmt], **kwargs)
    report = {
        **details,
        "width": im.width,
        "height": im.height,
        "mode": im.mode,
        "quality": quality,
        "ms": round(1000 * (time.perf_counter() - start), 2),
        "editor": "photo",
        "resolution": resolution,
        "design": scene,
    }
    return dict(
        ext=fmt,
        sha=media.sha256(target),
        size=target.stat().st_size,
        report=report,
        steps=[{"op": "compose", "value": len(scene["layers"])}],
    )
