"""Fit a panelled upholstered seat from four segmented, ordered photographs.

Recognition is intentionally conservative. It requires two consistent side
profiles, four feet, two full-height arms and measurable cushion seams.
Coordinates use fractions of the isolated subject, not original canvas pixels.
"""

from dataclasses import dataclass

import cv2 as cv
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks

from . import depth, surface3d


@dataclass
class Measurements:
    height: float
    width: float
    length: float
    feet: np.ndarray
    support: np.ndarray
    inside: float
    crease: float
    edge: float
    welt: float
    rear: np.ndarray
    rise: np.ndarray
    slope: float


def legs(mask):
    near = np.flatnonzero(mask.mean(1) > 0.51)
    if not len(near) or not 0.68 < near[-1] / len(mask) < 0.95:
        return
    start = int(near[-1] + 1)
    row = (
        mask[start + int(0.24 * (len(mask) - start)) : start + int(0.67 * (len(mask) - start))].mean(0)
        > 0.74
    )
    limits = np.flatnonzero(np.diff(np.r_[False, row, False])).reshape(-1, 2) / mask.shape[1]
    sizes = np.diff(limits, axis=1)[:, 0]
    if len(sizes) != 2 or sizes.min() < 0.022 or sizes.max() > 0.125 or sizes.max() > 1.8 * sizes.min():
        return
    return start / len(mask), np.column_stack((limits.mean(1), sizes))


def measure(views):
    if len(views) != 4 or min(min(m.shape) for _, m in views) < 96:
        return
    masks = [
        cv.resize(m.astype(np.float32), (320, 320), interpolation=cv.INTER_AREA) > 0.5 for _, m in views
    ]
    front, right, back, left = masks
    # Matching lateral views must show the recess above the seat, with the
    # high part toward the back. Lamps, tables and simple boxes fail here.
    if (right ^ left).mean() > 0.085 or (front ^ back).mean() > 0.155:
        return
    if min(front[:128].mean(), back[:128].mean()) < 0.77 or not 0.14 < right[:96].mean() < 0.53:
        return
    if right[30:75, 190:].mean() > 0.08 or right[192:238].mean() < 0.59:
        return
    feet = [legs(m) for m in masks]
    if any(f is None for f in feet):
        return
    base = np.mean([f[0] for f in feet])
    fx = np.mean([feet[i][1] for i in (0, 2)], axis=0)
    fz = np.mean([feet[i][1] for i in (1, 3)], axis=0)
    if fx[0, 0] > 0.15 or fx[1, 0] < 0.85 or fz[1, 0] - fz[0, 0] < 0.37:
        return
    aspect = [m.shape[1] / m.shape[0] for _, m in views]
    width = np.sqrt(aspect[0] * aspect[2])
    length = np.sqrt(aspect[1] * aspect[3])
    if not 0.68 < width < 2.5 or not 0.56 < length < 1.55:
        return
    img = cv.resize(views[0][0], (512, 512), interpolation=cv.INTER_AREA).astype(float).mean(2)
    mid = gaussian_filter1d(img[:, 160:352].mean(1), 1.55)
    rate = np.gradient(mid)
    # Search for the rear joint, seat lip, and shadow under the cushion.
    patterns = []
    candidates = find_peaks(abs(rate), distance=14, prominence=0.43)[0]
    for c in candidates:
        if rate[c] < 1.0 or not 0.32 < c / 512 < 0.62:
            continue
        for e in candidates:
            if not 0.043 < (e - c) / 512 < 0.21 or rate[e] > -0.48:
                continue
            for u in candidates:
                if (
                    not 0.065 < (u - e) / 512 < 0.225
                    or not 0.042 < base - u / 512 < 0.19
                    or rate[u] > -0.60
                ):
                    continue
                patterns.append((rate[c] - rate[e] - rate[u], c, e, u))
    if not patterns:
        return
    crease, edge, welt = np.array(max(patterns)[1:]) / 512
    band = gaussian_filter1d(img[round((edge + 0.018) * 512) : round((welt - 0.018) * 512)].mean(0), 1.6)
    lo = np.argmin(band[19:115]) + 19
    hi = np.argmin(band[::-1][19:115]) + 19
    if (
        abs(lo - hi) > 13
        or min(np.median(band[110:400]) - band[lo], np.median(band[110:400]) - band[-hi - 1]) < 8
    ):
        return
    inside = (lo + hi + 1) / 1024
    # A roll ends at a pair of consistent vertical seams. Avoid rebuilding
    # open-back dining chairs or objects with unrelated stripes.
    if not 0.041 < inside < 0.19:
        return
    # Correct the two visible arm heights for a slightly elevated camera.
    side = right | left
    top = gaussian_filter1d(side.argmax(0) / 320.0, 4)
    profile = gaussian_filter1d(side.argmax(1) / 320.0, 5)
    near = int(base * 320) - 10
    rear = np.maximum.accumulate(profile[50:near])
    if not len(rear) or rear[-1] > 0.38:
        return
    side_base = fz[0, 0] - fz[0, 1] * 0.91
    incline = np.clip(side_base, 0.025, 0.33)
    z = np.linspace(0, 1, 161)
    rear = np.interp(z, [0, 0.14, 0.52, 0.72, 1], [0, 0.10, 0.82, 0.99, 1]) * incline
    # Estimate head-to-seat rake from the actual rear contour.
    raw = np.interp(z, np.arange(320) / 320, profile)
    measured = np.maximum.accumulate(np.where((z > 0.14) & (z < base - 0.05), raw, 0))
    rear = gaussian_filter1d(0.50 * rear + 0.50 * measured, 3)
    j = np.arange(320) / 319
    start = top.argmin()
    slope = float(np.clip((edge - crease) / (1 - np.interp(crease, z, rear) - 0.14), 0.015, 0.26))
    keep = (j >= max(0.19, j[start])) & (j < 0.885)
    t = top[keep]
    if len(t) < 30 or t[-1] - t[0] < 0.12:
        return
    # Convert the high arm outline to a front-to-back parameter independent
    # of the rear panel's inclination. Keep the surface monotonic.
    topfixed = np.maximum.accumulate(t)
    offset = np.interp(topfixed, z, rear)
    u = (j[keep] - offset) / (1 - offset)
    arm_high = np.clip(edge - slope * length * 0.5 - 0.046, crease - 0.08, edge - 0.035)
    profile = np.interp(z, np.r_[0, np.maximum.accumulate(u), 1], np.r_[0, topfixed, t[-1] + 0.013])
    curve = gaussian_filter1d(profile / max(0.01, profile[-1]) * arm_high, 2.8)
    # Blend out tilt noise in the nearly flat section and use a radius
    # at the break between the arm and the back, rather than a sharp crease.
    curve = gaussian_filter1d(curve, 3.8, mode="nearest")
    curve[:20] *= np.linspace(0, 1, 20)
    curve[0] = 0
    return Measurements(base, width, length, fx, fz, inside, crease, edge, welt, rear, curve, slope)


def shell(sizes, radius, resolution):
    """A welded, rounded cuboid with shared vertices along all twelve edges."""
    import trimesh

    sizes = np.asarray(sizes, dtype=float)
    r = min(radius, 0.44 * min(sizes))
    axes = []
    for length in sizes:
        n = max(3, round((length - 2 * r) * resolution))
        corner = np.linspace(0, r, 5)
        axes.append(np.r_[corner[:-1], np.linspace(r, length - r, n + 1), length - corner[-2::-1]])
    dims = tuple(map(len, axes))
    faces = []
    for k in range(3):
        a, b = (k + 1) % 3, (k + 2) % 3
        grid = np.indices((dims[a], dims[b]))
        for end in (0, dims[k] - 1):
            idx = np.empty((3, *grid.shape[1:]), int)
            idx[k] = end
            idx[a], idx[b] = grid
            flat = np.ravel_multi_index(tuple(idx), dims)
            tri = np.stack(
                (
                    flat[:-1, :-1],
                    flat[1:, :-1],
                    flat[1:, 1:],
                    flat[:-1, :-1],
                    flat[1:, 1:],
                    flat[:-1, 1:],
                ),
                axis=2,
            ).reshape(-1, 3)
            faces.append(tri if end else tri[:, ::-1])
    unique, indices = np.unique(np.vstack(faces).ravel(), return_inverse=True)
    points = np.column_stack([axes[k][i] for k, i in enumerate(np.unravel_index(unique, dims))])
    core = np.clip(points, r, sizes - r)
    delta = points - core
    rounded = core + delta * r / np.linalg.norm(delta, axis=1)[:, None]
    return trimesh.Trimesh(rounded / sizes, indices.reshape(-1, 3), process=False)


def panel_texture(rgb, mask, p):
    """Sample the side fabric without projecting the far arm, seat or background.

    Keep the outside panel itself. In the occluded regions reflect a nearby
    patch of that same panel, including its weave and brightness variation.
    """
    h, w = mask.shape
    rows = np.linspace(0, 1, h)
    cols = np.linspace(0, 1, w)
    x, y = np.meshgrid(cols, rows)
    # Trace an interior strip of upholstery. Smooth solids can be reflected
    # without inventing details. Preserve visible side panels on patterned fabric.
    patch = rgb[round(0.602 * h) : round((p.height - 0.045) * h), round(0.30 * w) : round(0.89 * w)]
    if min(patch.shape[:2]) < 8:
        return surface3d.extend(rgb, mask)
    cloth = cv.remap(
        patch,
        np.float32((x - 0.30) * w),
        np.float32((y - 0.602) * h),
        cv.INTER_LINEAR,
        borderMode=cv.BORDER_REFLECT_101,
    )
    outline = gaussian_filter1d(mask.argmax(0) / h, max(1, w * 0.018))
    # Composite real texels only where both dimensions are supported by
    # this face. The top contour in a side photo includes the opposite arm.
    inside = gaussian_filter1d(mask.argmax(1) / w, max(1, h * 0.02))
    top = np.interp(x, cols, outline)
    margin = np.minimum.reduce(
        [y - top - 0.255, x - inside[:, None] - 0.025, 0.943 - x, p.height - 0.025 - y]
    )
    a = np.clip(margin / 0.04, 0, 1)[..., None] * (mask > 0)[..., None]
    return np.uint8(rgb * a + cloth * (1 - a) + 0.5)


def build(views, p, quality):
    import trimesh

    count = {"fast": 24, "balanced": 41, "fine": 64}[quality]
    span = p.width
    deep = p.length
    base = p.height
    lip = float(np.clip(p.edge - p.slope * deep * 0.46, p.crease + 0.012, p.edge - 0.012))
    rail = lip + (p.welt - p.edge) * 0.99
    rail = min(rail, base - 0.045)
    thick = p.inside * span
    inner = span * 0.5 - thick
    # All parts meet at seat seams. Each panel samples the corresponding
    # fabric, avoiding projection of the opposite arm through the sitting area.
    pieces = []
    coords = []
    rows = np.linspace(0, 1, len(p.rear))

    def rear(v):
        return np.interp(v, rows, p.rear)

    def place(m, x, v, z, u, t, cam=1, light=1.0):
        m.vertices = np.column_stack((x, 0.5 - v, (z - 0.5) * deep))
        if m.volume < 0:
            m.invert()
        pieces.append(m)
        coords.append(np.column_stack(np.broadcast_arrays(u, t, cam, light)))

    def block(w, h, d, r):
        m = shell((w, h, d), r, count)
        return m, *m.vertices.T.copy()

    # Seat cushion, with a shallow crown and an independent upholstered apron.
    start = rear(lip) + 0.075
    for cushion in (True, False):
        bottom = rail if cushion else base
        high = lip if cushion else rail - 0.004
        z0 = start if cushion else rear(base)
        front = 0.998 if cushion else 0.966
        m, a, b, c = block(2 * inner, bottom - high, (front - z0) * deep, 0.027 if cushion else 0.015)
        bulge = np.sin(a * np.pi) * np.sin(c * np.pi)
        x = (2 * a - 1) * (inner + 0.002)
        y = high + b * (bottom - high)
        if cushion:
            y -= 0.016 * bulge * (1 - b)
            y += 0.006 * (1 - c) * (1 - b)
        z = z0 + (front - z0) * c + 0.006 * np.sin(a * np.pi) * c
        uu = p.inside + 0.012 + (1 - 2 * p.inside - 0.024) * a
        if cushion:
            vv = p.crease + 0.007 + (p.edge - p.crease - 0.007) * c + (p.welt - p.edge - 0.008) * b
            # Underside and rear are unobserved. Use the front cloth there.
            vv = np.where(c < 0.035, p.crease + 0.012 + (p.edge - p.crease) * c + 0.06 * b, vv)
        else:
            vv = p.welt + 0.012 + (base - p.welt - 0.025) * b
        ao = 1 - 0.27 * np.exp(-np.minimum(a, 1 - a) * 65) - 0.23 * np.exp(-c * 12)
        if not cushion:
            ao *= 0.97 - 0.25 * np.exp(-b * 9)
        place(m, x, y, z, uu, vv, 1, ao)

    # Rear cushion follows the measured rake. Map the front and back separately.
    thickness = np.clip(np.interp(0.028, p.rise, rows) - 0.025, 0.125, 0.205)
    m, a, b, c = block(2 * inner, base, deep * thickness, 0.027)
    x = (a - 0.5) * (2 * inner + 0.004)
    y = 0.003 + b * (base - 0.006) + 0.014 * (2 * a - 1) ** 4 * (1 - b)
    z = rear(y) + thickness * c + 0.024 * np.sin(np.pi * a) * np.sin(np.pi * np.minimum(1, y / lip)) * c
    infront = c > 0.43
    u0 = p.inside + 0.044
    u = np.where(infront, u0 + (1 - 2 * u0) * a, p.inside + 0.015 + (1 - 2 * p.inside - 0.03) * a)
    v = np.where(
        infront,
        0.022 + (p.crease - 0.032) * np.minimum(y / lip, 1) + 0.015 * (c - 1),
        0.036 + (base - 0.071) * b - 0.036 * c,
    )
    shade = 1 - 0.30 * np.exp(-np.minimum(a, 1 - a) * 65)
    place(m, x, y, z, u, v, np.where(infront, 1, 3), shade)

    for side in (-1, 1):
        m, a, b, c = block(thick, base, deep, 0.022)
        top = np.interp(c, rows, p.rise)
        y = top + (base - top) * b
        z = rear(y) + (0.975 - rear(y)) * c
        crown = 0.006 * np.sin(np.pi * b) * np.sin(np.pi * c)
        x = side * (inner + a * (thick + crown) + 0.003 * np.sin(np.pi * b))
        y -= 0.006 * np.sin(np.pi * a) * (1 - b) ** 3
        photo = 2 if side == 1 else 4
        # Unwrap the entire thickness, including the narrow top and rear
        # edges. A vertical projection on those faces leaves long streaks.
        fold = (1 - a) * min(thick, 0.112)
        u = 0.135 + 0.73 * z + fold * (2 * c - 1) * 0.99
        v = 0.118 + y * 0.815 - fold * (1 - b) * 0.93
        camera = photo
        # Fabric piping follows the curved edge, including the area hidden from the front.
        rim = y - top
        shade = 1 - 0.25 * np.exp(-(((rim - 0.018) / 0.005) ** 2))
        shade *= 0.98 - 0.105 * np.exp(-c * 13) + 0.065 * np.exp(-b * 9)
        shade *= 1 - 0.32 * (1 - a) ** 6 * np.exp(-(((y - lip) / 0.105) ** 2))
        place(m, x, y, z, u, v, camera, shade)

    # Infer supports from the two cut-outs underneath the base in each pair.
    for i, (xx, ww) in enumerate(p.feet):
        for j, (zz, dd) in enumerate(p.support):
            m, a, b, c = block(ww * span, 1 - base + 0.009, dd * deep, 0.005)
            taper = 1.12 - 0.37 * b
            x = ((xx - 0.5) * 1.025 + (a - 0.5) * ww * taper) * span
            y = base - 0.009 + (1 - base + 0.009) * b
            z = zz + (c - 0.5) * dd * taper
            slot = 1 if j else 3
            mask = views[slot - 1][1]
            startrow = np.where(mask.mean(1) > 0.5)[0][-1] / len(mask)
            where = np.linspace(0, 1, mask.shape[1])
            foot = (mask[int((startrow + 0.34 * (1 - startrow)) * len(mask))] > 0) & (
                (where < 0.5) if i == 0 else (where > 0.5)
            )
            centre = where[foot].mean() if foot.any() else xx
            u = centre + (a - 0.5) * ww * 0.43 + (c - 0.5) * ww * 0.23
            v = startrow + 0.013 + b * (1 - startrow - 0.025)
            place(m, x, y, z, u, v, slot, 0.98 - 0.39 * np.exp(-b * 5))
    mesh = trimesh.util.concatenate(pieces)
    mesh.apply_translation(-mesh.bounds.mean(0))
    mesh.apply_scale(2 / mesh.extents.max())
    u, v, slot, tint = np.vstack(coords).T
    photos = [
        panel_texture(rgb, mask, p) if n in (1, 3) else surface3d.extend(rgb, mask)
        for n, (rgb, mask) in enumerate(views)
    ]
    projection = depth.atlas(photos, [None] * 4, u, v, u, slot.astype(np.uint8))
    rgb = surface3d.sample(projection[0], *projection[1].T) * np.sqrt(tint[:, None])
    return surface3d.glb(
        mesh,
        rgb,
        {
            "mode": "fusion",
            "method": "panel fit",
            "structure": "upholstery",
            "quality": quality,
            "views": 4,
            "shapeView": "front",
            "units": "relative",
            "unseen": "inferred",
        },
        projection,
        tint,
    )
