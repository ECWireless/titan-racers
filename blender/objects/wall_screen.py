"""Smoked blue glass set just behind the lip of a blackened metal case."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear
from ._living import FRONT

SIZE = (1.5, 0.85, 0.05)
BEZEL = 0.015


def build():
    case, glass, shadow = (_kit.new_bmesh() for _ in range(3))
    iron = linear("#28292d")
    for bm in (case, shadow):
        board(bm, (-0.75, -0.025, 0), (0.75, 0.025, 0.85), 0, iron,
              skip="-y +y" if bm == case else "")

    def rim(inset, depth):
        return [(x * (0.75 - inset), depth, 0.425 + z * (0.425 - inset))
                for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

    outer, inner, pane = rim(0, -0.025), rim(BEZEL, -0.025), rim(BEZEL, -0.022)
    for i in range(4):
        face(case, [outer[i - 1], outer[i], inner[i], inner[i - 1]], [(0, 0)] * 4, iron, FRONT)
        toward = Vector((0, 0, 0.425)) - Vector(inner[i - 1]).lerp(Vector(inner[i]), 0.5)
        face(case, [inner[i - 1], inner[i], pane[i], pane[i - 1]], [(0, 0)] * 4, iron, toward)
    f = face(glass, pane, [(0, 0)] * 4, linear("#101720"), FRONT)
    _, tint = _kit.layers(glass)
    for loop in f.loops:
        if loop.vert.co.z > 0.4:
            loop[tint] = (*linear("#202c39"), 1)
    parts = [part(case, "Bezel", _kit.coat(0.32)), part(glass, "Glass", _kit.coat(0.93))]
    return _kit.Model("wall-screen", SIZE, 40, parts, shadow, 0.008, ground=False)
