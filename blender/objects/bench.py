"""Twin seat planks pegged to slab legs, with the full opening below."""

from . import _kit
from ._crates import board
from ._yard import beam

NAME = "bench"
SIZE = (1.8, 0.45, 0.3)
CAP = 150
LEG = 0.1
SEAT = 0.35


def build():
    wood, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    board(shadow, (-0.9, -0.15, SEAT), (0.9, 0.15, 0.45), 0, _kit.SILVER)
    for side in (-1, 1):
        x = side * (SIZE[0] - LEG) / 2
        lo, hi = (x - LEG / 2, -0.15, 0), (x + LEG / 2, 0.15, SEAT)
        board(shadow, lo, hi, 2, _kit.SILVER, skip="-z +z")
        board(wood, lo, hi, 2, _kit.weathered(0.56, 0.76), skip="-z")
        y = side * 0.077
        beam(wood, (-0.9, y, 0.4), (0.9, y, 0.4), 0.142, 0.1,
             _kit.weathered(0.54 + side * 0.14, 1 - side * 0.09))
        for front in (-1, 1):
            # Exposed ends of the drawbore pegs through each seat joint.
            a, b = sorted((front * 0.148, front * 0.15))
            board(wood, (x - 0.015, a, 0.383), (x + 0.015, b, 0.413), 1,
                  _kit.weathered(0.23, 0.58), skip="+y" if front < 0 else "-y")
    part = _kit.Part(_kit.to_object(wood, "pegged bench", False), _kit.timber())
    return _kit.Model(NAME, SIZE, CAP, [part], shadow, 0.12, cull=False)
