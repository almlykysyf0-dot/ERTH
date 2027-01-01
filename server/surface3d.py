"""Colour management, image projection and self-contained binary glTF surfaces."""

import json
import struct

import cv2 as cv
import numpy as np


def _fringe(rgb, mask, interior):
    """Reject only rim pixels consistent with a mix of local object and backdrop.

    A binary cut may still include several partly matted pixels. Extending them
    to fill the UV gutter paints a much wider line at grazing angles. Require
    both reference colours and a monotonic transition toward the outside.
    """
    radius = int(np.clip(round(min(mask.shape) * 0.005), 2, 5))
    core = cv.erode(
        mask,
        np.ones((2 * radius + 1,) * 2, np.uint8),
        borderType=cv.BORDER_CONSTANT,
        borderValue=0,
    )
    rim = (interior != 0) & (core == 0)
    if not rim.any() or not core.any() or mask.all():
        return
    window = (2 * radius + 3,) * 2

    def local(selection):
        def total(data):
            return cv.boxFilter(data, cv.CV_32F, window, normalize=False, borderType=cv.BORDER_CONSTANT)[
                rim
            ]

        count = total(selection)
        avg = total(rgb * selection[..., None]) / np.maximum(count, 1)[:, None]
        return count, avg

    inside, fg = local(core)
    outside, bg = local(1 - mask)
    shift = bg - fg
    distance2 = np.sum(shift**2, axis=1)
    mixed = rgb[rim] - fg
    fraction = np.sum(mixed * shift, axis=1) / np.maximum(distance2, 1)
    residual = np.linalg.norm(mixed - fraction[:, None] * shift, axis=1)
    spill = (inside >= 3) & (outside >= 3) & (distance2 > 80**2)
    spill &= (fraction > 0.18) & (fraction < 0.98) & (residual < 19)
    # A genuine painted stripe or highlight can also lie on the colour line.
    # Keep it unless there is a stronger mix in a neighbouring outer pixel.
    if not spill.any():
        return
    y, x = (axis[spill] for axis in np.nonzero(rim))
    distance = cv.distanceTransform(np.pad(mask, 1), cv.DIST_L2, 5)[1:-1, 1:-1]
    stronger = np.zeros(len(y), bool)
    reference, vector = fg[spill], shift[spill]
    threshold = (fraction[spill] + 0.05) * distance2[spill]
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        oy, ox = y + dy, x + dx
        toward_edge = (mask[oy, ox] != 0) & (distance[oy, ox] < distance[y, x])
        stronger |= toward_edge & (np.sum((rgb[oy, ox] - reference) * vector, axis=1) > threshold)
    interior[y[stronger], x[stronger]] = 0


def extend(rgb, mask):
    """Fill transparent texels with the closest interior colour to avoid white seams."""
    # Masks are cropped tightly. A crop boundary is another silhouette edge,
    # not an opaque continuation of the object beyond the source photograph.
    interior = cv.erode(mask, np.ones((3, 3), np.uint8), borderType=cv.BORDER_CONSTANT, borderValue=0)
    # Keep the colours of narrow components that have no eroded core of their
    # own. Replacing these with the nearest broad surface would recolour legs.
    narrow = (mask != 0) & (cv.dilate(interior, np.ones((5, 5), np.uint8)) == 0)
    _fringe(rgb, mask, interior)
    interior[narrow] = 1
    _, labels = cv.distanceTransformWithLabels(
        1 - interior, cv.DIST_L2, 5, labelType=cv.DIST_LABEL_PIXEL
    )
    return rgb[interior != 0][labels - 1]


def sample(photo, u, v):
    """Bilinear RGB sampling in normalized top-left image coordinates."""
    h, w = photo.shape[:2]
    x, y = np.clip(u, 0, 1) * (w - 1), np.clip(v, 0, 1) * (h - 1)
    i, j = x.astype(int), y.astype(int)
    r, b = np.minimum(i + 1, w - 1), np.minimum(j + 1, h - 1)
    dx, dy = (x - i)[:, None], (y - j)[:, None]
    return (
        (1 - dy) * ((1 - dx) * photo[j, i] + dx * photo[j, r])
        + dy * ((1 - dx) * photo[b, i] + dx * photo[b, r])
    ) / 255.0


def linear(rgb):
    c = np.clip(rgb, 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def srgb(light):
    c = np.clip(light, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def inferred_colour(lap, prediction, measured, strength, level, cameras):
    """Limit unsupported colour changes near the photographed surface.

    Propagate the first two colour moments along mesh edges. Never borrow from
    a nearby but disconnected piece, e.g. across a handle. A textured border
    admits greater variation than a uniform one. Preserve the prediction on
    distant, unseen surfaces, particularly when cameras are missing.
    """
    reliable = strength >= 0.18
    unseen = np.flatnonzero(~reliable)
    if not reliable.any():
        return linear(prediction)
    stats = np.zeros((len(strength), 7), np.float32)
    photo = srgb(measured[reliable])
    stats[reliable, :3] = photo
    stats[reliable, 3:6] = photo**2
    stats[reliable, 6] = 1
    # A complete turn gives us evidence on every side of the top and base.
    # With missing angles do not carry the front colour far around the back.
    reach = max(6, round(level * (0.45 if cameras == 4 else 0.06 * cameras)))
    steps = np.where(reliable, 0, reach)
    if len(unseen):
        graph = lap[unseen].astype(np.float32)
        for step in range(1, reach + 1):
            values = graph.dot(stats)
            valid = values[:, 6] > 0
            arrived = valid & (stats[unseen, 6] == 0)
            if not arrived.any():
                break
            steps[unseen[arrived]] = step
            # Pin measured samples. Relax previous rings while extending the
            # frontier, avoiding a hard cut between nearest-source regions.
            stats[unseen] = values / np.maximum(values[:, 6:], 1e-6)
    mean = stats[:, :3]
    sigma = np.sqrt(np.maximum(0, stats[:, 3:6] - mean**2))
    delta = prediction - mean
    # Constrain a single vector, not its channels independently, to keep hue.
    error = (np.abs(delta) / (0.065 + 2.1 * sigma)).max(axis=1)
    outlier = np.clip((error - 1) / 2, 0, 1)
    proximity = np.clip((reach - steps) / (0.36 * reach), 0, 1)
    correction = proximity * outlier * (1 - 0.6 / np.maximum(1, error))
    return linear(prediction - delta * correction[:, None])


def match_lighting(photos, samples, weights):
    """Estimate small exposure differences using reliable overlaps between views.

    Skip zones with dissimilar chromaticity, deep shadows and specular reflections.
    The front camera anchors a regularized log-exposure fit. A scalar per photo
    retains hue and a soft highlight shoulder limits clipping.
    """
    count = len(photos)
    luma = np.array([0.2126, 0.7152, 0.0722])
    lights = np.stack([linear(rgb) for rgb in samples])
    luminance = lights @ luma
    chroma = lights / np.maximum(0.005, lights.sum(2))[..., None]
    terms = []
    offsets = []
    for i in range(count):
        j = (i + 1) % 4
        if j >= count:
            continue
        shared = (weights[i] > 0.10) & (weights[j] > 0.10)
        if shared.sum() < 64:
            continue
        mask = shared & (np.max(np.abs(chroma[i] - chroma[j]), axis=1) < 0.07)
        mask &= (np.minimum(luminance[i], luminance[j]) > 0.014) & (
            np.maximum(luminance[i], luminance[j]) < 0.87
        )
        if mask.sum() < max(48, shared.sum() * 0.24):
            continue
        delta = np.log(luminance[i, mask]) - np.log(luminance[j, mask])
        offset = np.median(delta)
        # Large shifts or locally inconsistent lighting often indicate different
        # materials on adjacent faces. Do not force them to the same colour.
        if abs(offset) > 0.65 or np.median(abs(delta - offset)) > 0.24:
            continue
        row = np.zeros(count)
        row[j], row[i] = 1, -1
        terms.append(row[1:])
        offsets.append(offset)
    if not terms:
        return photos, lights
    matrix = np.array(terms)
    gains = np.linalg.solve(matrix.T @ matrix + 0.18 * np.eye(count - 1), matrix.T @ offsets)
    lut = np.arange(256, dtype=float) / 255
    result = list(photos)
    for i, gain in enumerate(gains, 1):
        if abs(gain) < 0.035:
            continue
        multiplier = np.exp(np.clip(gain, -0.34, 0.34))
        base = linear(lut)
        corrected = base * multiplier
        if multiplier > 1:
            knee = 0.78
            highlight = np.maximum(0, corrected - knee)
            corrected = np.minimum(corrected, knee) + highlight / (1 + highlight / (1 - knee))
        curve = np.uint8(np.rint(255 * srgb(corrected)))
        result[i] = cv.LUT(photos[i], curve)
        lights[i] = linear(np.interp(samples[i], lut, curve) / 255.0)
    return result, lights


def seam_colours(indices, marked, photo, tex, colour):
    """Constrain both vertex copies on a UV cut to the same linear-light value."""
    textured = np.zeros(len(tex), dtype=bool)
    textured[indices[marked]] = True
    plain = np.zeros_like(textured)
    plain[indices[~marked]] = True
    boundary = textured & plain
    factors = np.ones_like(colour)
    if np.any(boundary):
        u, v = tex[boundary].T
        pixel = linear(sample(photo, u, v))
        # A glTF vertex tint can only darken the texel. Bound the attenuation
        # near high-frequency detail and smooth the transition one ring inward.
        factor = np.clip(colour[boundary] / np.maximum(pixel, 1e-5), 0.78, 1.0)
        factors[boundary] = factor
        delta = np.zeros_like(colour)
        delta[boundary] = pixel * factor - colour[boundary]
        colour[boundary] += delta[boundary]
        faces = indices[~marked]
        adjacent = faces[boundary[faces].any(axis=1)]
        if len(adjacent):
            # Keep the free side continuous using a small, area-local correction.
            ids = np.unique(adjacent)
            ids = ids[~boundary[ids]]
            if len(ids):
                shift = np.zeros_like(colour)
                count = np.zeros(len(tex))
                for k in range(3):
                    a = adjacent[:, k]
                    for j in ((k + 1) % 3, (k + 2) % 3):
                        b = adjacent[:, j]
                        mask = (~boundary[a]) & boundary[b]
                        np.add.at(shift, a[mask], delta[b[mask]])
                        np.add.at(count, a[mask], 1)
                colour[ids] = np.clip(
                    colour[ids] + 0.18 * shift[ids] / np.maximum(1, count[ids, None]), 0, 1
                )
    return factors


def glb(mesh, rgb, meta, projection=None, tint=None):
    """Write one indexed primitive with float linear RGB and optional embedded sRGB photo.

    Vertices are shared except where a visible face touches the UV boundary.
    Normals are computed on the welded geometry so those seams do not split shading.
    """
    vertices, normals = np.asarray(mesh.vertices), np.asarray(mesh.vertex_normals)
    indices = np.asarray(mesh.faces)
    color = linear(rgb)
    material = {"metallicFactor": 0, "roughnessFactor": 0.81}
    views, accessors, binary = [], [], bytearray()
    attrs = {}
    primitive = {"attributes": attrs, "material": 0}
    doc = {
        "asset": {"version": "2.0", "generator": "ERTH"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "extras": meta}],
        "meshes": [{"primitives": [primitive]}],
        "bufferViews": views,
        "accessors": accessors,
        "materials": [{"pbrMetallicRoughness": material}],
    }

    def append(data):
        views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(data)})
        binary.extend(data)
        binary.extend(bytes(-len(binary) % 4))
        return len(views) - 1

    def attribute(name, array):
        a = np.asarray(array, dtype="<f4")
        acc = {
            "bufferView": append(a.tobytes()),
            "componentType": 5126,
            "count": len(a),
            "type": "VEC" + str(a.shape[1]),
        }
        if name == "POSITION":
            acc.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        attrs[name] = len(accessors)
        accessors.append(acc)

    if projection is not None:
        photo, tex, visible = projection
        regions = visible[indices]
        marked = (regions[:, 0] != 0) & np.all(regions == regions[:, :1], axis=1)
        if np.any(marked):
            h, w = photo.shape[:2]
            # The reserve of white texels keeps generated colours on unobserved faces.
            atlas = cv.copyMakeBorder(photo, 4, 4, 4, 4, cv.BORDER_REPLICATE)
            atlas = cv.copyMakeBorder(atlas, 0, 64, 0, 0, cv.BORDER_CONSTANT, value=(255, 255, 255))
            _, png = cv.imencode(
                ".png", cv.cvtColor(atlas, cv.COLOR_RGB2BGR), [cv.IMWRITE_PNG_COMPRESSION, 3]
            )
            doc["images"] = [{"bufferView": append(png.tobytes()), "mimeType": "image/png"}]
            doc["textures"] = [{"source": 0, "sampler": 0}]
            doc["samplers"] = [{"wrapS": 33071, "wrapT": 33071, "minFilter": 9987, "magFilter": 9729}]
            material["baseColorTexture"] = {"index": 0}
            if tint is None:
                factors = seam_colours(indices, marked, photo, tex, color)
            # Split only UV seams and discard unused vertex copies.
            packed = indices + marked[:, None].astype(np.int64) * len(vertices)
            keys, inverse = np.unique(packed.ravel(), return_inverse=True)
            indices = inverse.reshape((-1, 3))
            ids, front = keys % len(vertices), keys >= len(vertices)
            vertices, normals, color = vertices[ids], normals[ids], color[ids]
            color[front] = factors[ids[front]] if tint is None else tint[ids[front], None]
            uv = np.full((len(ids), 2), [0.5, (h + 40) / (h + 72)])
            uv[front] = (np.clip(tex[ids[front]], 0, 1) * [w - 1, h - 1] + 4.5) / [w + 8, h + 72]
            attribute("TEXCOORD_0", uv)

    attribute("POSITION", vertices)
    attribute("NORMAL", normals)
    attribute("COLOR_0", color)
    primitive["indices"] = len(accessors)
    accessors.append(
        {
            "bufferView": append(np.asarray(indices, dtype="<u4").tobytes()),
            "componentType": 5125,
            "count": int(indices.size),
            "type": "SCALAR",
        }
    )
    doc["buffers"] = [{"byteLength": len(binary)}]
    header = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    return b"".join(
        [
            struct.pack("<4sIIII", b"glTF", 2, 28 + len(header) + len(binary), len(header), 0x4E4F534A),
            header,
            struct.pack("<I4s", len(binary), b"BIN\0"),
            binary,
        ]
    )
