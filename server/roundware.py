"""Optional symmetry prior for round vessels, conditioned on a TripoSR surface."""

import numpy as np


def refine(mesh, mask, level):
    import trimesh
    from scipy.ndimage import gaussian_filter1d

    h, w = mask.shape
    left = mask.argmax(axis=1)
    right = w - 1 - mask[:, ::-1].argmax(axis=1)
    widths = right - left + 1
    # Conservative eligibility. Do not round flat, rectangular or pierced objects.
    if (
        np.count_nonzero(mask != mask[:, ::-1]) > mask.sum() * 0.055
        or mask.sum() < widths.sum() * 0.985
        or np.quantile(widths, 0.12) > w * 0.71
        or not 0.58 < mesh.extents[2] / mesh.extents[0] < 1.5
    ):
        return None
    x, y, z = mesh.vertices.T
    # Sample inferred transverse depth and remove the network's centreline drift.
    k = 64
    band = np.clip(((y.max() - y) / np.ptp(y) * k).astype(int), 0, k - 1)

    def envelope(p):
        hi, lo = np.full(k, -np.inf), np.full(k, np.inf)
        np.maximum.at(hi, band, p)
        np.minimum.at(lo, band, p)
        return hi - lo

    dx, dz = envelope(x), envelope(z)
    ok = (dx > mesh.extents[0] * 0.16) & (dz > 0) & (np.arange(k) > 2) & (np.arange(k) < k - 3)
    if ok.sum() < k * 0.45:
        return None
    ratio = dz[ok] / dx[ok]
    if not 0.6 < np.median(ratio) < 1.4:
        return None
    depth = gaussian_filter1d(np.clip(ratio, 0.72, 1.28), 4)
    rows = np.linspace(0, 1, level)
    radii = gaussian_filter1d(widths.astype(float), max(1, h / 440))
    radius = np.interp(rows, np.linspace(0, 1, h), radii) / max(w, h)
    # Ignore isolated antialiasing pixels at top and foot.
    radius[0] = max(radius[0], radius[2] * 0.91)
    radius[-1] = max(radius[-1], radius[-3] * 0.92)
    gain = 1 + 0.38 * (np.interp(rows * k, np.flatnonzero(ok) + 0.5, depth) - 1)
    center = np.interp(rows, np.linspace(0, 1, h), (left + right) / 2) / (w - 1)
    height = 2 * h / max(w, h)
    rings = []

    def ring(r, y, zr, u, v, span, shade):
        rings.append((r, y, zr, u, v, span, shade))

    for i, t in enumerate(rows):
        r = radius[i]
        ring(r, height * (0.5 - t), r * gain[i], center[i], t, 0.49 * r * max(w, h) / w, 1)
    # Complete the bottom and rim using small rings rather than zero-area poles.
    lip = radius[0]
    wall = min(0.042, lip * 0.14, radius.min() * 0.28)
    exterior = rings
    rings = []
    for i in range(level - 5, -1, -1):
        r = radius[i] - wall
        ring(
            r,
            height * (0.5 - rows[i]),
            r * gain[i],
            center[2],
            rows[2],
            0.012,
            0.32 + 0.58 * (1 - rows[i]) ** 5,
        )
    for phi in np.linspace(np.pi, 0, 9)[1:-1]:
        r = lip - wall * (1 - np.cos(phi)) / 2
        ring(r, height * 0.5 + wall * 0.5 * np.sin(phi), r * gain[0], center[2], rows[2], 0.02, 0.94)
    rings.extend(exterior)
    n = level - 1
    theta = np.arange(n) * 2 * np.pi / n
    s, c = np.sin(theta), np.cos(theta)
    r, y, rz, u, v, span, shade = np.array(rings).T[:, :, None]

    def tile(value):
        return np.broadcast_to(value, (len(rings), n))

    def points(*values):
        return np.stack(values, axis=-1).reshape(-1, len(values))

    pos = points(r * s, tile(y), rz * c)
    # Continuous reflected wrapping, with extra angular coverage near the sides.
    tex = points(u + span * (0.66 * s + 0.34 * np.arcsin(s) * 2 / np.pi), tile(v))
    tone = tile(shade).ravel()
    grid = np.arange(len(pos)).reshape(-1, n)
    a, b = grid[:-1].ravel(), np.roll(grid[:-1], -1, axis=1).ravel()
    surface = [points(a, b, a + n), points(b, b + n, a + n)]
    for row, reverse in ((0, True), (-1, False)):
        ring_ids = grid[row]
        cap = np.full(n, len(pos))
        pos = np.vstack([pos, [0, y[row, 0], 0]])
        tex = np.vstack([tex, [u[row, 0], v[row, 0]]])
        tone = np.append(tone, shade[row, 0])
        faces = points(ring_ids, np.roll(ring_ids, -1), cap)
        surface.append(faces[:, ::-1] if reverse else faces)
    result = trimesh.Trimesh(pos, np.vstack(surface), process=False)
    if result.volume < 0:
        result.invert()
    return result, tex, tone
