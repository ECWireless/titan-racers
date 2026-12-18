"""A limestone birdbath, with a ring of carved leaves under the basin."""

from math import tau

from . import _kit
from ._crockery import turn
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mul
from ._square import facet, turned

SIZE = (0.78, 0.86, 0.78)
STONE = linear("#d3cbb9")
DAMP = linear("#89897e")
WATER = 0.80
OCHRE = linear("#d5c283")
GRAY = linear("#a4afa3")


def capital(bm):
    """Cut the flutes up to a raised midrib and turn the tips outward."""
    for i in range(8):
        out = radial(tau * i / 8)
        side = UP.cross(out)
        bottom = out * 0.074 + UP * 0.547
        ridge = out * 0.14 + UP * 0.618
        tip = out * 0.185 + UP * 0.68
        for sign in (-1, 1):
            edge = out * 0.101 + side * (0.041 * sign) + UP * 0.605
            curl = out * 0.146 + side * (0.053 * sign) + UP * 0.647
            facet(bm, [bottom, edge, ridge], [DAMP, mul(STONE, 0.74), STONE], sign < 0)
            facet(bm, [ridge, edge, curl, tip],
                  [STONE, mul(STONE, 0.74), STONE, mul(STONE, 1.21)], sign < 0)


def basin(bm, pool):
    # A square set on the diagonal keeps even the corners within 120 mm
    # of the axis. Separate the bead, the undercut and the roll.
    rings = turn(bm, [
        (0, 120, 4, DAMP), (47, 120, 4, DAMP), (68, 83, 8, STONE),
        (120, 108, 8, mul(STONE, 0.89)), (193, 96, 8, STONE),
        (460, 55, 8, STONE), (520, 83, 8, mul(STONE, 1.08)),
        (547, 74, 8, mul(STONE, 0.72)), (670, 145, 8, mul(STONE, 0.81)),
        (700, 235, 12, STONE), (758, 354, 12, mul(STONE, 1.06)),
        (787, 380, 12, mul(STONE, 0.9)), (820, 362, 12, mul(STONE, 1.13)),
        (800, 325, 12, STONE),
    ], DAMP, sharp=(1, 2, 6, 7, 8, 10))
    for ring in (rings[0], rings[-1]):
        bm.faces.remove(next(f for f in ring[0].link_faces if set(f.verts) == set(ring)))
    facet(pool, [v.co for v in rings[-1]], [linear("#afcbd4")] * 12)

    # Lichen on two adjacent north-facing flats (+Y in Blender).
    for j, t, width, color in [(2, 0.69, 0.24, OCHRE), (3, 0.35, 0.31, GRAY)]:
        low, high = rings[-3], rings[-2]
        a, b = low[j].co, low[j + 1].co
        c, d = high[j].co, high[j + 1].co
        patch = []
        for x, y in ((-1, 0.38), (-0.58, 0.1), (0.49, 0.19), (1, 0.68), (-0.23, 0.96)):
            patch.append(a.lerp(c, y).lerp(b.lerp(d, y), t + width * x)
                         + radial(tau * (j + 0.5) / 12) * 0.001)
        facet(bm, patch, [mul(color, k) for k in (1, 0.83, 1, 0.91, 1.05)])


def build():
    stone, pool, leaf, shadow = (_kit.new_bmesh() for _ in range(4))
    basin(stone, pool)
    capital(stone)
    start = radial(2.4) * 0.16 + UP * (WATER + 0.001)
    axis, side = radial(0.71), radial(0.71 + tau / 4)
    tip = start + axis * 0.106 + UP * 0.002
    for sign in (-1, 1):
        edge = start + sign * side * 0.023 + axis * 0.038 + UP * 0.001
        facet(leaf, [start, edge, tip], [DAMP, OCHRE, mul(OCHRE, 1.2)], sign > 0)
    facet(leaf, [start - side * 0.003, start + side * 0.003, start - axis * 0.026], [DAMP] * 3)
    turned(shadow, [(0.104, 0), (0.06, 0.48), (0.134, 0.66),
                    (0.37, 0.77), (0.36, 0.82)], 10, [], closed=True)
    parts = [part(stone, "Carved limestone", _kit.concrete(), True),
             part(pool, "Still water", _kit.coat(0.31)),
             part(leaf, "Fallen leaf", _kit.coat(0.17))]
    return _kit.Model("birdbath-stone", SIZE, 300, parts, shadow, 0.012, cull=False)
