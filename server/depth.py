"""Orthogonal silhouette fusion and rectified stereo. No files retained."""

from __future__ import annotations

import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

from . import surface3d
from .media import require
from .photo import Adjust, segment


def read(stream, *, trim=True):
    with Image.open(stream, formats=["JPEG", "PNG", "WEBP", "BMP"]) as im:
        require(
            min(im.size) >= 48 and im.width * im.height <= 24_000_000 and max(im.size) <= 10000, "limit"
        )
        ImageOps.exif_transpose(im, in_place=True)
        size = im.size
        src = im
        if trim and max(size) > 1280 and im.has_transparency_data:
            # Budget the thumbnail for the subject, not the transparent canvas.
            # Pool binary coverage over small tiles before labelling. A single
            # hair still occupies its tile, but remote specks do not set scale.
            src = im if im.mode == "RGBA" else im.convert("RGBA")
            alpha = src.getchannel("A")
            if alpha.getextrema()[0] < 24:
                step = (max(size) + 1023) // 1024
                occupied = alpha.point(lambda a: 255 if a >= 24 else 0).reduce(step)
                _, _, stats, _ = cv.connectedComponentsWithStats(np.asarray(occupied), connectivity=8)
                require(len(stats) > 1, "mask")
                x, y, w, h, _ = map(int, stats[1 + np.argmax(stats[1:, cv.CC_STAT_AREA])])
                pad = max(2 * step, round(0.02 * step * max(w, h)))
                src = src.crop(
                    (
                        max(0, step * x - pad),
                        max(0, step * y - pad),
                        min(im.width, step * (x + w) + pad),
                        min(im.height, step * (y + h) + pad),
                    )
                )
        src.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
        return np.asarray(src.convert("RGBA")), size


def studio_silhouette(rgb, mask):
    """Remove connected backdrop spill before encoding and projecting a 3D view.

    A soft 2D matte can retain tiny JPEG ripples near a high-contrast outline.
    In a hard silhouette those pixels change the fitted dimensions, and extending
    their colour outside the object then paints bright streaks across mesh edges.
    """
    rim = np.concatenate((rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]))
    tone = np.rint(np.median(rim, axis=0)).astype(np.int16)
    if np.percentile(np.max(np.abs(rim.astype(np.int16) - tone), axis=1), 95) > 8:
        return mask
    inside = mask != 0
    area = np.count_nonzero(inside)
    if not area or area == mask.size:
        return mask
    delta = np.max(np.abs(rgb.astype(np.int16) - tone), axis=2).astype(np.uint8)
    contrast = float(np.percentile(delta[inside], 25))
    floor = int(np.clip(contrast * 0.105, 8, 24))
    if contrast < 36 or np.mean(delta[~inside] <= floor) < 0.91:
        return mask
    # Only remove mixed pixels connected to known background. Preserve enclosed
    # highlights, real holes and narrow opaque legs, including one-pixel stems.
    local = cv.dilate(delta, np.ones((5, 5), np.uint8))
    mixed = delta <= np.maximum(floor, local * 0.455)
    count, labels = cv.connectedComponents(np.uint8(mixed | ~inside), connectivity=8)
    outside = np.bincount(labels[~inside], minlength=count) != 0
    clean = inside & ~outside[labels]
    if np.count_nonzero(clean) < 0.89 * area:
        return mask
    return clean.astype(np.uint8)


def crop(img, cut="auto"):
    rgb = img[:, :, :3]
    alpha = img[:, :, 3]
    # A tightly framed cutout can have only a one-pixel transparent border.
    segmented = (
        np.mean(alpha < 24) < 0.012
        and np.mean(np.concatenate((alpha[0], alpha[-1], alpha[:, 0], alpha[:, -1])) < 24) < 0.10
    )
    if segmented:
        bgr = cv.cvtColor(rgb, cv.COLOR_RGB2BGR)
        try:
            alpha = segment(bgr, Adjust(cut=cut, feather=0, tolerance=28), cache=False)
        except ValueError as error:
            if cut != "pro" or str(error) != "mask":
                raise
            # A connected, plain backdrop can be solved by colour even if saliency failed.
            rim = np.concatenate((rgb[:, 0], rgb[:, -1], rgb[0], rgb[-1]))
            require(np.median(np.linalg.norm(rim - np.median(rim, axis=0), axis=1)) < 12, "mask")
            alpha = segment(bgr, Adjust(cut="solid", feather=0, tolerance=24), cache=False)
        mask = studio_silhouette(rgb, np.uint8(alpha > 120))
    else:
        # Respect uniformly faded exports. A lone opaque pixel should not set
        # the threshold for a large, low-opacity subject.
        peak = int(cv.blur(alpha, (5, 5)).max())
        require(peak >= 24, "mask")
        mask = np.uint8(alpha > min(120, peak * 0.48))
    _, labels, stats, _ = cv.connectedComponentsWithStats(mask, 8)
    require(len(stats) > 1, "mask")
    main = 1 + np.argmax(stats[1:, 4])
    x, y, w, h, n = stats[main]
    area = mask.size if segmented else w * h
    require(min(w, h) > 18 and n > area * 0.01 and 0.15 < w / h < 4, "mask")
    box = np.s_[y : y + h, x : x + w]
    rgb, alpha, mask = rgb[box], alpha[box], np.uint8(labels[box] == main)
    if not segmented and np.any((mask != 0) & (alpha < 245)):
        # Some cutouts retain RGB already composited against white or black.
        # Undo that mix only on thin edge ramps where a nearby opaque texel
        # supports it. Preserve straight alpha, interior highlights and holes.
        opaque = (mask != 0) & (alpha >= 250)
        if opaque.any():
            distance, nearest = cv.distanceTransformWithLabels(
                np.uint8(~opaque), cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
            )
            edge = cv.erode(
                mask, np.ones((11, 11), np.uint8), borderType=cv.BORDER_CONSTANT, borderValue=0
            )
            rim = (mask != 0) & (alpha >= 120) & (alpha < 245) & (edge == 0) & (distance <= 5)
            observed = rgb[rim].astype(np.float32)
            interior = rgb[opaque][nearest[rim] - 1].astype(np.float32)
            opacity = alpha[rim, None].astype(np.float32) / 255
            delta = observed - interior
            matte = np.where(delta.mean(axis=1, keepdims=True) > 0, 255.0, 0.0)
            model = interior * opacity + matte * (1 - opacity)
            change = np.max(np.abs(delta), axis=1)
            supported = (change > 10) & (np.max(np.abs(observed - model), axis=1) < 0.30 * change)
            if supported.any():
                clean = (observed - matte * (1 - opacity)) / opacity
                observed[supported] = np.clip(np.rint(clean[supported]), 0, 255)
                rgb = rgb.copy()
                rgb[rim] = observed
    return rgb, mask


def atlas(photos, weights, x, y, z, assigned=None):
    """Map directly visible areas to their own camera. Keep blended vertex colours at seams."""
    block_w = max(im.shape[1] for im in photos) + 12
    block_h = max(im.shape[0] for im in photos) + 12
    sheet = np.zeros((block_h * ((len(photos) + 1) // 2), block_w * 2, 3), np.uint8)
    uv = np.zeros((len(x), 2))
    region = np.zeros(len(x), np.uint8)
    # Two views use a facing pair again for the inferred reverse side.
    for i, photo in enumerate(photos):
        ox, oy = (i % 2) * block_w, (i // 2) * block_h
        h, w = photo.shape[:2]
        sheet[oy : oy + h + 12, ox : ox + w + 12] = cv.copyMakeBorder(
            photo, 6, 6, 6, 6, cv.BORDER_REPLICATE
        )
    for i, normal in enumerate(weights[: len(photos)] if assigned is not None else weights):
        slot = i if i < len(photos) else i - 2
        h, w = photos[slot].shape[:2]
        u = z if i % 2 else x
        # Suppress UV projection at grazing angles and focus it on one camera per face.
        if assigned is not None:
            visible = assigned == i + 1
        else:
            visible = (normal > 0.66) & (normal > 1.65 * np.abs(weights[(i + 1) % 4]))
        region[visible] = slot + 1
        uv[visible, 0] = (slot % 2) * block_w + 6 + np.clip(u[visible], 0, 1) * (w - 1)
        uv[visible, 1] = (slot // 2) * block_h + 6 + np.clip(y[visible], 0, 1) * (h - 1)
    uv /= [sheet.shape[1] - 1, sheet.shape[0] - 1]
    return sheet, uv, region


def hull(images, rounding, textured=False):
    import trimesh
    from scipy.ndimage import gaussian_filter, minimum_filter1d
    from skimage.measure import marching_cubes

    views = [crop(img, "pro") for img, _ in images]
    # Common height makes margins, resolution and distance independent per view.
    sizes = [im.shape[1] / im.shape[0] for im, _ in views]
    aspect = [float(np.mean(sizes[i::2])) for i in range(2)]
    sy = round(152 / max(1, *aspect))
    sx, sz = [max(14, round(a * sy)) for a in aspect]
    fields = [[], []]
    photos = []
    for i, (rgb, mask) in enumerate(views):
        axis = i % 2
        w = (sx, sz)[axis]
        dim = (w, sy)
        # X increases to the right of the front view, Z toward the front camera.
        if i in (1, 2):
            mask, rgb = mask[:, ::-1], rgb[:, ::-1]
        photos.append(surface3d.extend(rgb, mask))
        mask = (cv.resize(mask.astype(np.float32), dim, interpolation=cv.INTER_AREA) >= 0.5).astype(
            np.uint8
        )
        mask = np.pad(mask, 3)
        signed = cv.distanceTransform(mask, cv.DIST_L2, 5) - cv.distanceTransform(
            1 - mask, cv.DIST_L2, 5
        )
        fields[axis].append(signed)

    # At each height infer a superelliptic section from opposing outlines.
    # Intersecting the result with the signed masks retains handles and openings.
    def combine(pair):
        avg = np.mean(pair, axis=0)
        # Minor differences in camera height can offset legs or narrow stems.
        # Allow a bounded correction where the support would otherwise vanish.
        return np.maximum(avg, np.minimum(np.max(pair, axis=0), avg + 2.0))

    a, b = map(combine, fields)
    field = np.minimum(a[:, :, None], b[:, None, :])
    if rounding:

        def radial_distance(distance):
            inside = distance > 0
            first = inside.argmax(1).astype(np.float32)
            last = distance.shape[1] - 1 - inside[:, ::-1].argmax(1).astype(np.float32)
            radius = np.maximum(0.5, (last - first + 1) * 0.5)
            offset = (
                np.arange(distance.shape[1], dtype=np.float32)[None, :] - (last + first)[:, None] * 0.5
            )
            coverage = inside.sum(1) / (radius * 2)
            return np.minimum(np.abs(offset) / radius[:, None], 1.3), radius, coverage

        dx, rx, cx = radial_distance(a)
        dz, rz, cz = radial_distance(b)
        power = 2 + 9 * (1 - rounding / 100) ** 2
        cross = 1 - (dx**power)[:, :, None] - (dz**power)[:, None, :]
        cross *= np.minimum(rx, rz)[:, None, None] / power
        # Separate feet must never be rounded as a single elliptical section.
        support = np.clip((np.minimum(cx, cz) - 0.70) * 4, 0, 1).astype(np.float32)
        support = minimum_filter1d(support, size=7, mode="nearest")
        amount = min(1, rounding / 24) * gaussian_filter(support, 2.0)
        field += amount[:, None, None] * (np.minimum(cross, field) - field)
    field = gaussian_filter(field, 0.85)
    require(field.max() > 0, "mask")
    verts, faces, _, _ = marching_cubes(field, 0, allow_degenerate=False)
    require(len(faces) < 420000, "limit")
    y, x, z = verts.T - 3
    points = np.column_stack((x - (sx - 1) / 2, (sy - 1) / 2 - y, z - (sz - 1) / 2))
    mesh = trimesh.Trimesh(points * (2 / max(sx, sy, sz)), faces, process=False)
    if mesh.volume < 0:
        mesh.invert()
    trimesh.smoothing.filter_taubin(mesh, lamb=0.42, nu=0.46, iterations=4)
    nx, _, nz = mesh.vertex_normals.T
    weights = [nz, nx, -nz, -nx]
    samples = [
        surface3d.sample(photo, z / (sz - 1) if i % 2 else x / (sx - 1), y / (sy - 1))
        for i, photo in enumerate(photos)
    ]
    photos, lights = surface3d.match_lighting(photos, samples, np.stack(weights[: len(photos)]))
    # Reuse the opposite side only when that angle wasn't supplied.
    col = np.zeros((len(x), 3), float)
    den = np.zeros(len(x))
    for i, weight in enumerate(weights):
        colors = lights[i if i < len(photos) else i - 2]
        fac = np.maximum(weight, 0) ** 4 + 0.00002
        col += colors * fac[:, None]
        den += fac
    projection = atlas(photos, weights, x / (sx - 1), y / (sy - 1), z / (sz - 1)) if textured else None
    return surface3d.glb(
        mesh,
        surface3d.srgb(col / den[:, None]),
        {
            "mode": "hull",
            "views": len(images),
            "method": "orthogonal silhouettes",
            "units": "relative",
            "rounding": rounding,
        },
        projection,
    )


def stereo(images):
    require(len(images) == 2 and images[0][1] == images[1][1], "stereo")
    left, right = [cv.cvtColor(img, cv.COLOR_RGBA2GRAY) for img, _ in images]
    h, w = left.shape
    require(w >= 160 and h >= 90, "stereo")
    # The input must already be rectified. Reject a rotated camera, a reversed pair,
    # identical images and low-texture pairs before interpolation.
    orb = cv.ORB_create(nfeatures=2400)
    (kl, dl), (kr, dr) = [orb.detectAndCompute(a, None) for a in (left, right)]
    require(dl is not None and dr is not None and min(len(dl), len(dr)) > 12, "stereo")
    pairs = cv.BFMatcher(cv.NORM_HAMMING).knnMatch(dl, dr, k=2)
    shifts = np.array(
        [
            np.subtract(kl[p.queryIdx].pt, kr[p.trainIdx].pt)
            for p, q in pairs
            if p.distance < q.distance * 0.77
        ]
    )
    require(
        len(shifts) >= 10 and np.mean((np.abs(shifts[:, 1]) < 2.5) & (shifts[:, 0] > 0.7)) > 0.60,
        "stereo",
    )
    dmax = 16 * max(2, min(14, round(w / 96)))
    matcher = cv.StereoSGBM_create(
        minDisparity=0,
        numDisparities=dmax,
        blockSize=5,
        P1=200,
        P2=800,
        disp12MaxDiff=1,
        uniquenessRatio=11,
        speckleWindowSize=60,
        speckleRange=2,
        mode=cv.STEREO_SGBM_MODE_SGBM_3WAY,
    )
    disp = matcher.compute(left, right).astype("float32") / 16
    valid = (disp > 0.75) & (disp < dmax - 1)
    require(valid.mean() > 0.18, "stereo")
    lo, mid, hi = np.percentile(disp[valid], [3, 50, 97])
    # Confidence-weighted downsampling. Missing pixels are filled for preview only.
    dim = tuple(max(4, round(208 * a / max(w, h))) for a in (w, h))
    support = cv.resize(valid.astype("float32"), dim, interpolation=cv.INTER_AREA)
    sample = cv.resize(disp * valid, dim, interpolation=cv.INTER_AREA) / np.maximum(support, 0.0001)
    nz = support > 0.2
    require(nz.any(), "stereo")
    if hi - lo < 0.6:
        grid = np.full_like(sample, 0.5)
    else:
        _, nearest = cv.distanceTransformWithLabels(
            (~nz).astype("uint8"), cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
        )
        sample = sample[nz][nearest - 1]
        grid = cv.GaussianBlur(np.clip((sample - lo) / (hi - lo), 0, 1), (0, 0), 1.1)
    return dict(
        w=dim[0],
        h=dim[1],
        aspect=w / h,
        grid=np.rint(grid * 255).astype("uint8").ravel().tolist(),
        coverage=round(100 * valid.mean()),
        disparity=round(mid * images[0][1][0] / w, 3),
    )
