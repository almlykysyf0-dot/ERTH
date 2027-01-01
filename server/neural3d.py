"""Local single-photo reconstruction with TripoSR (MIT). No remote inference or photo cache."""

from __future__ import annotations

import hashlib
import threading
from functools import lru_cache
from pathlib import Path

import cv2 as cv
import numpy as np

from . import depth, detail3d, portrait3d, roundware, surface3d
from .media import require

ROOT = Path(__file__).with_name("weights")
LEVELS = {"fast": 97, "balanced": 145, "fine": 193}
INFERENCE = threading.Lock()
RADIUS = 0.87
ISO = 25.0
CHUNK = 32768
CHECKSUMS = {
    "encoder_int8": "0439dd35121fde195e73f93b0d81113be67ef9c1caa1db6498ae6c16e12fe089",
    "decoder": "68ab06fb5ed4646c6dc15293ec83de62ba11d50294030795e860bea96cd81706",
}


@lru_cache(maxsize=2)
def verified(path, modified, size):
    """The stat values invalidate this entry if a deployment replaces either model."""
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def session(kind):
    try:
        import onnxruntime as ort
    except ImportError as exc:
        raise ValueError("missing3d") from exc

    path = ROOT / ("triposr_" + kind + ".onnx")
    require(path.is_file(), "missing3d")
    stat = path.stat()
    require(verified(path, stat.st_mtime_ns, stat.st_size) == CHECKSUMS[kind], "missing3d")
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 6
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.enable_mem_pattern = False
    return ort.InferenceSession(str(path), sess_options=opts, providers=["CPUExecutionProvider"])


def encode(rgb, mask):
    h, w = mask.shape
    n = round(max(h, w) / 0.85)
    i, j = (n - h) // 2, (n - w) // 2
    image = np.full((n, n, 3), 128, np.uint8)
    image[i : i + h, j : j + w] = np.where(mask[..., None] != 0, rgb, 128)
    frame = cv.resize(image, (512, 512), interpolation=cv.INTER_AREA if n >= 512 else cv.INTER_CUBIC)
    tensor = np.ascontiguousarray(frame.transpose(2, 0, 1)[None], dtype=np.float32) / 255
    # Release the large attention model before allocating any voxel grids.
    code = session("encoder_int8").run(None, {"image": tensor})[0]
    require(np.isfinite(code).all(), "neural3d")
    return code


def extract(decoder, code, n):
    """Query the neural field on a coarse grid, then refine the iso-surface band."""
    import trimesh
    from scipy import ndimage as nd
    from skimage.measure import marching_cubes

    def evaluate(points, output):
        return decoder.run(
            [output], {"scene_codes": code, "points": np.ascontiguousarray(points[None], np.float32)}
        )[0][0]

    def density(level, indices):
        out = np.empty(len(indices), np.float32)
        for i in range(0, len(indices), CHUNK):
            ids = indices[i : i + CHUNK]
            pos = np.stack(np.unravel_index(ids, (level,) * 3), axis=-1).astype(np.float32)
            pos = pos * (2 * RADIUS / (level - 1)) - RADIUS
            d = evaluate(pos, "density")[:, 0]
            out[i : i + len(ids)] = np.log(np.maximum(1e-7, d)) - np.log(ISO)
        require(np.isfinite(out).all(), "neural3d")
        return out

    coarse = (n + 1) // 2
    low = density(coarse, np.arange(coarse**3)).reshape((coarse,) * 3)
    band = (nd.maximum_filter(low, 3) > -0.7) & (nd.minimum_filter(low, 3) < 0.7)
    field = nd.zoom(low, n / coarse, order=1, prefilter=False)
    selection = nd.zoom(band, n / coarse, order=0, prefilter=False)
    selection[::2, ::2, ::2] = False
    ids = np.flatnonzero(selection)
    require(0 < len(ids) < 3800000, "neural3d")
    field.flat[ids] = density(n, ids)
    del low, ids, selection
    field = nd.gaussian_filter(field, sigma=0.52)
    pieces, count = nd.label(field > 0)
    require(count > 0, "neural3d")
    sizes = np.bincount(pieces.ravel())
    sizes[0] = 0
    require(sizes.max() > 0.0004 * n**3, "neural3d")
    # Preserve substantial disconnected parts (handles, feet), remove floating specks.
    field[(sizes[pieces] < sizes.max() * 0.003) & (pieces != 0)] = -0.5
    del pieces
    coords, faces, _, _ = marching_cubes(np.pad(field, 1, constant_values=-3), 0, allow_degenerate=False)
    del field
    require(64 <= len(faces) < 550000, "neural3d")
    pos = (coords - 1) * (2 * RADIUS / (n - 1)) - RADIUS
    # The encoder views the object from +X, with +Y to the right and +Z up.
    # Convert to glTF's Y-up space looking along -Z.
    mesh = trimesh.Trimesh(pos[:, [1, 2, 0]], faces, process=False)
    if mesh.volume < 0:
        mesh.invert()
    trimesh.smoothing.filter_taubin(mesh, lamb=0.46, nu=0.48, iterations=4)
    raw = mesh.vertices[:, [2, 0, 1]]
    rgb = np.concatenate([evaluate(raw[i : i + CHUNK], "color") for i in range(0, len(raw), CHUNK)])
    require(np.isfinite(rgb).all(), "neural3d")
    mesh.apply_translation(-mesh.bounds.mean(axis=0))
    mesh.apply_scale(2 / mesh.extents.max())
    return mesh, np.clip(rgb, 0, 1)


def fit_front(mesh, mask):
    """Register a single-photo neural mesh to its observed frontal silhouette.

    Only horizontal sections and frontal aspect are adjusted. The depth that the
    encoder inferred is retained, even for narrow handles and hollow profiles.
    """
    from .fusion import fit_section, unit

    h, w = mask.shape
    x, y, z = mesh.vertices.T
    u = fit_section(unit(x), unit(-y), [mask])
    aspect = np.ptp(x) / np.ptp(y)
    gain = np.clip((w / h) / aspect, 0.74, 1.35)
    mesh.vertices = np.column_stack(((u - 0.5) * np.ptp(x) * gain, y, z))
    mesh.apply_scale(2 / mesh.extents.max())


def visibility(u, v, z, normal, mask, level):
    # Orthographic vertex depth buffer. A local maximum closes gaps between samples.
    ix, iy = np.rint(u * (level - 1)).astype(int), np.rint(v * (level - 1)).astype(int)
    depthmap = np.full((level, level), -10, np.float32)
    np.maximum.at(depthmap, (iy, ix), z)
    closest = cv.dilate(depthmap, np.ones((3, 3), np.uint8))[iy, ix]
    occlusion = (closest - z) * level
    facing = np.clip((normal + 0.08) / 0.48, 0, 1) * np.clip((14 - occlusion) / 9, 0, 1)
    h, w = mask.shape
    dist = cv.distanceTransform(np.pad(mask, 1), cv.DIST_L2, 5)[1:-1, 1:-1]
    margin = dist[np.rint(v * (h - 1)).astype(int), np.rint(u * (w - 1)).astype(int)]
    facing *= np.clip(margin / max(1, 0.022 * max(h, w)), 0, 1)
    return facing


def reproject(mesh, colors, photo, mask, level, portrait=None):
    """Keep source pixels on visible faces, neural colours on occlusions and rear."""
    x, y, z = mesh.vertices.T
    u = (x - x.min()) / np.ptp(x)
    v = (y.max() - y) / np.ptp(y)
    normals = mesh.vertex_normals[:, 2]
    if portrait is not None:
        normals = np.maximum(normals, portrait3d.face_weights(mesh, u, v, portrait))
    facing = visibility(u, v, z, normals, mask, level)
    extended = surface3d.extend(photo, mask)
    observed = surface3d.sample(extended, u, v)
    from trimesh.smoothing import laplacian_calculation

    blend = facing[:, None]
    measured = surface3d.linear(observed)
    inferred = surface3d.inferred_colour(
        laplacian_calculation(mesh).tocsr(), colors, measured, facing, level, 1
    )
    rgb = surface3d.srgb(measured * blend + inferred * (1 - blend))
    # Only fully visible triangles receive original-resolution texture coordinates.
    return rgb, (extended, np.column_stack((u, v)), facing > 0.94)


def generate(image, quality="balanced", detail=True, symmetry=False, hair=0):
    require(quality in LEVELS)
    level = LEVELS[quality]
    rgb, mask = depth.crop(image, "pro")
    require(mask.shape[0] >= 32 and mask.shape[1] >= 32, "mask")
    region = portrait3d.locate(rgb, mask, hair)
    views, anchor = portrait3d.fix_views([(rgb, mask)], region)
    rgb, mask = views[0]
    code = encode(rgb, mask)
    mesh, colors = extract(session("decoder"), code, level)
    projection = tint = None
    corrected = roundware.refine(mesh, mask, level) if detail and symmetry else None
    if corrected:
        mesh, tex, tint = corrected
        colors = np.ones((len(tex), 3))
        projection = surface3d.extend(rgb, mask), tex, np.ones(len(tex), dtype=bool)
    else:
        fit_front(mesh, mask)
        colors = portrait3d.fix_unseen(mesh, colors, region, anchor)
        if detail:
            if quality == "fine" and region is None:
                detail3d.align_front(mesh, colors, (rgb, mask))
            colors, projection = reproject(mesh, colors, rgb, mask, level, region)
            if region and region.manual:
                colors = portrait3d.fix_unseen(mesh, colors, region, anchor)
    return surface3d.glb(
        mesh,
        colors,
        {
            "mode": "ai",
            "method": "TripoSR",
            "quality": quality,
            "views": 1,
            "projected": detail,
            "symmetry": bool(corrected),
            "units": "relative",
            "unseen": "inferred",
        },
        projection,
        tint,
    )
