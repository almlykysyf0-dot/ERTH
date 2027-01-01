"""Offline motion studio regression tests using only generated frames."""

import io
import json
import shutil

import numpy as np
import pytest
from PIL import Image


def encode(image, fmt="PNG"):
    out = io.BytesIO()
    image.save(out, format=fmt)
    return out.getvalue()


def frame(color="red", size=(64, 48)):
    raw = encode(Image.new("RGB", size, color), "JPEG")
    return len(raw).to_bytes(4, "little") + raw


@pytest.mark.parametrize("size", [(80, 64), (768, 512)])
def test_background_fills_only_the_hole_and_its_border(size):
    from server import motion

    w, h = size
    image = Image.new("RGBA", size, (75, 112, 161, 255))
    image.putpixel((2, 3), (17, 89, 211, 255))
    image.paste((255, 0, 0, 0), (w // 2 - 9, h // 2 - 9, w // 2 + 9, h // 2 + 9))
    result = motion.refine(io.BytesIO(encode(image)), "clean")
    with Image.open(io.BytesIO(result)) as output:
        assert output.format == "PNG" and output.mode == "RGB" and output.size == size
        assert np.array_equal(np.asarray(output)[:10], np.asarray(image)[:10, :, :3])
        assert np.allclose(output.getpixel((w // 2, h // 2)), (75, 112, 161), atol=8)


def test_invalid_refinement():
    from server import motion

    for alpha in (0, 255):
        with pytest.raises(ValueError, match="mask"):
            motion.refine(io.BytesIO(encode(Image.new("RGBA", (32, 32), (5, 4, 3, alpha)))), "clean")
    with pytest.raises(ValueError, match="limit"):
        motion.refine(io.BytesIO(encode(Image.new("RGBA", (7, 32)))), "clean")
    with pytest.raises(ValueError, match="invalid"):
        motion.refine(io.BytesIO(encode(Image.new("RGBA", (32, 32)))), "unknown")


def test_bad_batches_never_reach_encoder(monkeypatch, tmp_path):
    from server import motion

    monkeypatch.setattr(motion, "WORK", tmp_path)
    monkeypatch.setattr(motion.shutil, "which", lambda _: "ffmpeg")
    monkeypatch.setattr(motion.media, "execute", lambda *_: pytest.fail("Invalid batch reached FFmpeg"))
    valid = frame()
    for data in (
        b"",
        b"\x01\x00",
        bytes(4),
        (32_000_001).to_bytes(4, "little"),
        valid[:-1],
        frame(size=(63, 48)),
        valid + frame(size=(64, 50)),
        valid * 61,
    ):
        with pytest.raises(ValueError):
            motion.render(io.BytesIO(data), "mp4", 1, 800)
        assert not list(tmp_path.iterdir())
    with pytest.raises(ValueError):
        motion.render(io.BytesIO(valid), "unsupported", 12, 800)


@pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="Requires FFmpeg")
@pytest.mark.parametrize(
    "fmt,codec", [("mp4", "h264"), ("mov", "h264"), ("gif", "gif"), ("webm", "vp9")]
)
def test_movie_roundtrip(tmp_path, monkeypatch, fmt, codec):
    from server import motion

    monkeypatch.setattr(motion, "WORK", tmp_path)
    data = io.BytesIO(frame("red") + frame("green") + frame("blue"))
    movie = motion.render(data, fmt, 10, 800)
    assert not list(tmp_path.iterdir())
    target = tmp_path / f"test.{fmt}"
    target.write_bytes(movie)
    probe = motion.media.execute(
        [
            "ffprobe",
            "-v",
            "error",
            "-count_frames",
            "-show_entries",
            "stream=codec_name,width,height,nb_read_frames",
            "-of",
            "json",
            str(target),
        ]
    )
    (stream,) = json.loads(probe)["streams"]
    assert stream["codec_name"] == codec
    assert (stream["width"], stream["height"], int(stream["nb_read_frames"])) == (64, 48, 3)
