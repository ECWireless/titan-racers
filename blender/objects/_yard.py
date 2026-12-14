"""Sawn boards with eased edges, and the yard doors' strap hinges."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._shapes import loft

NEW = _kit.linear("#c5a579")
IRON = _kit.linear("#353a3c")


def beam(bm, start, end, width, height, color):
    """Horizontal plank with a small chamfer along the four long edges."""
    a, b = Vector(start), Vector(end)
    up = Vector((0, 0, 1))
    across = up.cross(b - a).normalized()
    w, h = width / 2, height / 2
    e = 0.009
    profile = [(-w + e, -h), (w - e, -h), (w, -h + e), (w, h - e),
               (w - e, h), (-w + e, h), (-w, h - e), (-w, -h + e)]
    rings = [[p + across * x + up * z for x, z in profile] for p in (a, b)]
    distance = [0]
    for p, q in zip(rings[0], rings[0][1:] + rings[0][:1]):
        distance.append(distance[-1] + (q - p).length)
    faces = loft(bm, rings, lambda i, j: (i * (b - a).length, distance[j]), True, True)
    _kit.paint(bm, color, faces)
    _kit.paint(bm, _kit.mul(color, 0.67), faces[-2:])
    uv, _ = _kit.layers(bm)
    for cap in faces[-2:]:
        for loop in cap.loops:
            p = loop.vert.co
            loop[uv].uv = (p.dot(across), p.z)


def hinge(bm, x, y, z):
    """A tapered strap with a pin at the jamb and two rivets."""
    board(bm, (x - 0.015, y - 0.009, z - 0.06), (x + 0.015, y, z + 0.06),
          2, IRON, skip="+y")
    outline = [(0.014, -0.032), (0.305, -0.016), (0.326, 0),
               (0.305, 0.016), (0.014, 0.032)]
    points = [Vector((x + dx, y - 0.004, z + dz)) for dx, dz in outline]
    face(bm, points, outline, IRON, Vector((0, -1, 0)))
    for dx in (0.062, 0.289):
        board(bm, (x + dx - 0.007, y - 0.008, z - 0.007),
              (x + dx + 0.007, y - 0.004, z + 0.007), 1, _kit.SILVER,
              skip="+y -x +x -z +z")
