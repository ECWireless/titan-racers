"""A stopped rocker with turned grips and iron cheeks on the pivot."""

import math

from mathutils import Matrix, Vector

from . import _kit
from ._crates import board
from ._shapes import tube
from ._yard import IRON, NEW, beam

NAME = "seesaw"
SIZE = (0.5, 1.15, 3.1)
CAP = 350
PITCH = math.radians(14)
PIVOT = 0.5
GRIP = 0.77


def build():
    wood, iron, shadow = (_kit.new_bmesh() for _ in range(3))
    beam(wood, (0, -1.5, 0), (0, 1.5, 0), 0.24, 0.10, _kit.weathered(0.43))
    board(shadow, (-0.12, -1.5, -0.05), (0.12, 1.5, 0.05), 1, _kit.SILVER)
    for side in (-1, 1):
        y = side * GRIP
        for bm in (wood, shadow):
            board(bm, (-0.035, y - 0.035, 0.05), (0.035, y + 0.035, 0.345),
                  2, _kit.weathered(0.48, 0.82), skip="-z")
        board(shadow, (-0.22, y - 0.023, 0.32), (0.22, y + 0.023, 0.37),
              0, _kit.SILVER, skip="-x +x")
        handle = tube(wood, [Vector((x, y, 0.345)) for x in (-0.22, -0.19, 0.19, 0.22)],
                      [0.029, 0.022, 0.022, 0.029], 8, True, True)
        _kit.paint(wood, NEW if side < 0 else _kit.weathered(0.32), handle)
        board(iron, (-0.04, y - 0.04, 0.05), (0.04, y + 0.04, 0.098), 2, IRON, skip="-z")
    for bm in (wood, iron, shadow):
        bm.transform(Matrix.Translation((0, 0, PIVOT)) @ Matrix.Rotation(PITCH, 4, "X"))

    for bm in (wood, shadow):
        board(bm, (-0.15, -0.10, 0), (0.15, 0.10, 0.45), 2,
              _kit.weathered(0.62, 0.76), skip="-z")
    for side in (-1, 1):
        a, b = sorted((side * 0.15, side * 0.159))
        board(iron, (a, -0.062, 0.358), (b, 0.062, 0.555), 2, IRON)
        axle = tube(iron, [Vector((x * side, 0, PIVOT)) for x in (0.12, 0.15)], 0.026, 8)
        _kit.paint(iron, IRON, axle)
        for z, radius in ((PIVOT, 0.037), (0.389, 0.015)):
            bolt = tube(iron, [Vector((x * side, 0, z)) for x in (0.158, 0.17)],
                        radius, 6, cap_end=True)
            _kit.paint(iron, _kit.linear("#777973"), bolt)
    parts = [_kit.Part(_kit.to_object(wood, "rocker", False), _kit.timber()),
             _kit.Part(_kit.to_object(iron, "pivot and sockets", False), _kit.coat(0.41))]
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.13, cull=False)
