"""Conservative alignment of the neural surface with the actual front photograph."""

import cv2 as cv
import numpy as np


def correspondence(render, photo, keep):
    """Accept local translations only when both directions agree and the fit improves."""

    def gray(rgb):
        return cv.GaussianBlur(cv.cvtColor(rgb, cv.COLOR_RGB2GRAY), (5, 5), 1.1)

    def flow(a, b):
        return cv.calcOpticalFlowFarneback(a, b, None, 0.5, 3, 19, 4, 5, 1.2, 0)

    def mean(field):
        return cv.GaussianBlur(field, (0, 0), 3)

    a, b = gray(render), gray(photo)
    y, x = np.indices(a.shape, dtype=np.float32)
    change = flow(a, b)
    uv = np.stack((x, y), axis=-1) + change
    inverse = cv.remap(flow(b, a), uv, None, cv.INTER_LINEAR)
    aligned = cv.remap(b, uv, None, cv.INTER_LINEAR)
    prior = mean(cv.absdiff(a, b).astype(np.float32))
    after = mean(cv.absdiff(a, aligned).astype(np.float32))
    supported = (prior - after > np.maximum(1.4, 0.22 * prior)) & keep
    supported &= np.linalg.norm(inverse + change, axis=2) < 1.0
    supported &= np.linalg.norm(change, axis=2) < 0.058 * max(a.shape)
    if np.count_nonzero(supported) < 48:
        return None
    # Decay to zero at the contour. Never follow texture onto the background.
    distance = cv.distanceTransform(np.pad(np.uint8(keep), 1), cv.DIST_L2, 5)[1:-1, 1:-1]
    edge = np.clip((distance - 1) / 12, 0, 1)
    weights = supported.astype(np.float32)
    motion = cv.GaussianBlur(change * weights[..., None], (0, 0), 5)
    support = cv.GaussianBlur(weights, (0, 0), 5)
    return motion * (edge / np.maximum(0.42, support))[..., None]


def align_front(mesh, colors, view):
    """Move surface detail, not source pixels. Keep the outline and back fixed."""
    rgb, mask = view
    h, w = mask.shape
    scale = min(192 / max(h, w), 1)
    rows, cols = round(h * scale), round(w * scale)
    if min(rows, cols) < 48:
        return
    vertices = np.asarray(mesh.vertices)
    low, high = mesh.bounds
    size = high - low
    if min(size) <= 0:
        return
    u, v, d = ((vertices - low) / size).T
    uv = np.column_stack((u * (cols - 1), (1 - v) * (rows - 1))).astype(np.float32)
    x, y = np.rint(uv).astype(int).T
    nearest = np.full((rows, cols), -1, np.float32)
    np.maximum.at(nearest, (y, x), d)
    ids = np.flatnonzero(d >= nearest[y, x] - 1e-6)
    render = np.zeros((rows, cols, 3), np.uint8)
    render[y[ids], x[ids]] = np.rint(255 * np.clip(colors[ids], 0, 1)).astype(np.uint8)
    holes = np.uint8(nearest < 0)
    distance, labels = cv.distanceTransformWithLabels(
        holes, cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
    )
    good = holes == 0
    render = render[good][labels - 1]
    reference = cv.resize(rgb, (cols, rows), interpolation=cv.INTER_AREA)
    keep = (cv.resize(mask, (cols, rows), interpolation=cv.INTER_AREA) > 0) & (distance <= 2.4)
    render[~keep] = reference[~keep] = 128
    shift = correspondence(render, reference, keep)
    if shift is None:
        return
    # Sample the smooth 2D field in batches to respect OpenCV remap limits.
    front = cv.GaussianBlur(cv.dilate(nearest, np.ones((5, 5), np.uint8)), (7, 7), 1.4)
    field = np.dstack([shift, front])
    samples = np.concatenate(
        [
            cv.remap(field, pos[:, None], None, cv.INTER_LINEAR)[:, 0]
            for pos in np.array_split(uv, 1 + len(uv) // 30000)
        ]
    )
    motion = samples[:, :2]
    # Blend through a shallow layer rather than snapping individual visible vertices.
    weight = np.clip(1 - (samples[:, 2] - d) / 0.32, 0, 1) * np.clip(d / 0.32, 0, 1)
    displacement = motion * [size[0] / (cols - 1), -size[1] / (rows - 1)] * weight[:, None]
    displacement = np.clip(displacement, -0.028 * size.max(), 0.028 * size.max())
    if np.abs(displacement).max() < 0.001 * size.max():
        return
    original = vertices.copy()
    adjusted = original.copy()
    adjusted[:, :2] += displacement
    adjusted = np.clip(adjusted, low, high)
    adjusted[original.argmin(0)] = original[original.argmin(0)]
    adjusted[original.argmax(0)] = original[original.argmax(0)]
    normals = mesh.face_normals.copy()
    for factor in (0.7, 0.35, 0.175):
        mesh.vertices = original + factor * (adjusted - original)
        if np.all(np.einsum("ij,ij->i", mesh.face_normals, normals) > 0.4):
            return
    mesh.vertices = original
