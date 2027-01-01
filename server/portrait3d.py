"""Optional bust projection and source-aware crown repair. No person data is persisted."""

from dataclasses import dataclass

import cv2 as cv
import numpy as np


@dataclass
class Region:
    center: float
    width: float
    eyes: float
    height: float
    crown: float
    manual: bool


def locate(rgb, mask, setting=0):
    """Use the photographed face as a fixed texture anchor. Positive values set hair depth in percent."""
    if setting < 0:
        return None
    h, w = mask.shape
    gray = cv.cvtColor(np.where(mask[..., None] > 0, rgb, 128).astype(np.uint8), cv.COLOR_RGB2GRAY)
    factor = min(1.0, 600 / max(h, w))
    small = cv.resize(gray, None, fx=factor, fy=factor, interpolation=cv.INTER_AREA)
    from skimage.data import lbp_frontal_face_cascade_filename
    from skimage.feature import Cascade

    detector = Cascade(lbp_frontal_face_cascade_filename())
    minimum = max(30, round(0.11 * small.shape[1]))
    maximum = min(small.shape)
    found = (
        detector.detect_multi_scale(
            small,
            scale_factor=1.15,
            step_ratio=1.16,
            min_size=(minimum, minimum),
            max_size=(maximum, maximum),
            min_neighbor_number=6,
        )
        if maximum > minimum
        else []
    )
    faces = [(f["c"], f["r"], f["width"], f["height"]) for f in found]
    for box in sorted(faces, key=lambda f: -int(f[2])):
        x, y, a, b = np.array(box) / factor
        cx = (x + a / 2) / w
        eyes = (y + 0.41 * b) / h
        if 0.22 < cx < 0.78 and eyes < 0.56 and a / w > 0.11 and b / h > 0.095:
            # Limit automatic correction to the strip above the forehead.
            return Region(
                cx,
                a / w,
                eyes,
                b / h,
                setting / 100 if setting else max(0.015, eyes - 0.36 * b / h),
                setting > 0,
            )
    if setting:
        end = setting / 100
        return Region(0.5, 0.46, min(end + 0.10, 0.48), 0.33, end, True)
    return None


def fix_views(views, region):
    """Remove matte that survived inside the segmented head, including opaque pixels.

    White contaminations can be in source texels themselves. Correct the atlas
    as well as the vertex fallback; editing only one leaves the other visible.
    """
    if region is None:
        return views, None
    samples = []
    strips = []
    for rgb, mask in views:
        h, w = mask.shape
        end = min(h, max(2, round(region.crown * h)))
        stop = min(h, end + max(3, round(0.035 * h)))
        inside = cv.erode(mask, np.ones((3, 3), np.uint8), borderType=cv.BORDER_CONSTANT, borderValue=0)
        pixels = rgb[max(0, round(end * 0.27)) : end][inside[max(0, round(end * 0.27)) : end] != 0]
        if len(pixels) > 18:
            samples.append(np.percentile(pixels, 35, axis=0))
        strips.append((end, stop))
    if not samples:
        return views, None
    anchor = np.median(samples, axis=0)
    # With a single image require a distinctly dark upper head. Automatic
    # cleanup also requires the face detector and edge connection below.
    dark_limit = 61 if len(views) == 1 else 85
    if not region.manual and (
        anchor.mean() > dark_limit or np.ptp(anchor) > 46 or len(samples) < min(2, len(views))
    ):
        return views, None
    if region.manual and anchor.mean() > 110:
        # A fully blown crown may have no dark pixels until just below the strip.
        interior = [rgb[:stop][mask[:stop] > 0] for (rgb, mask), (_, stop) in zip(views, strips)]
        anchor = np.percentile(np.concatenate(interior), 10, axis=0)
        if anchor.mean() > 120:
            return views, None
    repaired = []
    for (rgb, mask), (end, stop) in zip(views, strips):
        part = rgb[:stop].astype(np.float32)
        luma = part.mean(2)
        limit = max(84, anchor.mean() + 52)
        good = (luma < limit) & (mask[:stop] != 0)
        if good.any():
            _, ix = cv.distanceTransformWithLabels(
                np.uint8(~good), cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
            )
            interior = part[good][ix - 1]
            shade = cv.GaussianBlur(interior, (0, 0), 1.4)
            replacement = 0.46 * interior + 0.34 * shade + 0.2 * anchor
        else:
            replacement = anchor
        amount = np.clip((luma - limit) / 42, 0, 1)
        if not region.manual:
            amount *= np.clip((40 - np.ptp(part, axis=2)) / 18, 0, 1)
            # Only follow automatic corrections connected to the outer edge.
            count, label = cv.connectedComponents(np.uint8((amount > 0) | (mask[:stop] == 0)))
            linked = np.zeros(count, bool)
            linked[label[0]] = True
            linked[label[mask[:stop] == 0]] = True
            linked[0] = False
            amount *= linked[label]
        amount *= np.clip((stop - np.arange(stop)[:, None]) / max(1, stop - end), 0, 1)
        adjusted = rgb.copy()
        amount *= mask[:stop] != 0
        adjusted[:stop] = np.rint(part + (replacement - part) * amount[..., None]).clip(0, 255)
        repaired.append((adjusted, mask))
    return repaired, anchor


def face_weights(mesh, u, v, region):
    """Pin eyes and the central face to one camera. Occlusion still takes precedence."""
    dx = (u - region.center) / (region.width * 0.51)
    dy = (v - region.eyes - region.height * 0.085) / (region.height * 0.59)
    return np.clip((1.04 - dx**2 - dy**2) * 3, 0, 1) * np.clip(mesh.vertex_normals[:, 2] * 6, 0, 1)


def fix_unseen(mesh, colours, region, anchor):
    """Bound unsupported neural highlights by real samples, including deep unobserved caps."""
    if region is None or anchor is None:
        return colours
    h = mesh.vertices[:, 1]
    v = (h.max() - h) / max(1e-7, np.ptp(h))
    fade = np.clip((region.crown + 0.025 - v) / 0.025, 0, 1)
    excess = colours.mean(1) - anchor.mean() / 255
    blend = np.clip((excess - 0.16) / 0.18, 0, 1) * fade
    return colours + (anchor[None, :] / 255 - colours) * blend[:, None]
