"""Registration and shape checks in normalized image space. No object categories or saved examples."""

import cv2 as cv
import numpy as np
from scipy.ndimage import gaussian_filter1d


def signature(view, rows):
    """Row-mean colours weighted by foreground area, and a separate shape signature."""
    rgb, mask = view
    coverage = mask.sum(axis=1)
    mean = np.einsum("ij,ijk->ik", mask, rgb, dtype=np.float64) / np.maximum(coverage[:, None], 1)
    colours = cv.resize(mean, (3, rows), interpolation=cv.INTER_AREA)
    colours = gaussian_filter1d(colours, 1.5, axis=0)
    outline = gaussian_filter1d(np.column_stack(profile(mask, rows)), 1.5, axis=0)
    return colours, outline


def row_map(reference, moving, opposite):
    """Match common transitions while pinning both ends and bounding local stretch.

    Adjacent views often have completely different silhouettes. Only use their
    colour bands. Opposite views share a silhouette even without matching colours.
    """
    a, p = reference
    b, q = moving
    rows = len(a)
    grid = np.arange(rows)
    offsets = np.arange(-rows // 12, rows // 12 + 1)
    index = grid[:, None] + offsets
    clipped = np.clip(index, 0, rows - 1)
    diff = np.linalg.norm(a[:, None] - b[clipped], axis=2)
    cost = np.minimum(diff / 54, 1) ** 2
    if opposite:
        diff = np.linalg.norm(p[:, None] - q[clipped], axis=2)
        cost = 0.22 * cost + np.minimum(diff / 0.16, 1) ** 2
    elif min(np.std(a, axis=0).max(), np.std(b, axis=0).max()) < 13:
        return grid
    center = len(offsets) // 2
    error = cost[:, center].sum()
    if error < 0.35:
        return grid
    # Shortest path through the band with a displacement prior. Changes of
    # speed are expensive, so unrelated marks cannot drag the rest of a row.
    penalty = (offsets / center) ** 2 * 0.10
    cost[index != clipped] = np.inf
    parents = np.empty_like(index)
    energy = np.where(offsets == 0, 0.0, np.inf)
    for j in range(1, rows):
        prev = np.pad(energy + 0.13, 1, constant_values=np.inf)
        steps = np.stack((prev[:-2], energy, prev[2:]))
        parents[j] = steps.argmin(0) - 1
        energy = steps.min(0) + penalty + cost[j]
    if energy[center] >= 0.85 * error:
        return grid
    path = np.zeros(rows)
    k = center
    for j in range(rows - 1, 0, -1):
        k += parents[j, k]
        path[j - 1] = offsets[k]
    # A strictly increasing map keeps thin details from folding or disappearing.
    smooth = gaussian_filter1d(np.r_[-path[1:][::-1], path, -path[:-1][::-1]], 6)[
        rows - 1 : 2 * rows - 1
    ]
    slope = np.clip(1 + np.diff(smooth), 0.69, 1.41)
    result = np.r_[0, np.cumsum(slope)]
    result *= (rows - 1) / result[-1]
    changed = cost[grid, center + np.clip(np.rint(result - grid).astype(int), -center, center)].sum()
    if changed > error * 0.89 or np.max(abs(result - grid)) < 1.4:
        return grid
    return result


def register(views):
    """Co-register all cameras to the front. Never resample the primary photo."""
    rows = 144
    grid = np.arange(rows)
    front = signature(views[0], rows)
    right = None
    result = [views[0]]
    for i, view in enumerate(views[1:], 1):
        signals = signature(view, rows)
        # For the second side chain through the first side if their outlines
        # match. Compose the mappings before reading a single source pixel.
        mapping = row_map(front, signals, i == 2)
        if i == 1:
            right = (signals, mapping)
        if i == 3:
            pair = row_map(right[0], signals, True)
            if np.mean(abs(right[0][1] - signals[1])) < 0.08:
                mapping = np.interp(right[1], grid, pair)
        if np.max(abs(mapping - grid)) < 1.4:
            result.append(view)
            continue
        rgb, mask = view
        h = mask.shape[0]
        source = np.interp(np.linspace(0, rows - 1, h), grid, mapping) * ((h - 1) / (rows - 1))
        lo = np.floor(source).astype(int).clip(0, h - 1)
        hi = np.minimum(lo + 1, h - 1)
        ratio = (source - lo).astype(np.float32)[:, None]
        # Premultiply to keep hidden white/black texels out of the edge.
        lower = (1 - ratio) * mask[lo]
        upper = ratio * mask[hi]
        alpha = lower + upper
        pixels = lower[..., None] * rgb[lo] + upper[..., None] * rgb[hi]
        colour = np.rint(pixels / np.maximum(1e-6, alpha[..., None])).clip(0, 255).astype(np.uint8)
        result.append((colour, np.uint8(alpha >= 0.5)))
    return result


def profile(mask, rows, width=384):
    m = cv.resize(mask.astype(np.float32), (width, rows), interpolation=cv.INTER_AREA) > 0.40
    lo = m.argmax(axis=1) / (width - 1)
    hi = 1 - m[:, ::-1].argmax(axis=1) / (width - 1)
    return lo, hi, m.mean(axis=1)


def refine(values, height, masks):
    """Refit the two contour lines independently after coarse registration.

    Corrections decay where opposing views disagree or where a row has separated
    supports. Outward corrections are concentrated at the silhouette.
    """
    rows = 128
    t = height * (rows - 1)
    band = np.rint(t).astype(int)
    a, b = np.ones(rows), np.zeros(rows)
    np.minimum.at(a, band, values)
    np.maximum.at(b, band, values)
    observations = np.array([profile(m, rows) for m in masks])
    lo, hi, cover = observations.mean(axis=0)
    span = hi - lo
    valid = (cover > 0.025) & (span > 0.06) & (b - a > 0.06)
    if valid.sum() < rows // 3:
        return values
    # A missing row in one image is not evidence for a full-width object.
    valid &= np.all(observations[:, 2] > 0, axis=0)
    reliability = np.clip(cover / np.maximum(span, 0.01) * 1.3, 0.18, 1) * valid
    spread = np.ptp(observations[:, :2], axis=0)
    s = np.arange(rows)

    def smooth(z, weight, sigma=2.0):
        return gaussian_filter1d(z * weight, sigma) / np.maximum(0.12, gaussian_filter1d(weight, sigma))

    scale = np.clip(span / np.maximum(b - a, 0.06), 0.66, 1.46)
    drift = np.clip((lo + hi - a - b) * 0.5, -0.16, 0.16)
    strength = reliability / (1 + (spread.max(0) / 0.08) ** 2)
    # The broad correction handles e.g. a flared rim; a narrower pass keeps
    # small changes visible when both cameras agree and support is dense.
    gain = smooth(scale - 1, strength)
    shift = smooth(drift, strength)
    middle = smooth((a + b) * 0.5, valid.astype(float))
    weight = np.clip(gaussian_filter1d(strength, 1.65), 0, 1)
    for signal, residual in ((gain, scale - 1), (shift, drift)):
        signal += 0.65 * smooth(np.clip(residual - signal, -0.025, 0.025), strength, 1.0)
        signal *= weight * 0.94
    # A protrusion can change a profile dramatically. Extending an entire
    # section to match it would bend the recessed surface behind it. Keep
    # compression gradual and concentrate expansion on the respective rim.
    left = smooth(a, valid.astype(float), 1.25)
    right = smooth(b, valid.astype(float), 1.25)
    fitted = values.copy()
    position = np.clip(
        (values - np.interp(t, s, left)) / np.maximum(0.06, np.interp(t, s, right - left)), 0, 1
    )
    for edge, fraction, direction in ((left, 1 - position, -1), (right, position, 1)):
        delta = shift + gain * (edge - middle)
        # A rapidly changing contour need not be echoed by the inner surface.
        # Vary its influence smoothly in space, with a broader transition
        # for inward motion to preserve the order of adjacent points.
        base = gaussian_filter1d(delta, 7.5)
        base = 0.04 * np.tanh(base / 0.04)
        extra = np.interp(t, s, delta - base)
        gap = np.maximum(0, direction * (np.interp(t, s, edge) - values))
        radius = 0.047 + np.maximum(0, -direction * extra) * 1.55
        fitted += fraction * (np.interp(t, s, base) + extra * np.exp(-((gap / radius) ** 2)))
    fitted = (fitted - fitted.min()) / max(np.ptp(fitted), 1e-8)

    def error(x):
        first, last = np.ones(rows), np.zeros(rows)
        np.minimum.at(first, band, x)
        np.maximum.at(last, band, x)
        return np.sum((np.abs(lo - first) + np.abs(hi - last)) * reliability)

    return fitted if error(fitted) < error(values) else values
