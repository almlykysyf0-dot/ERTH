"""Quality and resource limits of the local super-resolution path."""

import io

import numpy as np
import pytest
from PIL import Image


def test_tiled_inference_matches_whole_image():
    from server import upscale as sr

    y, x = np.mgrid[:67, :163]
    rgb = np.stack([x % 32 * 8, y % 21 * 12, (x + y) % 64 * 4], axis=-1).astype(np.uint8)
    model = sr.load()
    tensor = np.ascontiguousarray(rgb.transpose(2, 0, 1)[None], dtype=np.float32) / 255.0
    raw = model.run(["output"], {"input": tensor})[0][0]
    expected = np.clip(raw.transpose(1, 2, 0) * 255 + 0.5, 0, 255).astype(int)
    im = Image.fromarray(rgb).convert("RGBA")
    steps = list(sr.infer(im, (652, 268), 100))
    assert steps[:-1] == [48, 97]
    actual = np.asarray(steps[-1])[:, :, :3].astype(int)
    assert abs(actual - expected).max() <= 2


def test_transparent_edges_bounds_and_output():
    from server import upscale as sr

    im = Image.new("RGBA", (32, 24), (201, 7, 9, 0))
    im.putpixel((12, 8), (1, 200, 5, 6))
    assert np.array_equal(sr.edge_fill(np.asarray(im))[10, 11], [1, 200, 5])
    im.putpixel((21, 16), (5, 155, 0, 255))
    out = list(sr.infer(im, (64, 48), 75))[-1]
    assert (
        out.getchannel("A").tobytes()
        == im.getchannel("A").resize((64, 48), Image.Resampling.LANCZOS).tobytes()
    )
    assert sr.dimensions(400, 275, "4k", "lanczos") == (3840, 2640)
    for case in [
        (0, 0, "4k", "esrgan"),
        (1400, 1200, "4", "esrgan"),
        (5000, 5, "2", "nearest"),
        (400, 400, "3", "esrgan"),
        (400, 400, "1", "bicubic"),
        (20, 30, "1", "unknown"),
    ]:
        with pytest.raises(ValueError):
            sr.dimensions(*case)


def test_cancel_event_scoped_to_owner_and_request(tmp_path):
    from server import upscale as sr

    path = tmp_path / "in.png"
    Image.new("RGBA", (302, 32), (90, 120, 55, 255)).save(path)
    ticket = ("owner", "asset", "1" * 32)
    stop = sr.register(ticket)
    try:
        stream = sr.stream(path, (604, 64), "esrgan", 85, stop=stop)
        assert next(stream) == b"\x00"
        assert next(stream) == bytes([32])
        assert not sr.cancel(("other", ticket[1], ticket[2]))
        assert not stop.is_set()
        assert sr.cancel(ticket)
        assert not list(stream)
        assert not sr.WORKER.locked()
    finally:
        sr.release(ticket)
    assert not sr.cancel(ticket)


def test_interrupted_preview_releases_worker(tmp_path, monkeypatch):
    from server import upscale as sr
    import threading

    gate = threading.BoundedSemaphore(1)
    monkeypatch.setattr(sr.jobs, "GATE", gate)
    path = tmp_path / "in.png"
    Image.new("RGBA", (156, 32), (100, 10, 37, 255)).save(path)
    before = sr.stream(path, (312, 64), "esrgan", 80)
    assert next(before) == b"\x00"
    assert next(before) == bytes([48])
    assert b"".join(sr.stream(path, (312, 64), "bilinear", 80)) == b"\xffbusySR"
    before.close()
    assert not sr.WORKER.locked() and gate.acquire(blocking=False)
    gate.release()
    monkeypatch.setattr(sr, "load", lambda: pytest.fail("Unexpected AI load"))
    for mode in sr.CLASSICAL:
        stream = b"".join(sr.stream(path, (312, 64), mode, 80))
        assert stream[:3] == bytes([0, 98, 100])
        assert Image.open(io.BytesIO(stream[3:])).size == (312, 64)
