"""Local cutout regression checks with known object alpha and RGB values."""

import cv2 as cv
import numpy as np

from server import foreground, photo


def test_studio_recovers_handle_opening_and_fine_lines(monkeypatch):
    # Equal apparent brightness, different hues. The coarse network prior ignores
    # the wire, occludes the handle and includes an isolated background speck.
    bg = (235, 232, 230)
    fg = (193, 231, 248)
    truth = np.zeros((500, 760), np.uint8)
    cv.rectangle(truth, (185, 82), (455, 407), 255, -1)
    cv.ellipse(truth, (470, 260), (119, 88), 0, 0, 360, 255, 14, cv.LINE_AA)
    cv.line(truth, (190, 240), (32, 224), 255, 2, cv.LINE_AA)
    cv.circle(truth, (313, 256), 38, 0, -1, cv.LINE_AA)
    mask = truth.copy()
    mask[:, :185] = 0
    cv.circle(mask, (313, 256), 45, 255, -1)
    prior = cv.GaussianBlur(mask, (15, 15), 3)
    monkeypatch.setattr(foreground, "consensus", lambda image: prior)
    a = truth[:, :, None] / 255
    rgb = np.uint8(np.rint((1 - a) * bg + a * fg))
    cv.circle(rgb, (610, 400), 4, fg, -1)
    # Keep small bright details inside the dark material.
    cv.circle(rgb, (242, 119), 5, bg, -1)
    got = photo.segment(rgb, photo.Adjust(cut="pro", feather=0))
    assert got[256, 313] == got[260, 534] == got[400, 610] == 0
    assert got[119, 242] == got[232, 111] == 255
    want, have = truth > 127, got > 127
    assert (want & have).sum() / (want | have).sum() > 0.997


def test_textured_scene_uses_foreground_and_background_distributions():
    y, x = np.mgrid[:420, :560]
    object_mask = (x > 126) & (x < 425) & (y > 60) & (y < 353)
    foreground_rgb = np.stack([x % 13 + 38, 89 + y % 9, 124 + y % 13], axis=2)
    background_rgb = np.stack([x % 23 + 112, 168 + y % 7, 172 + y % 23], axis=2)
    image = np.uint8(np.where(object_mask[..., None], foreground_rgb, background_rgb))
    truth = np.uint8(object_mask) * 255
    estimate = cv.GaussianBlur(np.roll(truth, 6, axis=1), (15, 15), 3)
    assert foreground.studio_mask(image, estimate, 45) is None
    result = foreground.colour_prior(image, estimate)
    assert cv.absdiff(truth, result).mean() < cv.absdiff(truth, estimate).mean() * 0.45
    # Constant colour supplies no evidence for overriding a neural prediction.
    assert np.array_equal(foreground.colour_prior(np.zeros_like(image), estimate), estimate)


def test_halo_correction_preserves_opaque_pixels_and_unmixes_fringes():
    alpha = np.zeros((96, 96), np.uint8)
    alpha[:, 45:50] = [21, 64, 128, 185, 229]
    alpha[:, 50:] = 255
    ratio = alpha[:, :, None] / 255
    color = np.uint8([11, 46, 89])
    image = np.uint8(np.rint(color * ratio + 249 * (1 - ratio)))
    assert np.array_equal(foreground.decontaminate(image, alpha, 0), image)
    result = foreground.decontaminate(image, alpha, 100)
    assert np.array_equal(result[:, 50:], image[:, 50:])
    assert np.array_equal(result[:, :45], image[:, :45])
    assert np.abs(result[:, 45:50].astype(float) - color).mean() < 2


def test_high_resolution_edge_processing_has_no_strip_seams():
    h, w = 1150, 1400
    # The same colour boundary crosses many processing strips.
    mask = np.zeros((h, w), np.uint8)
    mask[:, w // 2 :] = 255
    estimate = cv.GaussianBlur(mask, (21, 21), 4)
    image = np.full((h, w, 3), (237, 211, 198), np.uint8)
    image[:, w // 2 :] = (35, 245, 208)
    refined = foreground.guided_alpha(image, estimate, colour=True)
    assert np.ptp(refined, axis=0).max() <= 1
    assert cv.absdiff(mask, refined).mean() < cv.absdiff(mask, estimate).mean()
