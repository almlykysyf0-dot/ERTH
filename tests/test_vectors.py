"""Regression checks for the editable SVG export, independent of storage or login."""

import xml.etree.ElementTree as ET

import numpy as np
import pytest
from PIL import Image, ImageDraw
from pydantic import ValidationError

from server.vectors import Trace, trace


def test_vector_radial_ramp_with_off_center_highlight():
    y, x = np.mgrid[0:240, 0:360]
    radius = np.hypot(x - 138, y - 102)
    image = Image.fromarray(
        np.uint8(np.stack([200 - 0.5 * radius, 140 - 0.4 * radius, 65 + 0.4 * radius], -1))
    )
    data, report = trace(image, Trace())
    svg = ET.fromstring(data)
    ramp = svg.find(".//{*}radialGradient")
    assert ramp is not None
    assert float(ramp.get("cx")) / 2 == pytest.approx(138, abs=4)
    assert float(ramp.get("cy")) / 2 == pytest.approx(102, abs=4)
    assert report["gradients"] == 1 and report["paths"] == 1
    assert len(data) < 2000 and b"<image" not in data
    plain, _ = trace(image, Trace(gradients=False))
    assert b"Gradient" not in plain


def test_vector_textured_photo_preserves_size_and_contains_only_local_paint():
    y, x = np.mgrid[:436, :672]
    rgb = np.uint8(
        np.stack([x % 240, 125 + 106 * np.cos(y / 3 + x / 6), 93 + 82 * np.sin(x * y / 4800)], axis=-1)
    )
    image = Image.fromarray(rgb)
    data, report = trace(image, Trace(mode="realistic", colors=1024))
    svg = ET.fromstring(data)
    assert (report["traceWidth"], report["traceHeight"]) == image.size
    assert report["paths"] == len(svg.findall(".//{*}path"))
    assert report["textureColors"] > 96 and not report["reduced"]
    assert b'id="shapes"' in data and b'id="texture"' in data
    assert not any(token in data for token in (b"<image", b"base64", b"<script", b"href="))
    assert data == trace(image, Trace(mode="realistic", colors=1024))[0]
    simplified, info = trace(image, Trace(texture=False, curves=False))
    assert b'id="texture"' not in simplified and b"<filter" not in simplified
    assert not info["textureColors"]


@pytest.mark.parametrize("mode", ["ink", "color"])
def test_vector_ring_uses_arcs_and_keeps_inner_hole(mode):
    art = Image.new("RGB", (160, 160), "white")
    pen = ImageDraw.Draw(art)
    pen.ellipse((13, 13, 146, 146), fill="black")
    pen.ellipse((46, 46, 113, 113), fill="white")
    data, _ = trace(art, Trace(mode=mode, colors=2))
    root = ET.fromstring(data)
    assert root.get("fill-rule") == "evenodd"
    assert any(
        p.get("d").count("A") == 4 and p.get("d").count("Z") == 2 for p in root.findall(".//{*}path")
    )
    assert b"<image" not in data and b"<filter" not in data


def test_vector_alpha_and_blank_inputs():
    art = Image.new("RGBA", (90, 120), (90, 70, 210, 0))
    with pytest.raises(ValueError, match="emptytrace"):
        trace(art, Trace())
    ImageDraw.Draw(art).rounded_rectangle((10, 10, 80, 100), 14, fill=(11, 45, 117, 111))
    data, _ = trace(art, Trace())
    assert b"<mask " in data and b"#6f6f6f" in data and b"#5a46d2" not in data
    with pytest.raises(ValueError, match="emptytrace"):
        trace(Image.new("RGB", (60, 60), "white"), Trace(mode="ink"))


def test_vector_limits_and_analysis_size():
    with pytest.raises(ValidationError):
        Trace(colors=100)
    with pytest.raises(ValidationError):
        Trace(mode="realistic", colors=4096)
    assert Trace(colors=8).mode == "color"
    svg, report = trace(Image.new("RGB", (2800, 112), "red"), Trace(detail=1))
    assert ET.fromstring(svg).get("width") == "2800"
    assert report["reduced"] and report["traceWidth"] == 900
    assert report["paths"] == 1 and b"<image" not in svg
