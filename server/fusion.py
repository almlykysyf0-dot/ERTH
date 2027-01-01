"""Fit and check TripoSR reconstructions against front, right, rear and left silhouettes.

Cameras are assumed to be level and 90 degrees apart. Dimensions are relative.
"""

import cv2 as cv
import numpy as np
from scipy.ndimage import gaussian_filter1d

from . import depth, detail3d, neural3d, portrait3d, registration3d, surface3d
from .media import require


def unit(values):
    return (values - values.min()) / max(1e-8, np.ptp(values))


def alignment(vertices, masks):
    """Estimate pitch from the two orthogonal profiles, with a weak upright prior."""
    n = 92
    targets = [
        np.mean(
            [cv.resize(m.astype(np.float32), (n, n), interpolation=cv.INTER_AREA) for m in masks[i::2]],
            axis=0,
        )
        > 0.48
        for i in (0, 1)
    ]
    x, y, z = vertices.T
    ix = np.rint(unit(x) * (n - 1)).astype(int)
    brush = np.ones((3, 3), np.uint8)

    def score(degrees):
        t = np.deg2rad(degrees)
        height = y * np.cos(t) - z * np.sin(t)
        depth = y * np.sin(t) + z * np.cos(t)
        iz = np.rint(unit(depth) * (n - 1)).astype(int)
        v = unit(-height)
        iy = np.rint(v * (n - 1)).astype(int)
        cost = abs(degrees) * 0.0008
        for horiz, target in zip((ix, iz), targets):
            plane = np.zeros((n, n), np.uint8)
            plane[iy, horiz] = 1
            shape = cv.morphologyEx(plane, cv.MORPH_CLOSE, brush, iterations=2) != 0
            cost += (shape ^ target).sum() / max((shape | target).sum(), 1)
            # A pixel of tilt at the foot is more conspicuous than one on a
            # smooth middle section. Align both sides of a supported base.
            base = target[-4:].any(axis=0)
            left, right = base[: n // 3].any(), base[2 * n // 3 :].any()
            if left and right:
                for side in (horiz < n // 3, horiz >= 2 * n // 3):
                    gap = 1 - v[side].max(initial=0)
                    cost += min(gap, 0.18) * 2.65
        return cost

    coarse = min(range(-24, 25, 3), key=score)
    return min(range(coarse - 2, coarse + 3), key=score)


def fit_section(values, v, masks):
    """A continuous, positive affine warp at each height preserves holes and small parts."""
    n = 72
    rows = np.arange(n)
    t = v * (n - 1)
    bands = np.rint(t).astype(int)
    low, high = np.ones(n), np.zeros(n)
    np.minimum.at(low, bands, values)
    np.maximum.at(high, bands, values)
    targets = []
    for mask in masks:
        inside = cv.resize(mask.astype(np.float32), (320, n), interpolation=cv.INTER_AREA) > 0.35
        lo = inside.argmax(axis=1) / 319
        hi = 1 - inside[:, ::-1].argmax(axis=1) / 319
        targets.append((lo, hi))
    lo, hi = np.mean(targets, axis=0)
    valid = (high - low > 0.07) & (hi - lo > 0.07)
    if valid.sum() < n // 3:
        return values
    ratio = np.clip((hi - lo) / np.maximum(high - low, 0.07), 0.78, 1.24)
    shift = np.clip((hi + lo - high - low) * 0.5, -0.18, 0.18)

    def smooth(signal):
        continuous = np.interp(rows, rows[valid], signal[valid])
        return np.interp(t, rows, gaussian_filter1d(continuous, 3.5))

    # Cap local changes to keep surfaces from folding at thin silhouette features.
    delta = (values - smooth(0.5 * (low + high))) * (smooth(ratio) - 1) + smooth(shift)
    return registration3d.refine(unit(values + 0.62 * delta), v, masks)


def polish(mesh, masks):
    """Damp sampling ripples on broad surfaces while pinning sparse supports."""
    from trimesh.smoothing import filter_taubin, laplacian_calculation

    # A low fill fraction in either projection is evidence of thin or separate
    # parts at that height. Leave these, contact points and hard creases intact.
    original = np.asarray(mesh.vertices).copy()
    v = unit(-original[:, 1])
    pinned = v > 0.98
    pinned[original.argmin(axis=0)] = True
    pinned[original.argmax(axis=0)] = True
    for mask in masks:
        coverage = mask.mean(axis=1)
        pinned |= coverage[np.rint(v * (len(coverage) - 1)).astype(int)] < 0.20
    crease = mesh.face_adjacency_angles > np.deg2rad(30)
    pinned[mesh.face_adjacency_edges[crease]] = True
    if pinned.all():
        return
    bounds = mesh.bounds.copy()
    lap = laplacian_calculation(mesh, pinned_vertices=np.flatnonzero(pinned))
    filter_taubin(mesh, lamb=0.47, nu=0.48, iterations=8, laplacian_operator=lap)
    change = np.clip(mesh.vertices, *bounds) - original
    # Back off globally if smoothing would invert an irregular triangle.
    tri = original[mesh.faces]
    normals = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    for factor in (1.0, 0.5, 0.25):
        mesh.vertices = original + change * factor
        if np.all(np.einsum("ij,ij->i", mesh.face_normals, normals) > 0):
            return
    mesh.vertices = original


def fit(mesh, masks):
    tilt = alignment(mesh.vertices, masks)
    a = np.deg2rad(tilt)
    x, y, z = mesh.vertices.T
    v = unit(z * np.sin(a) - y * np.cos(a))
    u = fit_section(unit(x), v, masks[::2])
    d = fit_section(unit(y * np.sin(a) + z * np.cos(a)), v, masks[1::2])
    ratios = [m.shape[1] / m.shape[0] for m in masks]
    width, length = [float(np.median(ratios[i::2])) for i in (0, 1)]
    mesh.vertices = np.column_stack(((u - 0.5) * width, 0.5 - v, (d - 0.5) * length)) * (
        2 / max(1, width, length)
    )
    polish(mesh, masks)
    return int(tilt)


def paint(mesh, colors, views, n, portrait=None):
    """Project only into visible, correctly facing regions. Blend view boundaries in linear light."""
    from trimesh.smoothing import laplacian_calculation

    x, y, z = mesh.vertices.T
    nx, _, nz = mesh.vertex_normals.T
    u, v, d = unit(x), unit(-y), unit(z)
    normals = [nz, nx, -nz, -nx]
    depths = [z, x, -z, -x]
    lap = laplacian_calculation(mesh).tocsr()
    # Small ridges in an otherwise frontal patch (lettering, eye sockets)
    # should stay on the same camera. Estimate orientation on a larger scale
    # without ever moving vertices or smoothing the source photograph.
    broad = np.asarray(mesh.vertex_normals)
    for _ in range(max(4, round((n / 45) ** 2))):
        broad = lap.dot(broad)
    front = broad[:, 2] / np.maximum(np.linalg.norm(broad, axis=1), 1e-8)
    preference = np.clip((front - 0.54) / 0.26, 0, 1) * np.clip((nz - 0.02) / 0.24, 0, 1)
    if portrait is not None:
        preference = np.maximum(preference, portrait3d.face_weights(mesh, u, v, portrait))
    photos = []
    samples = []
    scores = []
    for i, (rgb, mask) in enumerate(views):
        tex = surface3d.extend(rgb, mask)
        photos.append(tex)
        horizontal = d if i % 2 else u
        facing = normals[i]
        if i == 0:
            facing = np.maximum(
                facing, preference * (np.maximum(front, 0.92) if portrait is not None else front)
            )
        weight = neural3d.visibility(horizontal, v, depths[i], facing, mask, n)
        if i == 0:
            preference *= weight
        scores.append(weight * np.maximum(facing, 0) ** 2)
        samples.append(surface3d.sample(tex, horizontal, v))
    weights = np.stack(scores)
    photos, lights = surface3d.match_lighting(photos, samples, weights)
    # Keep the real profile on the sides, behind occluders and at the rim.
    weights[1:] *= 1 - 0.94 * preference
    strength = weights.sum(0)
    normalized = weights / np.maximum(strength, 1e-8)
    measured = np.zeros_like(colors, dtype=np.float64)
    for light, weight in zip(lights, normalized):
        measured += light * weight[:, None]
    confidence = np.clip(strength / 0.42, 0.0, 1.0)[:, None]
    inferred = surface3d.inferred_colour(lap, colors, measured, strength, n, len(views))
    light = inferred * (1 - confidence) + measured * confidence
    winner = weights.argmax(0)
    regions = np.where((strength > 0.42) & (normalized.max(0) > 0.83), winner + 1, 0)
    # A discrete visibility buffer can alternate cameras at grazing angles.
    # Smooth the uncertain transition only, never the high-resolution photos.
    uncertain = ((regions == 0) * np.clip(1 - strength, 0, 1))[:, None]
    for _ in range(3):
        light += (lap.dot(light) - light) * uncertain * 0.60
    rgb = surface3d.srgb(light)
    projection = depth.atlas(photos, normals, u, v, d, regions)
    return rgb, projection


def projection_error(mesh, masks):
    """Score the fitted mesh against all available views, including internal openings."""
    size = 112
    coords = np.rint(np.stack([unit(v) for v in mesh.vertices.T]) * (size - 1)).astype(int)
    x, y, z = coords
    shapes = []
    for horizontal in (x, z):
        plane = np.zeros((size, size), np.uint8)
        plane[size - 1 - y, horizontal] = 1
        shapes.append(cv.morphologyEx(plane, cv.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0)
    errors = []
    for i, mask in enumerate(masks):
        target = cv.resize(mask.astype(np.float32), (size, size), interpolation=cv.INTER_AREA) >= 0.5
        seen = shapes[i % 2]
        errors.append(float((seen ^ target).sum() / max(1, (seen | target).sum())))
    return np.asarray(errors)


def candidate(views, n, side):
    """Fit in the encoder's camera frame, then return to front-facing world coordinates."""
    photo, mask = views[int(side)]
    masks = [m for _, m in views]
    if side:
        # Right input was mirrored for texture projection; restore its original
        # handedness. Local x points towards -Z and local depth towards +X.
        photo, mask = photo[:, ::-1], mask[:, ::-1]
        targets = [masks[1][:, ::-1], masks[0]]
        if len(masks) == 4:
            targets.extend((masks[3][:, ::-1], masks[2]))
        elif len(masks) == 3:
            targets.extend((targets[0], masks[2]))
    else:
        targets = masks
    code = neural3d.encode(photo, mask)
    mesh, colors = neural3d.extract(neural3d.session("decoder"), code, n)
    tilt = fit(mesh, targets)
    if side:
        mesh.vertices = mesh.vertices[:, [2, 1, 0]] * [1, 1, -1]
    return mesh, colors, tilt, projection_error(mesh, masks)


def choose_shape(views, quality):
    """Run a second local inference only when the first is unreliable."""
    n = neural3d.LEVELS[quality]
    try:
        first = candidate(views, n, False)
    except ValueError as exc:
        if str(exc) != "neural3d" or quality == "fast":
            raise
        return candidate(views, n, True), True
    errors = first[-1]
    if quality != "fine" or (errors.mean() < 0.13 and errors.max() < 0.20):
        return first, False
    try:
        other = candidate(views, n, True)
    except ValueError as exc:
        if str(exc) != "neural3d":
            raise
        return first, False

    def score(e):
        return 0.60 * e.mean() + 0.22 * e.max() + 0.18 * e[0]

    # Never switch on a tie or gain a small side improvement at the expense
    # of the main photograph. The front remains the texture anchor either way.
    gain = score(errors) - score(other[-1])
    front_loss = other[-1][0] - errors[0]
    if gain > 0.018 and front_loss < min(0.12, 0.025 + gain) and other[0].is_volume:
        return other, True
    return first, False


def reconstruct(images, quality, hair=0, seating=True):
    require(quality in neural3d.LEVELS and 2 <= len(images) <= 4)
    views = []
    for i, (im, _) in enumerate(images):
        rgb, mask = depth.crop(im, "pro")
        require(min(mask.shape) >= 32, "mask")
        if i in (1, 2):
            rgb, mask = rgb[:, ::-1].copy(), mask[:, ::-1].copy()
        views.append((rgb, mask))
    if seating and hair <= 0 and len(views) == 4:
        from . import upholstery

        dimensions = upholstery.measure(views)
        if dimensions is not None:
            return upholstery.build(views, dimensions, quality)
    region = portrait3d.locate(*views[0], hair)
    views, anchor = portrait3d.fix_views(registration3d.register(views), region)
    n = neural3d.LEVELS[quality]
    (mesh, colors, tilt, _), side = choose_shape(views, quality)
    if quality == "fine" and not side and region is None:
        detail3d.align_front(mesh, colors, views[0])
    colors = portrait3d.fix_unseen(mesh, colors, region, anchor)
    rgb, projection = paint(mesh, colors, views, n, region)
    if region and region.manual:
        rgb = portrait3d.fix_unseen(mesh, rgb, region, anchor)
    return surface3d.glb(
        mesh,
        rgb,
        {
            "mode": "fusion",
            "method": "TripoSR + silhouette fitting",
            "views": len(views),
            "quality": quality,
            "shapeView": "right" if side else "front",
            "pitchCorrection": tilt,
            "units": "relative",
            "unseen": "inferred",
        },
        projection,
    )
