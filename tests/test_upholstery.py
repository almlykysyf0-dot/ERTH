"""Regression tests for seated objects and the ordinary reconstruction fallback."""

from io import BytesIO
import json
from pathlib import Path
import numpy as np
import trimesh
from PIL import Image

from server import upholstery


def angles():
    photos = Path(__file__).parents[1] / "web" / "public" / "media" / "armchair"
    views = []
    for idx, path in enumerate(sorted(photos.glob("*.jpg"))):
        with Image.open(path) as im:
            rgb = np.asarray(im.convert("RGB"))
        # Isolate this neutral-background test fixture independently of U2Net.
        mask = np.uint8(rgb.min(2) < 180)
        y, x = np.where(mask)
        crop = np.s_[y.min() : y.max() + 1, x.min() : x.max() + 1]
        rgb, mask = rgb[crop], mask[crop]
        if idx in (1, 2):
            rgb, mask = rgb[:, ::-1].copy(), mask[:, ::-1].copy()
        views.append((rgb, mask))
    return views


def test_structural_seat_is_measured_from_images_and_preserves_negative_space():
    views = angles()
    params = upholstery.measure(views)
    assert params and params.crease < params.edge < params.welt < params.height
    assert np.diff(params.rise).min() > -1e-6
    raw = upholstery.build(views, params, "fast")
    doc = json.loads(raw[20 : 20 + int.from_bytes(raw[12:16], "little")])
    assert doc["nodes"][0]["extras"]["structure"] == "upholstery"
    assert doc["images"][0]["mimeType"] == "image/png"
    mesh = trimesh.load(BytesIO(raw), file_type="glb", force="mesh", process=False)
    assert np.isfinite(mesh.vertices).all() and np.isfinite(mesh.visual.uv).all()
    mesh.merge_vertices(merge_tex=True, merge_norm=True)
    parts = mesh.split(only_watertight=False)
    assert len(parts) == 9 and all(piece.is_volume for piece in parts)
    assert sum(piece.extents[1] < 0.35 and piece.extents[0] < 0.25 for piece in parts) == 4
    coords = (mesh.vertices - mesh.bounds[0]) / mesh.extents
    x, y, z = coords.T
    assert not np.any((abs(x - 0.5) < 0.30) & (y > 0.55) & (z > 0.58))
    # Width is inferred from the aspect ratio, not a stored furniture model.
    wider = [
        (np.repeat(rgb, 2, axis=1), np.repeat(m, 2, axis=1)) if i % 2 == 0 else (rgb, m)
        for i, (rgb, m) in enumerate(views)
    ]
    assert upholstery.measure(wider) is None  # outside the supported envelope
    resized = [(rgb[::2, ::2], m[::2, ::2]) for rgb, m in views]
    assert abs(upholstery.measure(resized).width - params.width) < 0.01


def test_no_fitted_seat_when_evidence_missing():
    views = angles()
    assert upholstery.measure(views[:3]) is None
    assert upholstery.measure([views[0]] * 4) is None
    assert upholstery.measure([(np.full_like(rgb, 120), mask) for rgb, mask in views]) is None
    assert upholstery.measure([(rgb, np.ones_like(mask)) for rgb, mask in views]) is None
