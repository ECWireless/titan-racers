"""The garden's windfalls and long-handled tools."""

from math import pi

from mathutils import Vector

from . import _kit
from ._garden import UP, radial
from ._kit import linear, mix
from ._shapes import tube

ASH = linear("#dbc9ab")
IRON = linear("#505c62")
EDGE = linear("#a2afb2")


def apple(bm, center, angle, size):
    # The fruit has broad shoulders and a green cheek away from the sun.
    ring = [bm.verts.new(center + (radial(angle + i * pi / 2) + UP * 0.12) * size)
            for i in range(4)]
    top = bm.verts.new(center + UP * (size * 0.91))
    bottom = bm.verts.new(center - UP * (size * 0.94))
    red, green = linear("#cd4154"), linear("#bfcc74")
    _, tint = _kit.layers(bm)
    for i, p in enumerate(ring):
        bm.faces.new([p, ring[i - 1], bottom])
        bm.faces.new([ring[i - 1], p, top])
    for v, t in zip([top, *ring, bottom], [0.16, 0.05, 0, 0.79, 0.02, 0.41]):
        for loop in v.link_loops:
            loop[tint] = (*mix(red, green, t), 1)


def handle(bm, base, neck, grip=True, across=None):
    """Ash shaft, with an iron stirrup and a cross grip on digging tools."""
    axis = (neck - base).normalized()
    side = (axis.cross(Vector((1, 0, 0))) if across is None else across).normalized()
    _kit.paint(bm, ASH, tube(bm, [base, neck], 0.018, 5, cap_end=not grip))
    if grip:
        top = neck + axis * 0.108
        for sign in (-1, 1):
            _kit.paint(bm, IRON, tube(bm, [neck, top + side * (sign * 0.066)], 0.012, 3))
        _kit.paint(bm, ASH, tube(bm, [top - side * 0.078, top + side * 0.078],
                                  0.017, 4, True, True))
