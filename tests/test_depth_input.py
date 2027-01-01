"""3D preprocessing preserves useful source detail without changing stereo calibration."""

from io import BytesIO

import numpy as np
import pytest
from PIL import Image

from server import depth


def png(image, **options):
    data = BytesIO()
    image.save(data, format="PNG", **options)
    data.seek(0)
    return data


def test_large_padding_preserves_individual_features_and_stereo_dimensions():
    # A small subject on a 4K canvas, with isolated opaque flecks in the margins.
    canvas = Image.new("RGBA", (3840, 2160), (255, 255, 255, 0))
    fg = (19, 12, 31, 255)
    canvas.paste(fg, (1810, 860, 2010, 1110))
    canvas.paste(fg, (1831, 813, 1832, 860))
    for x in range(1820, 1860, 2):
        canvas.putpixel((x, 907), (253, 232, 214, 255))
    canvas.putpixel((3, 4), fg)
    canvas.putpixel((3790, 2154), fg)
    stream = png(canvas)
    frame, size = depth.read(stream)
    rgb, mask = depth.crop(frame, "pro")
    assert size == canvas.size and mask.shape == (297, 200)
    assert mask[0, 21] == 1 and mask[0].sum() == 1
    assert (rgb[94, 10:50:2] == [253, 232, 214]).all()
    assert (rgb[94, 11:50:2] == fg[:3]).all()
    stereo, original = depth.read(stream, trim=False)
    assert stereo.shape == (720, 1280, 4) and original == size


def test_palette_alpha_and_orientation_are_resolved_before_trimming():
    photo = Image.new("P", (2200, 600), 0)
    photo.putpalette([234, 223, 204, 25, 23, 47])
    photo.paste(1, (1200, 110, 1430, 210))
    exif = Image.Exif()
    exif[274] = 6
    frame, size = depth.read(png(photo, transparency=0, exif=exif))
    rgb, mask = depth.crop(frame, "pro")
    assert size == (600, 2200)
    assert mask.shape == (230, 100) and mask.all()
    assert (rgb == [25, 23, 47]).all()


def test_explicit_mask_is_authoritative_for_tight_and_faded_cutouts(monkeypatch):
    monkeypatch.setattr(depth, "segment", lambda *_a, **_kw: pytest.fail("unexpected segmentation"))
    frame = np.full((512, 512, 4), 255, np.uint8)
    for margin, opacity in ((1, 255), (237, 84)):
        frame[:, :, 3] = 0
        frame[margin:-margin, margin:-margin, 3] = opacity
        frame[4, 3, 3] = 255
        _, mask = depth.crop(frame)
        assert mask.shape == (512 - 2 * margin, 512 - 2 * margin) and mask.all()


@pytest.mark.parametrize("matte, colour", [(255, [15, 22, 27]), (0, [205, 171, 152])])
def test_edge_matte_cleaning_keeps_correct_alpha_and_highlights(matte, colour):
    rgba = np.zeros((90, 90, 4), np.uint8)
    rgba[10:80, 10:80] = (*colour, 255)
    for i, strength in enumerate((135, 160, 195, 211)):
        opacity = strength / 255
        rgba[10 + i, 10:80, :3] = np.rint(np.array(colour) * opacity + matte * (1 - opacity))
        rgba[10 + i, 10:80, 3] = strength
        rgba[79 - i, 10:80, 3] = strength
    rgba[11, 60, :3] = (255, 255, 255)
    rgba[30, 30] = (255, 255, 255, 190)
    before = rgba.copy()
    rgb, mask = depth.crop(rgba)
    assert mask.shape == (70, 70) and mask.all()
    assert np.max(np.abs(rgb[:4, :48] - np.array(colour))) <= 1
    assert (rgb[-4:] == colour).all()
    assert (rgb[1, 50] == 255).all() and (rgb[20, 20] == 255).all()
    assert np.array_equal(rgba, before)


def test_invalid_or_empty_sources_still_fail_before_inference():
    with pytest.raises(ValueError, match="limit"):
        depth.read(png(Image.new("RGBA", (10001, 48))))
    with pytest.raises(ValueError, match="mask"):
        depth.read(png(Image.new("RGBA", (1600, 80))))
    with pytest.raises(ValueError, match="mask"):
        depth.crop(np.zeros((150, 250, 4), np.uint8))


def test_no_3d_segmentation_cache_even_on_fallback(monkeypatch):
    calls = []

    def segment(bgr, settings, *, cache):
        calls.append((settings.cut, cache))
        if settings.cut == "pro":
            raise ValueError("mask")
        return np.uint8(bgr[:, :, 0] < 128) * 255

    monkeypatch.setattr(depth, "segment", segment)
    rgba = np.full((96, 96, 4), 255, np.uint8)
    rgba[12:84, 17:79, :3] = [69, 48, 35]
    _, mask = depth.crop(rgba, "pro")
    assert mask.shape == (72, 62) and mask.all()
    assert calls == [("pro", False), ("solid", False)]
