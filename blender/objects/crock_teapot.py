"""Brown earthenware teapot with a lift-off lid and a turned finial."""

from mathutils import Vector

from . import _kit, _shapes
from ._crockery import CLAY, loop, turn, ware

SIZE = (0.18, 0.16, 0.18)
TEA = _kit.linear("#89482d")
UMBER = _kit.linear("#593628")


def build():
    bm = _kit.new_bmesh()
    turn(bm, [(0, 42, 10, UMBER), (23, 60, 12, TEA), (70, 66, 12, TEA),
              (114, 43, 12, TEA), (119, 47, 12, UMBER), (137, 17, 8, TEA),
              (145, 9, 6, UMBER), (160, 16, 6, TEA)], CLAY, sharp=(3, 4, 6))
    loop(bm, [(-46, 101), (-88, 112), (-102, 88), (-96, 54), (-55, 29)], 9, UMBER)
    spout = [Vector((x, 0, z)) / 1000 for x, z in [(46, 47), (84, 68), (99, 112), (110, 123)]]
    faces = _shapes.tube(bm, spout, [0.026, 0.018, 0.010, 0.013], 6,
                         cap_end=True, hint=Vector((0, 1, 0)))
    _kit.paint(bm, TEA, faces)
    _kit.paint(bm, _kit.linear("#301e17"), [faces[-1]])
    return ware("crock-teapot", SIZE, 220, bm, 73, 139, diagonal=True)
