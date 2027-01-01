"""Local SVG conversion. Editable outline, colour, light and texture layers."""

from __future__ import annotations

import base64
import io
from typing import Literal

import cv2 as cv
import numpy as np
from PIL import Image
from pydantic import Field, model_validator

from .types_api import Input
from .vector_gradients import find_gradients
from .vector_palette import palette
from .vector_paths import DenseImage, isolines, outline, strokes


class Trace(Input):
    mode: Literal["realistic", "color", "ink", "exact"] = "realistic"
    colors: int = Field(512, ge=2, le=2048)
    detail: int = Field(3, ge=1, le=3)
    cutoff: int = Field(145, ge=1, le=254)
    curves: bool = True
    gradients: bool = True
    texture: bool = True

    @model_validator(mode="before")
    @classmethod
    def defaults(cls, values):
        if not isinstance(values, dict):
            return values
        # Older clients only sent "colors" to request a limited palette.
        if "mode" not in values and "colors" in values:
            return {**values, "mode": "color"}
        if values.get("mode", "realistic") != "realistic":
            return {"colors": 48, **values}
        return values

    @model_validator(mode="after")
    def check_palette(self):
        if self.colors > 96 and (
            self.mode != "realistic" or self.colors not in {128, 256, 512, 1024, 2048}
        ):
            raise ValueError("Invalid palette size")
        return self


def _base(rgb, visible, gradients, options):
    """Segment the broad shapes, independently from the final texture pass."""
    photo = options.mode == "realistic"
    count = min(options.colors, (32, 56, 80)[options.detail - 1]) if photo else options.colors
    h, w = visible.shape
    epsilon = (1.7, 1.28, 0.93)[options.detail - 1] if max(w, h) > 170 else 0.55
    # Keep the rim underneath gradient fills so antialiasing picks up the
    # neighbouring paint, including the seam between two adjacent gradients.
    mask = visible & ~cv.erode(gradients.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    if not mask.any():
        return [], np.zeros_like(rgb), 0, False
    # A complicated image can have millions of little islands. Increase only
    # the scale of the underpainting. The texture always uses the input grid.
    for attempt, sigma in enumerate((0.0, 1.7, 3.2, 6.0, 10.0)):
        if attempt:
            count = min(count, (48, 30, 20, 12)[attempt - 1])
            filtered = cv.GaussianBlur(rgb, (0, 0), sigma)
        elif min(h, w) >= 150 and count >= 12:
            filtered = cv.bilateralFilter(rgb, 5, 23 if photo else 12, 1.7)
        else:
            filtered = rgb
        values, colors = palette(filtered[mask], count)
        counts = np.bincount(values, minlength=len(colors))
        order = np.argsort(-counts)
        ids = np.full((h, w), order[0], np.int16)
        ids[mask] = values
        complexity = np.count_nonzero(ids[1:] != ids[:-1]) + np.count_nonzero(ids[:, 1:] != ids[:, :-1])
        if complexity > 365000 and attempt < 4:
            continue
        try:
            result = []
            budget = [345000]
            priority = np.argsort(order).astype(np.uint8)[ids]
            priority[gradients] = 255
            expand = np.ones((3, 3), np.uint8)
            for rank, token in enumerate(order):
                if not counts[token]:
                    continue
                color = "#%02x%02x%02x" % tuple(colors[token])
                if rank == 0:
                    commands = f"M0 0H{2 * w}V{2 * h}H0Z"
                    if not photo and not visible.all():
                        commands = outline(visible.astype(np.uint8), budget, epsilon, options.curves)
                else:
                    region = cv.compare(ids, int(token), cv.CMP_EQ)
                    # Paint an underlap only where a later colour will cover it.
                    # This eliminates light seams between neighbouring dark fills.
                    if rank + 1 < len(order):
                        future = cv.compare(priority, rank, cv.CMP_GT)
                        region |= cv.dilate(region, expand) & future
                    x, y, rw, rh = cv.boundingRect(region)
                    commands = ""
                    if (
                        not photo
                        and options.curves
                        and len(colors) == 2
                        and complexity < 50000
                        and not attempt
                    ):
                        # Recover antialiasing between the two actual logo colours.
                        # A projected mixture gives fractional foreground coverage.
                        bg = colors[order[0]].astype(np.float32)
                        axis = colors[token] - bg
                        distance = axis @ axis
                        if distance > 0:
                            crop = rgb[y : y + rh, x : x + rw].astype(np.float32)
                            mix = np.clip(((crop - bg) @ axis) * (255 / distance), 0, 255)
                            mix[~visible[y : y + rh, x : x + rw]] = 0
                            commands = isolines(mix, epsilon * 0.7, (x, y))
                    if not commands:
                        commands = outline(
                            region[y : y + rh, x : x + rw],
                            budget,
                            epsilon,
                            options.curves,
                            (x, y),
                            minimum=1 if options.detail == 3 else 5,
                        )
                if commands:
                    result.append(f'<path fill="{color}" d="{commands}"/>')
            return result, colors[ids], len(result), attempt > 0
        except DenseImage:
            continue
    raise ValueError("limit")


def _detail(rgb, base, active, options):
    """Restore fine grain, small type and highlights above the smooth paths."""
    difference = cv.absdiff(rgb, base).max(axis=2)
    threshold = (11, 6, 3)[options.detail - 1]
    # Antialiased neighbours of a high-contrast boundary can be close to the
    # palette colour yet differ substantially from the simplified shape.
    contrast = cv.morphologyEx(rgb, cv.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).max(axis=2)
    if not np.any(active & (difference > threshold)):
        return [], 0, False
    eligible = active & ((difference > threshold) | (contrast > 46))
    limit = (140000, 510000, 1620000)[options.detail - 1]
    limited = False
    if np.count_nonzero(eligible) > limit:
        # Keep the most visually significant deviations in pathological noise.
        histogram = np.bincount(difference[eligible], minlength=256)
        threshold = 255 - int(np.searchsorted(histogram[::-1].cumsum(), limit))
        # Bound total work while retaining ties in a deterministic order.
        chosen = np.flatnonzero(eligible & (difference == threshold))
        eligible &= difference > threshold
        slots = limit - np.count_nonzero(eligible)
        eligible.ravel()[chosen[np.linspace(0, len(chosen) - 1, slots, dtype=int)]] = True
        limited = True
    if not eligible.any():
        return [], 0, limited
    ids, colors = palette(rgb[eligible], options.colors)
    labels = np.full(active.shape, -1, np.int16)
    labels[eligible] = ids
    return list(strokes(labels, colors)), len(colors), limited


def _opacity(alpha, options):
    """A shared vector mask preserves holes and translucent shadows across paints."""
    h, w = alpha.shape
    low, high = int(alpha.min()), int(alpha.max())
    if low == high:
        return "", "" if high == 255 else f' opacity="{high / 255:.5f}"'
    key = "coverage"
    mask = np.uint8(alpha >= 128)
    # If intermediate alpha only comes from edge antialiasing, one curve
    # preserves it at all scales. Genuine translucency keeps a coverage mask.
    if options.curves and high == 255 and low == 0:
        mid = (alpha > 0) & (alpha < 255)
        edges = cv.morphologyEx(alpha, cv.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
        if mid.any() and np.all(edges[mid] >= 248):
            path = isolines(alpha, 0.65)
            if path:
                return (
                    f'<clipPath id="{key}"><path clip-rule="evenodd" d="{path}"/></clipPath>',
                    f' clip-path="url(#{key})"',
                )
    try:
        shape = outline(mask, [240000], 0.86, options.curves)
    except DenseImage:
        shape = ""
    definition = [
        f'<mask id="{key}" maskUnits="userSpaceOnUse" x="0" y="0" width="{2 * w}" height="{2 * h}" mask-type="luminance">'
    ]
    if shape:
        definition.append(f'<path fill="#fff" d="{shape}"/>')
    partial = (alpha > 0) & (alpha < 255) if shape else (alpha > 0)
    if partial.any():
        # Opaque gray over white yields the requested coverage on both sides
        # of the silhouette, including soft drop shadows and feathered edges.
        levels = 255
        labels = np.full(alpha.shape, -1, np.int16)
        labels[partial] = np.rint(alpha[partial].astype(float) * levels / 255)
        grays = np.repeat(np.rint(np.linspace(0, 255, levels + 1))[:, None], 3, axis=1).astype(np.uint8)
        definition.append('<g fill="none" stroke-width="2">')
        definition.extend(strokes(labels, grays))
        definition.append("</g>")
    definition.append("</mask>")
    return "".join(definition), f' mask="url(#{key})"'


def _ink(rgb, alpha, options):
    gray = cv.cvtColor(rgb, cv.COLOR_RGB2GRAY)
    # Preserve the chosen threshold at subpixel resolution.
    coverage = np.clip(127 + 2 * (options.cutoff - gray.astype(np.int16)), 0, 255).astype(np.uint8)
    coverage[alpha == 0] = 0
    if not np.any(coverage >= 128):
        raise ValueError("emptytrace")
    if options.curves:
        path = isolines(coverage, (1.35, 0.94, 0.61)[options.detail - 1])
        if path:
            return [f'<path id="ink" fill="#000" d="{path}"/>'], False
    for smoothing in (0, 0.65, 1.2, 2.4):
        field = cv.GaussianBlur(coverage, (0, 0), smoothing) if smoothing else coverage
        try:
            path = outline(
                field, [410000], (1.9, 1.35, 0.91)[options.detail - 1], options.curves, ink=True
            )
        except DenseImage:
            continue
        if path:
            return [f'<path id="ink" fill="#000" d="{path}"/>'], bool(smoothing)
    raise ValueError("emptytrace")


def _embed(image):
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    png = base64.b64encode(buf.getvalue()).decode("ascii")
    return f'<image width="{image.width}" height="{image.height}" href="data:image/png;base64,{png}"/>'


def trace(image: Image.Image, options: Trace):
    width, height = image.size
    w, h = width, height
    definitions = []
    layers = []
    attribute = blend = backing = ""
    reduced = simplified = limited = False
    gradients = shades = tones = 0
    if options.mode == "exact":
        layers.append(_embed(image))
        view = f"{width} {height}"
    else:
        cap = (900, 1600, 2560)[options.detail - 1]
        scale = min(1.0, cap / max(width, height), (3_600_000 / (width * height)) ** 0.5)
        if scale < 1:
            w, h = max(1, round(width * scale)), max(1, round(height * scale))
            image = image.resize((w, h), Image.Resampling.LANCZOS)
            reduced = True
        view = f"{2 * w} {2 * h}"
        alpha = (
            np.asarray(image.getchannel("A"))
            if "A" in image.getbands()
            else np.full((h, w), 255, np.uint8)
        )
        visible = alpha > 0
        if not visible.any():
            raise ValueError("emptytrace")
        rgb = np.array(image.convert("RGB"))
        binary = not np.any((alpha > 0) & (alpha < 255))
        if options.mode == "realistic" or not binary:
            definition, attribute = _opacity(alpha, options)
            if definition:
                definitions.append(definition)
        if options.mode == "ink":
            layers, simplified = _ink(rgb, alpha, options)
            tones = 1
        else:
            # Extend edge colours into fully transparent neighbours before
            # filtering. Hidden RGB must not darken a translucent outline.
            if not visible.all():
                border = cv.dilate(visible.astype(np.uint8), np.ones((5, 5), np.uint8))
                rgb[~visible] = 0
                outside = (border != 0) & ~visible
                if outside.any():
                    rgb[outside] = cv.dilate(rgb, np.ones((5, 5), np.uint8))[outside]
            painted = np.zeros((h, w), bool)
            ramps = []
            if options.gradients and options.detail >= 2 and options.colors >= 16:
                budget = [100000]
                for name, definition, area, x, y in find_gradients(rgb, alpha):
                    try:
                        path = outline(area, budget, 0.93, options.curves, (x, y))
                    except DenseImage:
                        break
                    if path:
                        definitions.append(definition)
                        ramps.append(f'<path fill="url(#{name})" d="{path}"/>')
                        ah, aw = area.shape
                        painted[y : y + ah, x : x + aw] |= area.astype(bool)
            base_paths, base, tones, simplified = _base(rgb, visible, painted, options)
            if base_paths and options.mode == "realistic" and options.texture and options.curves:
                # A full size matte under the filtered layer prevents a
                # half-transparent border in viewers that sample outside it.
                backing = base_paths[0]
            if base_paths:
                layers.append('<g id="shapes">' + "".join(base_paths) + "</g>")
            if ramps:
                gradients = len(ramps)
                layers.append('<g id="lighting">' + "".join(ramps) + "</g>")
            if options.mode == "realistic" and options.texture:
                lines, shades, limited = _detail(rgb, base, visible & ~painted, options)
                if lines:
                    if options.curves:
                        # Sub-pixel reconstruction at high magnification. Keep the
                        # mask outside the filter for a sharp outer silhouette.
                        definitions.append(
                            '<filter id="blend" x="-1%" y="-1%" width="102%" height="102%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="0.88" edgeMode="duplicate"/></filter>'
                        )
                        blend = ' filter="url(#blend)"'
                    layers.append(
                        '<g id="texture" fill="none" stroke-width="2">' + "".join(lines) + "</g>"
                    )
        if not layers:
            raise ValueError("emptytrace")
    if not blend:
        backing = ""
    count = sum(layer.count("<path ") for layer in layers) + int(bool(backing))
    report = dict(
        paths=count,
        gradients=gradients,
        baseColors=tones,
        textureColors=shades,
        traceWidth=w,
        traceHeight=h,
        traceOptions=options.model_dump(),
        reduced=reduced,
        simplified=simplified,
        textureLimited=limited,
    )
    defs = "<defs>" + "".join(definitions) + "</defs>" if definitions else ""
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {view}" preserveAspectRatio="none" fill-rule="evenodd" '
        f'data-paths="{count}" data-gradients="{gradients}" data-width="{w}" data-height="{h}" '
        f'data-limited="{int(limited)}" data-simplified="{int(simplified)}">'
        + defs
        + f"<g{attribute}>"
        + backing
        + f"<g{blend}>"
        + "\n".join(layers)
        + "</g></g></svg>"
    )
    return svg.encode("ascii"), report
