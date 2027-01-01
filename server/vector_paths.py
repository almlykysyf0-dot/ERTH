"""Topology, compact SVG path encoding, and full-resolution texture strokes."""

from math import cos, hypot, radians, sin

import cv2 as cv
import numpy as np


class DenseImage(Exception):
    """The base silhouette needs a smoother segmentation to stay editable."""


def _point(x, y):
    return f"{x:g},{y:g}"


def _ellipse(contour):
    """Replace a well-supported closed ellipse with two exact SVG arcs."""
    if len(contour) < 28:
        return ""
    (cx, cy), (width, height), degrees = cv.fitEllipse(contour)
    a, b = width / 2, height / 2
    if not np.isfinite([cx, cy, a, b, degrees]).all() or min(a, b) < 11 or max(a, b) > 10000:
        return ""
    if abs(cv.contourArea(contour) / (np.pi * a * b) - 1) > 0.025:
        return ""
    angle = radians(degrees)
    u, v = cos(angle), sin(angle)
    x, y = contour.reshape(-1, 2).T
    dx, dy = x - cx, y - cy
    radii = np.hypot((dx * u + dy * v) / a, (dy * u - dx * v) / b)
    if np.max(np.abs(radii - 1)) * max(a, b) > 1.55:
        return ""
    start = f"{cx + a * u:.2f},{cy + a * v:.2f}"
    other = f"{cx - a * u:.2f},{cy - a * v:.2f}"
    arc = f"A{a:.2f},{b:.2f} {degrees:.2f} 0 1 "
    return f"M{start}{arc}{other}{arc}{start}Z"


def isolines(coverage, epsilon, offset=(0, 0)):
    """Interpolate subpixel edges from original coverage for logos and ink."""
    solid = coverage >= 127.5
    edges = np.count_nonzero(solid[1:] != solid[:-1]) + np.count_nonzero(solid[:, 1:] != solid[:, :-1])
    if not solid.any() or edges > 52000:
        return ""
    from skimage.measure import find_contours

    paths = []
    # The outer zero pad closes contours that meet the canvas boundary.
    for ring in find_contours(np.pad(coverage, 1), 127.5, fully_connected="high"):
        xy = ring[:, ::-1] * 2 - 1 + np.array(offset) * 2
        contour = np.ascontiguousarray(xy, dtype=np.float32)
        if len(contour) >= 28 and (arc := _ellipse(contour)):
            paths.append(arc)
            continue
        tol = min(0.35, epsilon) if len(contour) < 14 else epsilon
        coords = cv.approxPolyDP(contour, tol, True).reshape(-1, 2)
        if len(coords) >= 3:
            paths.append(_curve(np.round(coords.astype(float), 2).tolist()))
    return "".join(paths)


def _curve(points):
    # Smooth shallow turns on either side of a vertex. Straight runs and
    # intentional corners (including the corners of lettering) remain exact.
    bends = []
    n = len(points)
    for i, (x, y) in enumerate(points):
        ax, ay = points[i - 1]
        bx, by = points[(i + 1) % n]
        dx, dy, ex, ey = ax - x, ay - y, bx - x, by - y
        left, right = hypot(dx, dy), hypot(ex, ey)
        if min(left, right) < 2 or dx * ex + dy * ey > -0.29 * left * right:
            bends.append((x, y, x, y))
            continue
        radius = min(0.5 * min(left, right), 18)
        bends.append(
            (
                round(x + radius * dx / left, 1),
                round(y + radius * dy / left, 1),
                round(x + radius * ex / right, 1),
                round(y + radius * ey / right, 1),
            )
        )
    path = ["M" + _point(*bends[0][:2])]
    for i, (x, y) in enumerate(points):
        ax, ay, bx, by = bends[i]
        if i and bends[i - 1][2:] != (ax, ay):
            path.append("L" + _point(ax, ay))
        if (ax, ay) != (bx, by):
            path.append("Q" + _point(x, y) + " " + _point(bx, by))
    return "".join(path) + "Z"


def outline(mask, budget, epsilon, curves=True, offset=(0, 0), minimum=1, ink=False):
    """Trace the pixel boundaries on a shared half-pixel lattice.

    A single compound path per paint preserves islands and holes via evenodd.
    """
    if ink:
        # Resample coverage before thresholding, so diagonals are interpolated
        # from the source luminance instead of an already hard-edged bitmap.
        grid = cv.resize(mask, None, fx=2, fy=2, interpolation=cv.INTER_LINEAR)
        grid = cv.dilate(grid, np.ones((2, 2), np.uint8), anchor=(1, 1))
        grid = cv.copyMakeBorder(grid, 0, 1, 0, 1, cv.BORDER_REPLICATE)
        grid = np.uint8(grid >= 128)
    else:
        grid = cv.resize(mask, None, fx=2, fy=2, interpolation=cv.INTER_NEAREST)
        grid = cv.copyMakeBorder(grid, 0, 1, 0, 1, cv.BORDER_CONSTANT, value=0)
        grid = cv.dilate(grid, np.ones((2, 2), np.uint8), anchor=(1, 1))
    contours, _ = cv.findContours(
        grid, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE, offset=(offset[0] * 2, offset[1] * 2)
    )
    if len(contours) > 85000:
        raise DenseImage
    data = []
    for contour in contours:
        if minimum > 1 and cv.contourArea(contour) < minimum:
            continue
        if curves and len(contour) >= 28 and len(contours) < 2000 and (arc := _ellipse(contour)):
            data.append(arc)
            budget[0] -= 4
            continue
        tol = min(epsilon, 0.7) if len(contour) < 10 else epsilon
        polygon = cv.approxPolyDP(contour, tol, True).reshape(-1, 2)
        if len(polygon) < 3:
            continue
        budget[0] -= len(polygon)
        if budget[0] < 0:
            raise DenseImage
        points = polygon.tolist()
        if curves and len(points) >= 6 and (ink or len(points) <= 900 or epsilon >= 1.3):
            data.append(_curve(points))
        else:
            data.append("M" + " ".join(f"{x},{y}" for x, y in points) + "Z")
    return "".join(data)


def strokes(labels, colors):
    """Encode only residual details as compact, colour-grouped pen strokes.

    Horizontal runs share a single segment. Use relative moves and a bounded
    path size to keep long textured paths manageable in editors.
    """
    changes = np.diff(labels, axis=1, prepend=-1, append=-1)
    rows, columns = np.nonzero(changes)
    starts = columns[:-1]
    keep = starts < labels.shape[1]
    rows, x = rows[:-1][keep], starts[keep]
    lengths = columns[1:][keep] - x
    shades = labels[rows, x]
    chosen = np.flatnonzero(shades >= 0)
    if not len(chosen):
        return
    order = chosen[np.argsort(shades[chosen], kind="stable")]
    ids = shades[order]
    boundaries = np.r_[0, np.flatnonzero(ids[1:] != ids[:-1]) + 1, len(ids)]
    segments = np.column_stack((x[order] * 2, rows[order] * 2 + 1, lengths[order] * 2))
    for first, end in zip(boundaries[:-1], boundaries[1:]):
        color = "#%02x%02x%02x" % tuple(colors[ids[first]])
        for pos in range(first, end, 3800):
            chunk = segments[pos : min(end, pos + 3800)].copy()
            chunk[1:, 0] -= chunk[:-1, 0] + chunk[:-1, 2]
            chunk[1:, 1] -= chunk[:-1, 1]
            commands = "".join(f"m{a} {b}h{length}" for a, b, length in chunk.tolist())
            yield f'<path stroke="{color}" d="M{commands[1:]}"/>'
