"""Design an original teaching mesh by revolving a fluted profile. No scan data."""

from math import cos, sin, tau
from pathlib import Path

n = 96
p = [(0.001, -1.2), (0.47, -1.2), (0.51, -1.16), (0.51, -1.1), (0.47, -1.06), (0.5, -1.02)]
p += [(0.5 + 0.46 * sin(i / 30 * 2.7), -1.02 + i * 0.055) for i in range(1, 31)]
p += [
    (0.69, 0.65),
    (0.69, 0.68),
    (0.63, 0.71),
    (0.5, 0.76),
    (0.39, 0.83),
    (0.35, 0.91),
    (0.33, 1.12),
    (0.41, 1.15),
    (0.45, 1.18),
    (0.45, 1.24),
    (0.4, 1.26),
    (0.31, 1.23),
    (0.29, 1.15),
    (0.25, 0.7),
    (0.001, 0.6),
]
with (Path(__file__).resolve().parents[1] / "web/public/media/vessel.obj").open("w") as f:
    f.write("# ERTH teaching model\n")
    for j, (r, y) in enumerate(p):
        for i in range(n):
            a = i * tau / n
            s = r * (1 + 0.029 * cos(24 * a) if 6 <= j < 32 else 1)
            f.write(f"v {s * cos(a):.5f} {y:.5f} {s * sin(a):.5f}\n")
    for j in range(len(p) - 1):
        for i in range(n):
            a, b = j * n + i + 1, j * n + (i + 1) % n + 1
            f.write(f"f {a} {a + n} {b}\nf {b} {a + n} {b + n}\n")
