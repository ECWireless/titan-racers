"""A pair of box cushions over a hemmed, floor-length skirt."""

from . import _kit
from ._crates import board
from ._hall import part
from ._kit import mul
from ._living import BRICK, SLATE, padding, pillow, throw

SIZE = (2.4, 0.85, 1.15)
SEAT = 0.45
ARM = 0.621


def build():
    body, pads, wool, shadow = (_kit.new_bmesh() for _ in range(4))
    padding(body, 0, 0, 2.4, 1.15,
            [(0, 0.004, 0.46), (0.027, 0, 0.9), (0.033, 0.002, 0.6),
             (0.039, 0, 1), (0.258, 0.004, 0.88), (0.283, 0.015, 0.54)], SLATE, 0.017)
    padding(body, 0, 0.425, 2.4, 0.3,
            [(0.28, 0.003, 0.56), (0.71, 0, 0.89), (0.798, 0.029, 1)], SLATE)
    board(shadow, (-1.2, -0.575, 0), (1.2, 0.575, SEAT), 0, SLATE)
    board(shadow, (-1.2, 0.075, SEAT), (1.2, 0.575, 0.85), 0, SLATE)
    for side in (-1, 1):
        x = side * 1.087
        padding(body, x, -0.13, 0.226, 0.86,
                [(0.275, 0.006, 0.68), (0.536, 0, 0.96), (0.576, 0.006, 1),
                 (0.606, 0.026, 1.15), (ARM, 0.063, 1.21)], SLATE, 0.021)
        board(shadow, (x - 0.113, -0.56, SEAT), (x + 0.113, 0.075, ARM), 0, SLATE)
        tone = mul(SLATE, 1 + side * 0.045)
        padding(pads, side * 0.49, -0.185, 0.976, 0.78,
                [(0.278, 0.019, 0.6), (0.303, 0.002, 0.93), (0.393, 0, 1.06),
                 (0.407, 0.003, 0.81), (0.415, 0.004, 1.32), (0.438, 0.028, 1.07),
                 (SEAT, 0.078, 1.04)], tone, 0.022)
        padding(pads, side * 0.507, 0.207, 1.006, 0.288,
                [(0.435, 0.021, 0.65), (0.495, 0, 0.89), (0.749, 0.001, 1.09),
                 (0.818, 0.027, 1.16), (0.85, 0.075, 1.07)], tone, 0.042, 0.23)
    pillow(wool, -0.741, -0.035, BRICK, 0.18)
    throw(wool, 1.085, 0.21, [(-0.087, 0.639), (-0.43, 0.639), (-0.537, 0.632),
          (-0.569, 0.58), (-0.569, 0.406), (-0.569, 0.395), (-0.569, 0.379),
          (-0.569, 0.346), (-0.569, 0.316)], 11, SLATE)
    parts = [part(body, "Skirt and arms", _kit.cloth(_kit.CLOTH_BURLAP), 60),
             part(pads, "Seat and back", _kit.cloth(_kit.CLOTH_BURLAP), True),
             part(wool, "Throw and pillow", _kit.cloth(_kit.CLOTH_BURLAP), 65)]
    return _kit.Model("sofa", SIZE, 900, parts, shadow, 0.002)
