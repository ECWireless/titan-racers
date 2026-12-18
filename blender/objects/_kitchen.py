"""Shared details for the fitted cupboards."""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._kit import linear, mul
from ._shapes import loft, tube
from ._square import turned

IVORY = linear("#e4d4b6")
CREAM = linear("#efe1bd")
SLATE = linear("#445e75")
OIL = linear("#ad8052")
BRASS = linear("#c09855")
FRONT = Vector((0, -1, 0))


def satin(bm, name):
    """Keep the paint legible even in the shadow of the recessed panels."""
    return _kit.Part(_kit.to_object(bm, name, smooth=False), _kit.coat(0.25), shadow_floor=0.55)


def rectangle(x0, x1, z0, z1, y):
    return [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)]


def field(bm, points, color, vertical=False):
    return face(bm, points, [(z, x) if vertical else (x, z) for x, y, z in points], color, FRONT)


def recess(bm, x0, x1, z0, z1, y, color, depth=0.009):
    """Sloping shoulders around a recessed panel."""
    outer = rectangle(x0, x1, z0, z1, y)
    inner = rectangle(x0 + 0.012, x1 - 0.012, z0 + 0.012, z1 - 0.012, y + depth)
    for i, k in enumerate((0.65, 1.1, 0.76, 0.48)):
        field(bm, [outer[i - 1], outer[i], inner[i], inner[i - 1]], mul(color, k), i % 2 == 0)
    field(bm, inner, mul(color, 0.87), True)


def cabinet(wood, knobs, x0, x1, z0, z1, y, color, hand=0, open_by=0, china=False):
    """A drawer or a framed door. Hand gives the position of the catch."""
    a, b, low, high = x0 + 0.006, x1 - 0.006, z0 + 0.007, z1 - 0.007
    front = y - open_by
    board(wood, (a, front, low), (b, y + 0.013, high), 0, color, skip="-y +y")
    if hand:
        outside = rectangle(a, b, low, high, front)
        inside = rectangle(a + 0.063, b - 0.063, low + 0.073, high - 0.073, front)
        for i in range(4):
            field(wood, [outside[i - 1], outside[i], inside[i], inside[i - 1]], color, i % 2 == 0)
        recess(wood, a + 0.063, b - 0.063, low + 0.073, high - 0.073, front, color, depth=0.005)
        height = low + 0.089 if low > 1 else high - 0.094
        catches = [b - 0.04 if hand > 0 else a + 0.04]
    else:
        field(wood, rectangle(a, b, low, high, front), color)
        height = (low + high) / 2
        catches = [(a + b) / 2] if b - a < 0.9 else [a + 0.21, b - 0.21]
    for x in catches:
        path = [Vector((x, front, height)), Vector((x, front - (0.014 if front < -0.322 else 0.019), height))]
        shape = tube(knobs, path, [0.014, 0.026 if china else 0.023], 4, cap_end=True)
        _kit.paint(knobs, CREAM if china else linear("#a08a6c"), shape)


def vessel(bm, origin, profile, colors, sides=7, bottom=False):
    """Small lathed goods with a painted lid or a dark mouth, foot against the shelf."""
    faces = turned(bm, profile, sides, colors, Vector(origin))
    if bottom:
        base = bm.faces.new([f.verts[0] for f in reversed(faces[:sides])])
        _kit.paint(bm, colors[0], [base])
    lid = bm.faces.new([f.verts[3] for f in faces[-sides:]])
    _kit.paint(bm, colors[-1], [lid])


def jug(bm, x, y, z, color):
    vessel(bm, (x, y, z), [(0.058, 0), (0.094, 0.091), (0.053, 0.2), (0.069, 0.242)],
           [color, color, SLATE], 6)
    path = [Vector((x + u, y, z + h)) for u, h in
            ((0.08, 0.078), (0.136, 0.13), (0.13, 0.197), (0.053, 0.201))]
    _kit.paint(bm, color, tube(bm, path, 0.012, 3, hint=Vector((0, 1, 0))))


def plates(bm, xs, y, z):
    """A painted band around a slightly dished center. Backs face the wall."""
    for j, x in enumerate(xs):
        r = 0.126 if j % 3 else 0.114
        rings = [[(x + radius * cos(i * tau / 10), y + depth, z + r + radius * sin(i * tau / 10))
                  for i in range(10)] for radius, depth in ((r, 0), (r * 0.79, 0.015))]
        faces = loft(bm, rings, lambda i, j: (0, 0), cap_end=True)
        _kit.paint(bm, SLATE if j % 2 else mul(CREAM, 0.73), faces[:-1])
        _kit.paint(bm, CREAM, faces[-1:])


def jar(bm, x, y, z, color, h):
    vessel(bm, (x, y, z), [(0.066, 0), (0.067, h - 0.038), (0.052, h - 0.024),
                           (0.054, h)], [color, mul(color, 1.32), BRASS], 5)
