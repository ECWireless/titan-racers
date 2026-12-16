"""A low club chair. The leather wears pale along the rolled edges."""

from mathutils import Vector

from . import _kit
from ._crates import board
from ._hall import part
from ._kit import linear, mul
from ._living import DARK, MUSTARD, padding, pillow, throw
from ._square import turned

SIZE = (0.9, 0.85, 0.9)
LEATHER = linear("#80665b")
FOOT = 0.042


def build():
    hide, wool, feet, shadow = (_kit.new_bmesh() for _ in range(4))
    for x in (-0.38, 0.38):
        for y in (-0.38, 0.38):
            turned(feet, [(0.025, 0), (0.036, 0.015), (0.03, FOOT)], 6,
                   [mul(DARK, 0.82), DARK], Vector((x, y, 0)))
    padding(hide, 0, 0, 0.9, 0.9, [(FOOT, 0.021, 0.49), (0.075, 0.002, 0.85),
            (0.227, 0, 1), (0.279, 0.013, 0.7)], LEATHER, 0.022, underside=True)
    padding(hide, 0, 0.278, 0.9, 0.275, [(0.27, 0.009, 0.64), (0.511, 0, 0.93),
            (0.746, 0.006, 1.04), (0.8, 0.027, 1.26), (0.828, 0.076, 1.17)],
            LEATHER, 0.038, 0.078)
    for side in (-1, 1):
        x = 0.364 * side
        padding(hide, x, -0.107, 0.172, 0.686,
                [(0.261, 0.008, 0.73), (0.477, 0.008, 1), (0.513, 0, 1.11),
                 (0.561, 0, 1.33), (0.612, 0.018, 1.68), (0.64, 0.051, 1.81)],
                LEATHER, 0.025)
        board(shadow, (x - 0.086, -0.45, 0.45), (x + 0.086, 0.15, 0.64), 0, DARK)
    padding(hide, 0, -0.137, 0.563, 0.626,
            [(0.273, 0.016, 0.67), (0.301, 0, 1), (0.389, 0, 1.21),
             (0.404, 0.003, 0.9), (0.415, 0.006, 1.86), (0.439, 0.036, 1.56),
             (0.45, 0.079, 1.21)], LEATHER, 0.016)
    pillow(wool, -0.066, 0.049, MUSTARD, -0.17)
    throw(wool, 0.242, 0.278, [(0.398, 0.837), (0.25, 0.839), (0.192, 0.818),
          (0.161, 0.769), (0.143, 0.703), (0.139, 0.689), (0.128, 0.651)],
          9, linear("#bba780"))
    board(shadow, (-0.45, -0.45, FOOT), (0.45, 0.45, 0.45), 0, DARK)
    board(shadow, (-0.45, 0.15, 0.45), (0.45, 0.45, 0.85), 0, DARK)
    parts = [part(hide, "Leather", _kit.coat(0.23), 65),
             part(feet, "Turned feet", _kit.coat(0.29), 63),
             part(wool, "Throw and pillow", _kit.cloth(_kit.CLOTH_BURLAP), 65)]
    return _kit.Model("armchair", SIZE, 700, parts, shadow, 0.0013)
