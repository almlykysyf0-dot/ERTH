"""Recover editable SVG gradient stops from contiguous low-contrast areas."""

import cv2 as cv
import numpy as np


def _fit(t, values, start, end):
    """Least-squares piecewise linear ramp, including the unsampled end stops."""
    steps = min(24, max(4, int((end - start) / 12)))
    f = np.clip((t - start) * steps / (end - start), 0, steps)
    i = np.minimum(f.astype(int), steps - 1)
    u = f - i

    def sums(x, y):
        return np.bincount(i, x, steps + 1) + np.bincount(i + 1, y, steps + 1)

    diagonal = sums((1 - u) ** 2, u**2)
    cross = np.bincount(i, u * (1 - u), steps)
    matrix = np.diag(diagonal + 1e-6) + np.diag(cross, 1) + np.diag(cross, -1)
    rhs = np.column_stack([sums((1 - u) * c, u * c) for c in values.T])
    stops = np.clip(np.linalg.solve(matrix, rhs), 0, 255)
    # Extrapolate sparse tips using the nearest observed stop.
    good = np.flatnonzero(diagonal >= 0.5)
    if len(good) < steps * 0.7:
        return None
    stops = np.array([np.interp(np.arange(steps + 1), good, c[good]) for c in stops.T]).T
    if np.ptp(stops, axis=0).max() < 9:
        return None
    estimate = stops[i] * (1 - u[:, None]) + stops[i + 1] * u[:, None]
    errors = np.abs(estimate - values).max(axis=1)
    if errors.mean() > 3.2 or np.percentile(errors, 96) > 8:
        return None
    # Leave a true two-stop ramp as two stops.
    keep = [0, steps]
    while len(keep) <= steps:
        reconstruction = np.column_stack(
            [np.interp(np.arange(steps + 1), keep, c[keep]) for c in stops.T]
        )
        error = np.abs(reconstruction - stops).max(axis=1)
        if error.max() <= 1.25:
            break
        keep.append(int(error.argmax()))
        keep.sort()
    return errors.mean(), [(j / steps, tuple(np.rint(stops[j]).astype(int))) for j in keep]


def _candidate(rgb, x, y, values):
    xy = np.column_stack((x + 0.5, y + 0.5))
    origin = xy.mean(axis=0)
    centered = xy - origin
    # First estimate the global colour axis. Then use local gradients for
    # symmetric ramps whose first moment cancels, and for radial highlights.
    slope = np.linalg.lstsq(centered, values - values.mean(axis=0), rcond=None)[0]
    axis = np.linalg.svd(slope, full_matrices=False)[0][:, 0]
    directions = [axis]
    h, w = rgb.shape[:2]
    x0, x1 = np.maximum(0, x - 2), np.minimum(w - 1, x + 2)
    y0, y1 = np.maximum(0, y - 2), np.minimum(h - 1, y + 2)
    dx = rgb[y, x1].astype(float) - rgb[y, x0]
    dy = rgb[y1, x].astype(float) - rgb[y0, x]
    ch = np.argmax(dx * dx + dy * dy, axis=1)
    rows = np.arange(len(x))
    normals = np.column_stack((dx[rows, ch], dy[rows, ch]))
    lengths = np.linalg.norm(normals, axis=1)
    valid = (lengths >= 1) & (lengths < 25)
    radial = None
    if valid.sum() >= 60:
        normals = normals[valid]
        vals, vecs = np.linalg.eigh(normals.T @ normals)
        if abs(axis @ vecs[:, -1]) < 0.99999:
            directions.append(vecs[:, -1])
        if vals[0] > 0.035 * vals[1]:
            tangent = normals[:, ::-1] * np.array([1, -1])
            dot = (tangent * centered[valid]).sum(axis=1)
            radial = np.linalg.lstsq(tangent, dot, rcond=None)[0]
    candidates = []
    for direction in directions:
        t = centered @ direction
        a, b = t.min(), t.max()
        if b - a < 18:
            continue
        fit = _fit(t, values, a, b)
        if fit:
            x1, y1 = 2 * (origin + direction * a)
            x2, y2 = 2 * (origin + direction * b)
            coords = f'x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}"'
            candidates.append((fit[0], "linearGradient", coords, fit[1]))
    if radial is not None:
        t = np.linalg.norm(centered - radial, axis=1)
        r = t.max()
        if r - t.min() >= 18 and r < 2 * max(h, w):
            fit = _fit(t, values, t.min(), r)
            if fit:
                cx, cy = 2 * (origin + radial)
                coords = f'cx="{cx:.2f}" cy="{cy:.2f}" r="{r * 2:.2f}"'
                stops = [((t.min() + k * (r - t.min())) / r, c) for k, c in fit[1]]
                candidates.append((fit[0] + 0.08, "radialGradient", coords, stops))
    return min(candidates, key=lambda c: c[0]) if candidates else None


def find_gradients(rgb, alpha):
    """Return definitions and their connected masks. Edges are traced separately."""
    edge = cv.morphologyEx(rgb, cv.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).max(axis=2)
    flat = np.uint8((alpha > 250) & (edge < 13))
    _, labels, stats, _ = cv.connectedComponentsWithStats(flat)
    for idx in np.argsort(-stats[1:, 4])[:32] + 1:
        left, top, width, height, size = stats[idx]
        if size < max(440, alpha.size * 0.00065):
            break
        if min(width, height) < 6:
            continue
        mask = np.uint8(labels[top : top + height, left : left + width] == idx)
        y, x = np.nonzero(mask)
        stride = max(1, size // 9000)
        x, y = x[::stride] + left, y[::stride] + top
        values = rgb[y, x].astype(float)
        if np.ptp(values, axis=0).max() < 9:
            continue
        candidate = _candidate(rgb, x, y, values)
        if not candidate:
            continue
        _, kind, coords, stops = candidate
        name = f"ramp-{idx}"
        lines = [f'<{kind} id="{name}" gradientUnits="userSpaceOnUse" {coords}>']
        for offset, c in stops:
            color = "#%02x%02x%02x" % c
            lines.append(f'<stop offset="{offset:.5f}" stop-color="{color}"/>')
        lines.append(f"</{kind}>")
        yield name, "".join(lines), mask, int(left), int(top)
