"""Local salient-object inference, no remote model loading."""

import hashlib
import threading
from collections import OrderedDict
from pathlib import Path

import cv2 as cv
import numpy as np

_WEIGHTS = Path(__file__).with_name("weights") / "u2netp.onnx"
_SHA = "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8"
_LOCK = threading.Lock()
_FULL = _WEIGHTS.with_name("u2net.onnx")
_FULL_SHA = "8d10d2f3bb75ae3b6d527c77944fc5e7dcd94b29809d47a739a7a728a912b491"
_models = {}
_masks = OrderedDict()
_expiry = None


def _release():
    with _LOCK:
        if threading.current_thread() is _expiry:
            _models.clear()


def matte(bgr, full=False, *, cache=True):
    """Cache only low resolution probability maps. Slider edits reuse the inference."""
    global _expiry
    rgb = cv.cvtColor(cv.resize(bgr, (320, 320), interpolation=cv.INTER_AREA), cv.COLOR_BGR2RGB)
    key = (full, hashlib.sha256(rgb).digest()) if cache else None
    weights, checksum = (_FULL, _FULL_SHA) if full else (_WEIGHTS, _SHA)
    try:
        with _LOCK:
            if cache and key in _masks:
                _masks.move_to_end(key)
                saliency = _masks[key]
            else:
                if full not in _models:
                    with weights.open("rb") as f:
                        if hashlib.file_digest(f, "sha256").hexdigest() != checksum:
                            return None
                    _models[full] = cv.dnn.readNetFromONNX(str(weights))
                net = _models[full]
                data = (
                    rgb.astype("float32") / max(1, float(rgb.max())) - np.float32([0.485, 0.456, 0.406])
                ) / np.float32([0.229, 0.224, 0.225])
                net.setInput(np.ascontiguousarray(data.transpose(2, 0, 1)[None]))
                saliency = net.forward(net.getUnconnectedOutLayersNames()[0])[0, 0].copy()
                # Reuse weights across a four-photo session, then free inference
                # buffers. Cached 320px probability maps still support slider edits.
                if _expiry is not None:
                    _expiry.cancel()
                _expiry = threading.Timer(35.0, _release)
                _expiry.daemon = True
                _expiry.start()
                if not np.isfinite(saliency).all() or np.ptp(saliency) < 0.24:
                    return None
                saliency = (saliency - saliency.min()) / np.ptp(saliency)
                if cache:
                    _masks[key] = saliency
                    if len(_masks) > 12:
                        _masks.popitem(last=False)
    except (OSError, cv.error):
        return None
    mask = cv.resize(saliency, (bgr.shape[1], bgr.shape[0]), interpolation=cv.INTER_LINEAR)
    if not 0.001 < np.mean(mask > 0.5) < 0.97:
        return None
    return np.uint8(np.clip((mask - 0.12) / 0.76, 0, 1) * 255)


def consensus(bgr, *, cache=True):
    compact = matte(bgr, cache=cache)
    full = matte(bgr, full=True, cache=cache)
    if compact is None:
        return full
    if full is None:
        return compact
    return cv.addWeighted(compact, 0.54, full, 0.46, 0)


def colour_prior(bgr, estimate):
    """Learn two small colour distributions from confident neural predictions.

    Conflicting cues are ignored when both regions share colours. The correction
    fades into the original prior away from the uncertain boundary band.
    """
    inside, outside = estimate > 241, estimate < 13
    if min(inside.sum(), outside.sum()) < 128:
        return estimate
    n = 32
    b, g, r = cv.split(bgr)
    codes = ((b.astype(np.int32) >> 3) * n + (g >> 3)) * n + (r >> 3)

    def distribution(mask):
        ids = codes[mask]
        mass = np.bincount(ids, minlength=n**3).reshape(n, n, n).astype(np.float32) / len(ids)
        # A short separable Gaussian avoids block boundaries in quantised RGB.
        mass = cv.GaussianBlur(mass, (7, 7), 0.85, borderType=cv.BORDER_REFLECT)
        mass = cv.GaussianBlur(mass.reshape(n * n, n), (7, 1), 0.85, borderType=cv.BORDER_REFLECT)
        return mass.ravel()

    fg, bg = distribution(inside), distribution(outside)
    shared = np.minimum(fg, bg).sum()
    if shared >= 0.53:
        return estimate
    prob = (fg / (fg + bg + 1e-7))[codes]
    confidence = np.clip((fg + bg)[codes] * 1e5, 0, 1) * np.abs(0.5 - prob) * 2
    hard = np.uint8(estimate > 127)
    distance = cv.distanceTransform(hard, cv.DIST_L2, 3) + cv.distanceTransform(1 - hard, cv.DIST_L2, 3)
    band = np.clip(1.1 - distance / (0.13 * max(estimate.shape)), 0, 1)
    influence = 0.85 * confidence * band * min(1.0, (0.53 - shared) / 0.30)
    prior = estimate.astype(np.float32) / 255
    mixed = prior + (prob - prior) * influence
    return np.uint8(np.rint(np.clip((mixed - 0.075) / 0.85, 0, 1) * 255))


def _difference(bgr, tone):
    """Channel-wise deviation also separates colours with identical luminance."""
    diff = cv.absdiff(bgr, (*map(int, tone), 0))
    blue, green, red = cv.split(diff)
    return cv.max(blue, cv.max(green, red))


def studio_mask(bgr, estimate, tolerance):
    """Check if an observed background colour can explain the object's silhouette.

    A lower colour threshold than the generic flood-fill recovers fine opaque edges.
    Only recover components attached to the object or supported by the prior.
    """
    rim = np.concatenate((bgr[0], bgr[-1], bgr[:, 0], bgr[:, -1]))
    tone = np.rint(np.median(rim, axis=0)).astype(np.uint8)
    noise = float(np.percentile(np.max(np.abs(rim.astype(np.int16) - tone), axis=1), 95))
    if noise > 8:
        return None
    dist = _difference(bgr, tone)
    floor = max(2, round(noise * 1.65), round(tolerance * 0.12))
    plate = dist > floor
    prior = estimate > 127
    common = np.count_nonzero(plate & prior)
    if common / max(1, np.count_nonzero(plate | prior)) < 0.70:
        return None
    if np.all(prior) or np.mean(dist[~prior] <= floor) < 0.90:
        return None

    count, labels, stats, _ = cv.connectedComponentsWithStats(np.uint8(plate), connectivity=8)
    areas = stats[:, cv.CC_STAT_AREA]
    agreement = np.bincount(labels[prior], minlength=count)
    keep = (agreement > areas * 0.15) & (areas >= 3)
    keep[0] = False
    shape = keep[labels]
    if shape.sum() < 0.67 * prior.sum():
        return None
    # Keep small, fully surrounded specular highlights, but leave real
    # openings (e.g. a handle) clear even if the network filled them.
    count, holes, stats, _ = cv.connectedComponentsWithStats(np.uint8(~shape), connectivity=8)
    areas = stats[:, cv.CC_STAT_AREA]
    votes = np.bincount(holes[estimate > 237], minlength=count)
    protected = (votes >= areas * 0.94) & (areas <= max(16, shape.sum() * 0.0025))
    protected[0] = False
    highlights = protected[holes]
    filled = shape | highlights
    # Do not erode fine markings or bright reflections inside a reliable core.
    core = cv.erode(np.uint8(filled), np.ones((5, 5), np.uint8))
    return filled.astype(np.uint8) * 255, highlights | (core != 0), tone, floor


def studio_alpha(bgr, result):
    """Resolve sub-pixel coverage in the original image, even after reduced inference."""
    shape, protected, tone, floor = result
    height, width = bgr.shape[:2]
    near = cv.dilate(shape, np.ones((3, 3), np.uint8))
    near = cv.resize(near, (width, height), interpolation=cv.INTER_NEAREST_EXACT)
    protect = cv.resize(np.uint8(protected), (width, height), interpolation=cv.INTER_NEAREST_EXACT)
    out = np.zeros((height, width), np.uint8)
    step = max(64, 450_000 // width)
    core = np.ones((3, 3), np.uint8)
    # Only a narrow neighbourhood of a verified silhouette is allowed to change.
    for row in range(0, height, step):
        start = max(0, row - 2)
        end = min(height, row + step + 2)
        current = slice(row - start, row - start + min(step, height - row))
        dist = _difference(bgr[start:end], tone)
        inside = (near[start:end] != 0) & (dist > floor)
        if not inside.any():
            continue
        # Restore only boundary samples. Variation in the opaque core belongs
        # to the product, so texture there must not modulate opacity.
        boundary = cv.morphologyEx(inside.astype(np.uint8), cv.MORPH_GRADIENT, core) != 0
        peak = cv.dilate(dist, core)
        coverage = inside.astype(np.uint8) * 255
        edge = boundary & (near[start:end] != 0) & (dist > max(1, floor // 2))
        gain = dist[edge].astype(np.float32) / np.maximum(peak[edge], 1)
        coverage[edge] = np.uint8(np.clip(np.rint(gain * 255), 0, 255))
        coverage[protect[start:end] != 0] = 255
        out[row : row + step] = coverage[current]
    return out


def boundary(bgr, estimate):
    """Resolve mixed pixels within the uncertain trimap using local colour lines."""
    radius = max(2, round(max(estimate.shape) / 185))
    kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, (radius * 2 + 1,) * 2)
    foreground = cv.erode(np.uint8(estimate > 198), kernel)
    background = cv.erode(np.uint8(estimate < 47), kernel)
    unknown = (foreground == 0) & (background == 0)
    if not unknown.any() or not foreground.any() or not background.any():
        return estimate
    dim = (radius * 6 + 1,) * 2

    def color(mask):
        count = cv.boxFilter(mask, cv.CV_32F, dim, normalize=False)[unknown]
        total = cv.boxFilter(cv.bitwise_and(bgr, bgr, mask=mask), cv.CV_32F, dim, normalize=False)[
            unknown
        ]
        return total / np.maximum(1, count[:, None]), count

    fg, fg_count = color(foreground)
    bg, bg_count = color(background)
    ray = fg - bg
    strength = np.sum(ray * ray, axis=1)
    diff = bgr[unknown].astype(np.float32) - bg
    alpha = np.clip(np.sum(diff * ray, axis=1) / (strength + 1e-5), 0, 1)
    miss = np.sum((diff - alpha[:, None] * ray) ** 2, axis=1)
    # Low contrast, textured regions and missing reference colours should lean
    # on the neural mask rather than inventing confident colours.
    weight = (strength / (strength + 540)) * (900 / (900 + miss))
    weight[(fg_count < 6) | (bg_count < 6)] = 0
    prior = estimate[unknown].astype(np.float32) / 255
    mix = prior + (alpha - prior) * weight
    out = estimate.copy()
    out[unknown] = np.rint(np.clip((mix - 0.045) / 0.91, 0, 1) * 255).astype(np.uint8)
    return out


def decontaminate(bgr, alpha, amount):
    """Unmix edge colours from the nearest exterior without touching the opaque core."""
    if not amount:
        return bgr
    height, width = alpha.shape
    output = bgr.copy()
    radius = min(30, max(5, round(max(height, width) / 115)))
    step = max(64, 450_000 // width)
    dim = (2 * radius + 1,) * 2
    for row in range(0, height, step):
        start = max(0, row - radius)
        end = min(height, row + step + radius)
        roi = slice(row - start, row - start + min(step, height - row))
        matte = alpha[start:end]
        rgb = bgr[start:end]
        inside = (matte[roi] > 5) & (matte[roi] < 249)
        if not inside.any():
            continue

        def neighbourhood(selection):
            mask = np.uint8(selection)
            count = cv.boxFilter(mask, cv.CV_32F, dim, normalize=False)[roi][inside]
            sums = cv.boxFilter(cv.bitwise_and(rgb, rgb, mask=mask), cv.CV_32F, dim, normalize=False)[
                roi
            ][inside]
            return sums / np.maximum(1, count[:, None]), count

        bg, count = neighbourhood(matte <= 5)
        fg, known = neighbourhood(matte >= 249)
        orig = rgb[roi][inside].astype(np.float32)
        a = matte[roi][inside].astype(np.float32)[:, None] / 255
        # Avoid amplifying compression noise in almost transparent pixels.
        # If the local foreground and background actually explain an edge
        # sample, give their colour model more weight than division by alpha.
        residual = np.mean((orig - fg * a - bg * (1 - a)) ** 2, axis=1, keepdims=True)
        confidence = (known[:, None] >= 4) * (320 / (320 + residual))
        bounded = np.clip((orig - bg) * (1 - a) / np.maximum(a, 0.24), -86, 86)
        unmix = (orig - bg) * (1 - a) / np.maximum(a, 0.07)
        prediction = unmix * np.minimum(a * 2.5, 1) + (fg - orig) * np.maximum(1 - a * 2.5, 0)
        change = bounded + (prediction - bounded) * confidence
        change[count < 5] = 0
        output[row : row + step][inside] = np.uint8(
            np.clip(np.rint(orig + change * (amount / 100)), 0, 255)
        )
    return output


def guided_alpha(bgr, mask, colour=False):
    """Filter in strips with overlapping halos to bound working memory."""
    h, w = mask.shape
    out = np.empty_like(mask)
    step = max(48, (300_000 if colour else 700_000) // w)

    def smooth(x):
        return cv.blur(x, (9, 9))

    for y in range(0, h, step):
        start = max(0, y - 10)
        end = min(h, y + step + 10)
        m = mask[start:end].astype("float32")
        f = smooth(m)
        if colour:
            # Fit a local matte to the most predictive colour channels,
            # preserving boundaries between colours of equal luminance.
            total = m * 0.01
            weight = np.full_like(m, 0.01)
            for channel in cv.split(bgr[start:end]):
                guide = channel.astype(np.float32) / 255
                g = smooth(guide)
                cov = smooth(guide * m) - g * f
                slope = cov / (smooth(guide**2) - g * g + 0.0006)
                score = smooth(slope * cov)
                total += score * (smooth(slope) * guide + smooth(f - slope * g))
                weight += score
            # Remove a faint fringe caused by the low-resolution probability
            # map only where the image provides a strong boundary cue.
            value = total / weight
            edge = np.minimum(1, (weight - 0.01) / 120)
            clean = np.clip(value + (value - 127.5) * edge * 0.15, 0, 255)
        else:
            guide = cv.cvtColor(bgr[start:end], cv.COLOR_BGR2GRAY).astype("float32") / 255
            g = smooth(guide)
            slope = (smooth(guide * m) - g * f) / (smooth(guide**2) - g * g + 0.0015)
            clean = np.clip(smooth(slope) * guide + smooth(f - slope * g), 0, 255)
        out[y : y + step] = np.rint(clean[y - start : y - start + min(step, h - y)]).astype("uint8")
    return out
