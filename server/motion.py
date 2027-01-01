"""Stateless local frame reconstruction and bounded offline rendering."""

import io
import shutil
import tempfile
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image

from . import media
from .db import WORK
from .media import require


def picture(stream):
    with Image.open(stream, formats=["PNG", "JPEG", "WEBP"]) as img:
        require(
            min(img.size) >= 8 and max(img.size) <= 4096 and img.width * img.height <= 9_000_000, "limit"
        )
        return img.convert("RGBA")


def refine(stream, method):
    image = picture(stream)
    if method == "clean":
        rgba = np.asarray(image)
        mask = np.uint8(rgba[:, :, 3] < 235) * 255
        require(0 < mask.mean() < 253, "mask")
        mask = cv.dilate(mask, np.ones((5, 5), np.uint8))
        # Multi-resolution fill only on holes left by the segmented characters.
        factor = min(1, 520 / max(image.size))
        target = tuple(round(i * factor) for i in image.size)
        small = cv.resize(rgba[:, :, :3], target, interpolation=cv.INTER_AREA)
        missing = cv.resize(mask, target, interpolation=cv.INTER_NEAREST)
        repair = cv.inpaint(small, missing, 4, cv.INPAINT_TELEA)
        restored = cv.resize(repair, image.size, interpolation=cv.INTER_CUBIC)
        image = Image.fromarray(np.where(mask[..., None] > 0, restored, rgba[:, :, :3]))
    elif method == "detail":
        from . import upscale

        require(image.width * image.height <= 4_200_000, "limit")
        for step in upscale.infer(image, image.size, 72):
            if isinstance(step, Image.Image):
                image = step
    else:
        raise ValueError("invalid")
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def render(stream, fmt, fps, rate):
    require(fmt in ("mp4", "gif", "mov", "webm"))
    require(shutil.which("ffmpeg"), "ffmpeg")
    with tempfile.TemporaryDirectory(dir=WORK) as folder:
        root = Path(folder)
        target = root / ("movie." + fmt)
        count = 0
        size = None
        total = 0
        while header := stream.read(4):
            length = int.from_bytes(header, "little")
            require(
                len(header) == 4 and 0 < length <= 32_000_000 and count < min(1800, 60 * fps), "limit"
            )
            raw = stream.read(length)
            require(len(raw) == length)
            im = picture(io.BytesIO(raw))
            if not size:
                size = im.size
            require(im.size == size and size[0] % 2 == 0 and size[1] % 2 == 0)
            total += im.width * im.height
            require(total <= 750_000_000, "limit")
            # Re-encode validated stills. FFmpeg never sees imported container data or filenames.
            im.convert("RGB").save(root / f"{count:05d}.jpg", quality=96, subsampling=0)
            count += 1
        require(count > 0)
        opts = [
            "ffmpeg",
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-threads",
            "2",
            "-framerate",
            str(fps),
            "-f",
            "image2",
            "-i",
            str(root / "%05d.jpg"),
            "-an",
        ]
        if fmt == "gif":
            opts += [
                "-filter_complex",
                "split[a][b];[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=bayer",
                "-loop",
                "0",
            ]
        else:
            opts += ["-threads", "4", "-pix_fmt", "yuv420p", "-b:v", str(rate) + "k"]
            if fmt == "webm":
                opts += ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "5"]
            else:
                opts += ["-c:v", "libx264", "-preset", "veryfast", "-movflags", "+faststart"]
        media.execute(opts + ["-fs", "180M", str(target)], 240)
        require(target.is_file() and 0 < target.stat().st_size < 180_000_000, "limit")
        return target.read_bytes()
