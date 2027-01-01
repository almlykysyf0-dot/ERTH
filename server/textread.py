"""Local OCR preparation and reliable, selectable text. No language model rewrites the output."""

import re
import unicodedata as ud

import cv2 as cv
import numpy as np

# Only strip invisible layout controls inserted around bidirectional runs.
_CONTROLS = re.compile("[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
_ARABIC = re.compile("[\u0621-\u063a\u0641-\u064a\u066e-\u06d3]")
_LATIN = re.compile("[a-zA-Z\u00c0-\u024f]")
_ALONE = {"a", "A", "I", "x", "X", "و", "ف", "ب", "ل"}
_SYMBOLS = {"&", "+", "×", "=", "%", "٪", "−"}


def prepare(path, target):
    """Extra contrast for screens, bright annotations and small print. Keep the source file intact."""
    gray = cv.imdecode(np.fromfile(path, dtype=np.uint8), cv.IMREAD_GRAYSCALE)
    if gray is None:
        raise ValueError("unreadable")
    h, w = gray.shape
    preview = gray[:: max(1, h // 300), :: max(1, w // 300)]
    mid = float(np.median(preview))
    if mid < 90:
        gray = 255 - gray
    elif mid > 195 and path.suffix.lower() == ".png":
        # On light pages, saturated scanner guides and thin coloured borders
        # are poor text candidates. Preserve dark ink and low-contrast print.
        rgb = cv.imdecode(np.fromfile(path, dtype=np.uint8), cv.IMREAD_COLOR)
        if rgb is not None:
            peak = np.max(rgb, axis=2)
            colour = (peak > 205) & (peak - gray > 36) & (gray > 115)
            if np.mean(colour) > 0.001:
                gray = np.where((peak > 190) & (gray > 115), peak, gray)
            del rgb, peak, colour
    # Compact phone captures benefit from additional sampling. Keep the transform
    # linear so every returned rectangle can be mapped back to the original.
    scale = min(3.0, 2100 / max(h, w))
    if scale > 1.1:
        gray = cv.resize(gray, None, fx=scale, fy=scale, interpolation=cv.INTER_LANCZOS4)
    cv.imencode(".png", gray, [cv.IMWRITE_PNG_COMPRESSION, 1])[1].tofile(target)
    return w, h, gray.shape[1], gray.shape[0]


def _analyse(raw, width, height):
    word = _CONTROLS.sub("", raw["word"]).strip()
    if not word or len(word) > 130 or not 0 <= raw["confidence"] <= 100:
        return None
    if any(ud.category(ch).startswith("C") for ch in word):
        return None
    b = raw["box"]
    w, h = b["x1"] - b["x0"], b["y1"] - b["y0"]
    if not (0 <= b["x0"] < b["x1"] <= width and 0 <= b["y0"] < b["y1"] <= height) or min(w, h) < 3:
        return None
    arabic = len(_ARABIC.findall(word))
    latin = len(_LATIN.findall(word))
    digits = sum(ch.isdecimal() for ch in word)
    meaningful = arabic + latin + digits
    symbol = word in _SYMBOLS
    if not symbol:
        if not meaningful or (arabic and latin) or re.search(r"(.)\1{4}", word) and not digits:
            return None
        # Geometric rejection removes ornamental rules mistaken for strings or isolated glyphs.
        if not 0.075 < w / (h * meaningful) < 2.05:
            return None
        if sum(ud.category(ch)[0] in "PS" for ch in word) > max(2, meaningful * 0.5):
            return None
        if meaningful == 1 and not digits and word.strip(".,،:") not in _ALONE:
            return None
    return (word, meaningful, h, raw["confidence"], b, symbol)


def clean(lines, width, height, scan_w, scan_h):
    """Require evidence on each line and word. Derive copy-all text solely from accepted boxes."""
    accepted = []
    seen = set()
    for line in lines:
        words = [v for raw in line if (v := _analyse(raw, scan_w, scan_h))]
        anchors = [w for w in words if w[1] >= 2 and w[3] >= 82]
        if not anchors:
            continue
        # Isolated short glyphs in frames and logos often receive high confidence.
        if len(anchors) == 1:
            w = anchors[0]
            if w[3] < 87 or w[1] < 3 and (w[3] < 94 or len(line) > 1):
                continue
        evidence = sum(v[1] for v in anchors)
        if evidence < 0.43 * sum(max(len(_CONTROLS.sub("", raw["word"])), 1) for raw in line):
            continue
        height_ref = float(np.median([w[2] for w in anchors]))
        out = []
        for j, (s, n, h, c, b, symbol) in enumerate(words):
            if symbol:
                if not (0 < j < len(words) - 1 and len(anchors) > 1 and c >= 85):
                    continue
            elif n == 1:
                if c < 88 or len(anchors) < 2:
                    continue
            elif c < 82:
                continue
            if not 0.28 <= h / height_ref <= 2.35:
                continue
            box = {
                k: round(a * (height / scan_h if k[0] == "y" else width / scan_w), 2)
                for k, a in b.items()
            }
            fingerprint = tuple(box[k] for k in ("x0", "y0", "x1", "y1"))
            if fingerprint in seen:
                continue
            seen.add(fingerprint)
            out.append({"word": s, "box": box, "confidence": c})
        if not out:
            continue
        # Tesseract supplies logical bidi runs. For unidirectional lines restore
        # visual reading order even when punctuation changed the inferred direction.
        letters = "".join(o["word"] for o in out)
        rtl = bool(_ARABIC.search(letters))
        if not rtl or not _LATIN.search(letters) and not any(c.isdigit() for c in letters):
            out.sort(key=lambda o: o["box"]["x0"], reverse=rtl)
        accepted.append(out)
    result = []
    chunks = []
    for i, line in enumerate(accepted):
        line = line[: 2500 - len(result)]
        if not line:
            break
        chunks.append(" ".join(o["word"] for o in line))
        result.extend({**o, "line": i} for o in line)
    confidence = round(sum(o["confidence"] for o in result) / max(len(result), 1), 1)
    return {"text": "\n".join(chunks), "words": result, "confidence": confidence}
