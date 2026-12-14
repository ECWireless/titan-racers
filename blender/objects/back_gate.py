"""A closed sage gate. Only the front 20 mm clear the plaster."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._yard import IRON, NEW, hinge

NAME = "back-gate"
SIZE = (0.9, 1.7, 0.04)
CAP = 250
SAGE = _kit.linear("#70806a")
JAMB = 0.38


def build():
    wood, iron, shadow = (_kit.new_bmesh() for _ in range(3))
    outline = [(-0.45, 0), (0.45, 0), (0.45, 1.7), (-0.45, 1.7)]
    for bm, y in ((shadow, 0), (wood, -0.001)):
        face(bm, [Vector((x, y, z)) for x, z in outline], outline,
             _kit.mul(SAGE, 0.22), Vector((0, -1, 0)))
    for x in (-0.45, JAMB):
        board(wood, (x, -0.014, 0), (x + 0.07, 0.02, 1.62), 2,
              _kit.weathered(0.71, 0.65), skip="+y -z +z")
    board(wood, (-0.45, -0.017, 1.62), (0.45, 0.02, 1.70), 0,
          _kit.weathered(0.63, 0.81), skip="+y")
    for i, tone in enumerate((0.86, 1.05, 0.92, 1.11, 0.95, 0.8)):
        x = -0.372 + i * 0.124
        board(wood, (x, -0.006, 0.018), (x + 0.12, -0.001, 1.609), 2,
              NEW if i == 4 else _kit.mul(SAGE, tone), skip="+y")
    for z in (0.235, 1.395):
        board(wood, (-0.373, -0.01, z - 0.052), (0.371, -0.006, z + 0.052),
              0, _kit.mul(SAGE, 0.76), skip="+y")
        hinge(iron, -0.375, -0.01, z)
    # The diagonal bears on the bottom ledge at the hinge end.
    brace = _kit.new_bmesh()
    board(brace, (-0.048, -0.011, 0.287), (0.048, -0.006, 1.343), 2,
          _kit.mul(SAGE, 0.88), skip="+y")
    for v in brace.verts:
        v.co.x += (v.co.z - 0.815) * 0.59
    board(iron, (0.275, -0.012, 0.84), (0.335, -0.006, 1.035), 2, IRON, skip="+y")
    board(iron, (0.292, -0.019, 0.865), (0.318, -0.012, 1.008), 2, _kit.STEEL, skip="+y")
    board(iron, (0.27, -0.02, 0.982), (0.42, -0.014, 1.01), 0, IRON, skip="+y")
    parts = [_kit.Part(_kit.to_object(wood, "gate", False), _kit.timber()),
             _kit.Part(_kit.to_object(brace, "brace", False), _kit.timber()),
             _kit.Part(_kit.to_object(iron, "thumb latch and pins", False), _kit.coat(0.37))]
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.06, cull=False)
