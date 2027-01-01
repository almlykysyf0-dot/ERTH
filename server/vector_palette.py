"""Deterministic, frequency-weighted colour splitting and palette refinement."""

import heapq

import numpy as np
from scipy.spatial import cKDTree


def palette(pixels, count):
    """Keep rare highlights and lettering in the palette even on a large backdrop."""
    # Six bits per channel bound the histogram even for a noisy photograph.
    # Fit from the actual samples, including the two omitted low bits.
    r, g, b = pixels.T
    codes = ((r.astype(np.int32) >> 2) << 12) | ((g.astype(np.int32) >> 2) << 6) | (b >> 2)
    freq = np.bincount(codes)
    index = np.flatnonzero(freq)
    weights = freq[index]
    values = np.column_stack([np.bincount(codes, channel)[index] / weights for channel in (r, g, b)])
    if len(values) <= count:
        keys = np.arange(len(values))
        colors = values
    else:
        # Split the most visibly diverse box along its most variable channel.
        # Square-root weighting stops a plain background swallowing the budget.
        importance = np.sqrt(weights)
        scale = np.array([1.0, 1.14, 0.9])
        boxes = []

        def push(indices):
            sample, mass = values[indices], importance[indices]
            center = mass @ sample / mass.sum()
            variance = (mass @ ((sample - center) ** 2)) * scale**2
            channel = int(variance.argmax())
            heapq.heappush(boxes, (-float(variance[channel]), int(indices[0]), channel, center, indices))

        push(np.arange(len(values)))
        while len(boxes) < count:
            neg_score, _, channel, center, ids = heapq.heappop(boxes)
            selected = values[ids, channel] < center[channel]
            if not selected.any() or selected.all():
                push(ids)
                break
            push(ids[selected])
            push(ids[~selected])
        colors = np.stack([entry[3] for entry in boxes])
        # Refine the Voronoi cells on the histogram instead of every pixel.
        for _ in range(3):
            keys = cKDTree(colors * scale).query(values * scale)[1]
            total = np.bincount(keys, importance, len(colors))
            present = total > 0
            for j in range(3):
                sums = np.bincount(keys, values[:, j] * importance, len(colors))
                colors[present, j] = sums[present] / total[present]
        # Use the actual area for the final paint so near-white stays white.
        total = np.bincount(keys, weights, len(colors))
        for j in range(3):
            sums = np.bincount(keys, values[:, j] * weights, len(colors))
            colors[present, j] = sums[present] / total[present]
    table = np.zeros(len(freq), np.int16)
    table[index] = keys
    return table[codes], np.uint8(np.rint(colors))
