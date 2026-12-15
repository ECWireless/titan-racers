"""A sage step-through with a flared cane basket and enameled chain case."""

from . import _kit
from ._kit import linear
from ._shapes import loft
from ._square import bicycle, rod


def basket(bm, color):
    # The flared sides are bound with a darker strip of cane at the mouth.
    rings = [[(0.607 + x * w, y * d, z) for x, y in
              ((-1, -0.68), (-0.7, -1), (0.7, -1), (1, -0.68),
               (1, 0.68), (0.7, 1), (-0.7, 1), (-1, 0.68))]
             for w, d, z in ((0.105, 0.106, 0.732), (0.16, 0.12, 0.96), (0.16, 0.12, 0.985))]
    for inside in (False, True):
        faces = loft(bm, [r[::-1] if inside else r for r in rings],
                     lambda i, j: (0, 0), cap_start=True)
        _kit.paint(bm, linear("#a77c48"), faces)
        _kit.paint(bm, linear("#ccaa72"), faces[:8:2])
        _kit.paint(bm, linear("#745438"), faces[8:])
    # Upright stakes and the two turns of binding across the front.
    for i in (-2, -1, 1, 2):
        rod(bm, [(0.607 + 0.037 * i, -0.107, 0.733),
                 (0.607 + 0.053 * i, -0.121, 0.967)], 0.006, linear("#926e48"))
    for x, y, z in ((0.085, -0.11, 0.761), (0.109, -0.12, 0.93)):
        rod(bm, [(0.607 - x, y, z), (0.607 + x, y, z)], 0.006, linear("#715435"))
    for y in (-0.075, 0.075):
        rod(bm, [(0.53, y, 0.336), (0.602, y, 0.732), (0.354, 0, 0.796)], 0.008, _kit.STEEL)
    outline = [(-0.56, 0.3), (-0.105, 0.201), (-0.033, 0.211), (0.016, 0.274),
               (0.003, 0.346), (-0.062, 0.39), (-0.536, 0.382), (-0.576, 0.354)]
    case = loft(bm, [[(x, y, z) for x, z in outline] for y in (-0.045, -0.077)],
                lambda i, j: (0, 0), True, True)
    _kit.paint(bm, color, case)
    _kit.paint(bm, _kit.mul(color, 1.52), case[5:6])


def build():
    return bicycle("bicycle-b", linear("#92a587"), True, basket)
