"""A painted four-panel leaf with a brass knob. The wall closes the back."""

from mathutils import Vector

from . import _kit
from ._crates import board
from ._hall import part
from ._kitchen import BRASS, IVORY, field, recess, rectangle, satin
from ._shapes import tube

SIZE = (0.9, 2, 0.08)
FACE = 0.015


def build():
    wood, brass, shadow = (_kit.new_bmesh() for _ in range(3))
    lo, hi = (-0.45, FACE, 0), (0.45, 0.04, 2)
    board(shadow, lo, hi, 2, IVORY)
    board(wood, lo, hi, 2, IVORY, skip="-y +y -z")
    for a, b in ((-0.45, -0.333), (-0.045, 0.045), (0.333, 0.45)):
        field(wood, rectangle(a, b, 0, 2, FACE), IVORY, True)
    for a, b in ((-0.333, -0.045), (0.045, 0.333)):
        for z, h in ((0, 0.176), (0.842, 1.047), (1.887, 2)):
            field(wood, rectangle(a, b, z, h, FACE), IVORY)
        for z, h in ((0.176, 0.842), (1.047, 1.887)):
            recess(wood, a, b, z, h, FACE, IVORY)
    path = [Vector((0.39, y, 1)) for y in (FACE, -0.021, -0.04)]
    faces = tube(brass, path, [0.011, 0.031, 0.019], 5, cap_end=True)
    _kit.paint(brass, BRASS, faces)
    parts = [satin(wood, "Ivory paint"), part(brass, "Brass knob", _kit.coat(0.84), True)]
    return _kit.Model("panel-door", SIZE, 90, parts, shadow, 0.012)
