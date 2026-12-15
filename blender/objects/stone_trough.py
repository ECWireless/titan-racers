"""A cast basin with a runout cut through the worn right lip."""

from mathutils import Vector

from . import _kit
from ._garden import UP, radial, strip
from ._kit import linear, mul
from ._shapes import loft
from .market_cross import box_uv

SIZE = (1.2, 0.45, 0.55)
WATER = 0.409
CAST = linear("#aaa18d")


def rim(inset, cut, height, notch=False):
    x, y = SIZE[0] / 2 - inset, SIZE[2] / 2 - inset
    # Carry the fall through the two bevels, all the way to the water.
    return [(x - cut, -y, height), (x, cut - y, height), (x, -0.042, height),
            (x, -0.025, height - 0.036 * notch), (x, 0.025, height - 0.036 * notch),
            (x, 0.042, height), (x, y - cut, height), (x - cut, y, height),
            (cut - x, y, height), (-x, y - cut, height), (-x, cut - y, height),
            (cut - x, -y, height)]


def build():
    stone, water, leaves, shadow = (_kit.new_bmesh() for _ in range(4))
    rings = [rim(0.006, 0.014, 0), rim(0.006, 0.015, 0.056), rim(0.006, 0.015, 0.343),
             rim(0, 0.019, 0.354),
             rim(0, 0.019, 0.434, True), rim(0.013, 0.014, 0.45, True),
             rim(0.082, 0.026, 0.45, True), rim(0.094, 0.025, 0.438, True),
             rim(0.094, 0.025, WATER - 0.01, True)]
    faces = loft(stone, rings, lambda i, j: (0, 0))
    for i, tone in enumerate((0.76, 1, 0.65, 1.12, 1.28, 1.42, 1.29, 0.71)):
        _kit.paint(stone, mul(CAST, tone), faces[i * 12:(i + 1) * 12])
    box_uv(stone)
    surface = water.faces.new([water.verts.new(p) for p in rim(0.094, 0.025, WATER)])
    _kit.paint(water, linear("#294342"), [surface])
    for x, y, a, color in [(-0.32, 0.069, 1.02, "#9b9c48"), (0.198, -0.087, 2.4, "#728336")]:
        p = Vector((x, y, WATER + 0.001))
        side = radial(a) * 0.023
        end = UP.cross(radial(a)) * 0.045
        c = linear(color)
        strip(leaves, [p - end, p - side - end * 0.38, p + side - end * 0.42,
                       p - side * 0.85, p + side * 0.7, p + end + UP * 0.005],
              [mul(c, k) for k in (0.55, 1, 0.87, 1.3, 1.05, 1.66)])
    plain = [r[:2] + r[6:] for r in (rings[0], rim(0, 0.019, 0.45))]
    loft(shadow, plain, lambda i, j: (0, 0), True, True)
    parts = [_kit.Part(_kit.to_object(stone, "cast basin", 38), _kit.concrete()),
             _kit.Part(_kit.to_object(water, "still water", False), _kit.coat(0.94)),
             _kit.Part(_kit.to_object(leaves, "fallen leaves", False), _kit.coat(0.23))]
    return _kit.Model("stone-trough", SIZE, 300, parts, shadow, 0.13)
