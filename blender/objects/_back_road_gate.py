"""Small forgings and face work shared by the orchard and outfall."""
from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import face
from ._shapes import tube

IRON = _kit.linear("#535051")
RUST = _kit.linear("#987674")
WORN = _kit.linear("#afa79c")
PIN_X = -0.59
PIN_OFFSETS = (-0.17, 0.17)


def panel(bm, outline, depth, color, back=False):
    """Outline in elevation, depth positive toward the lane."""
    face(bm, [(x, -depth, h) for x, h in outline], outline, color,
         Vector((0, 1 if back else -1, 0)))


def stud(bm, x, h, depth, radius, color, sides=6, back=False):
    panel(bm, [(x + radius * cos(tau*i/sides), h + radius * sin(tau*i/sides))
               for i in range(sides)], depth, color, back)


def rod(bm, x, depth, lo, hi, radius, color, sides=6, caps=True):
    path = [Vector((x, -depth, z)) for z in (lo, hi)]
    _kit.paint(bm, color, tube(bm, path, radius, sides, caps, caps))
