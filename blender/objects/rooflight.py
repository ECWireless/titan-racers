"""Hipped workshop lantern with six lights along the ridge, one re-glazed."""

from . import _kit
from ._hall import part
from ._kit import coat, linear, mul, new_bmesh
from ._play import beam
from ._roofs import EDGE, FELT, IRON, TAR, ZINC, box, panel

SIZE = (2.4, 0.45, 1.2)
CURB = 0.195
RIDGE = 0.426
PANE = linear("#2c424d")


def build():
    felt, steel, glass, shadow = (new_bmesh() for _ in range(4))
    box(felt, (-1.19, 1.19), (-0.59, 0.59), (0, CURB), TAR, "frblt")
    box(shadow, (-1.2, 1.2), (-0.6, 0.6), (0, CURB), TAR, "frbl")
    box(steel, (-1.2, 1.2), (-0.6, 0.6), (0.17, 0.209), IRON)
    # A separate lip on each edge keeps the narrow visible rim after the cut.
    for s in (-1, 1):
        x, y = s * 1.158, s * 0.558
        box(steel, (-1.179, 1.179), (y - 0.021, y + 0.021), (0.209, 0.23), ZINC, "frblt")
        box(steel, (x - 0.021, x + 0.021), (-0.537, 0.537), (0.209, 0.23), ZINC, "rlt")
    beam(steel, (-0.66, 0, RIDGE), (0.66, 0, RIDGE), 0.063, 0.048, EDGE)
    for s in (-1, 1):
        def slope(x, y, z):
            return s * x, s * y, z

        left, right = slope(-1.15, -0.55, 0.222), slope(1.15, -0.55, 0.222)
        a, b = slope(-0.62, 0, RIDGE), slope(0.62, 0, RIDGE)
        tip = slope(-1.15, 0.55, 0.222)
        foot = [slope(x, y, CURB) for x, y in ((-1.2, -0.6), (1.2, -0.6), (-1.2, 0.6))]
        panel(shadow, [foot[0], foot[1], b, a], PANE)
        panel(shadow, [foot[2], foot[0], a], PANE)
        panel(glass, [tip, left, a], mul(PANE, 0.81))
        for p, q in ((left, a), (right, b)):
            beam(steel, p, q, 0.048, 0.041, EDGE)
        cuts = (-0.62, -0.204, 0.204, 0.62)
        for x in cuts:
            beam(steel, slope(x, -0.566, 0.224), slope(x, 0, RIDGE), 0.036, 0.034, ZINC)
        # Triangular corners and the three main panes on either flank.
        for i, (x, xx) in enumerate(zip(cuts, cuts[1:])):
            color = linear("#47646c") if (s, i) == (1, 2) else mul(PANE, 1.09 - 0.11 * i)
            panel(glass, [slope(x, -0.55, 0.222), slope(xx, -0.55, 0.222),
                          slope(xx, 0, RIDGE), slope(x, 0, RIDGE)], color)
        panel(glass, [left, slope(-0.62, -0.55, 0.222), a], PANE)
        panel(glass, [slope(0.62, -0.55, 0.222), right, b], PANE)
    return _kit.Model("rooflight", SIZE, 220, [
        part(felt, "felt curb", FELT), part(steel, "flashing and bars", coat(0.46)),
        part(glass, "lantern", coat(0.77)),
    ], shadow, 0.17)
