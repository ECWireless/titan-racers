"""A roadster with rolled mudguards and a steel carrier."""

from mathutils import Vector

from . import _kit
from ._shapes import tube
from ._square import CHROME, bicycle, rod


def carrier(bm, color):
    for y in (-0.077, 0.077):
        rod(bm, [(-0.53, y * 0.72, 0.336), (-0.7, y, 0.736), (-0.304, y, 0.736),
                 (-0.217, 0, 0.745)], 0.011, _kit.STEEL)
    for x in (-0.695, -0.442):
        rod(bm, [(x, -0.077, 0.736), (x, 0.077, 0.736)], 0.009, CHROME)
    gear = tube(bm, [Vector((-0.081, y, 0.289)) for y in (-0.075, -0.057)],
                0.091, 8, True, True)
    _kit.paint(bm, _kit.STEEL, gear)
    _kit.paint(bm, CHROME, gear[:8])
    for sign in (-1, 1):
        rod(bm, [(-0.53, -0.061, 0.336 + sign * 0.033),
                 (-0.081, -0.061, 0.289 + sign * 0.087)], 0.008, _kit.STEEL)


def build():
    return bicycle("bicycle-a", _kit.linear("#50758b"), False, carrier)
