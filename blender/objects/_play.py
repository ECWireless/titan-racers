"""Sawn playground timbers and their iron fasteners. Blender Z is up."""

from mathutils import Vector

from . import _kit, _shapes

OLD = _kit.weathered(0.54, 0.82)
NEW = _kit.linear("#c9aa79")
IRON = _kit.linear("#424447")


def beam(bm, start, end, width, depth, color=OLD, bevel=0, caps=True, level=False):
    """Sweep along the grain. Width is horizontal, depth across the other axis.
    Level cuts leave the sloping A-frame legs flush with the ground.
    """
    a, b = Vector(start), Vector(end)
    axis = b - a
    u, v = _shapes.frame(axis)
    if level:
        v -= axis * (v.z / axis.z)
    w, d = width / 2, depth / 2
    section = []
    for i, j in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        if bevel:
            across = u * (i * w) + v * (j * (d - bevel))
            along = u * (i * (w - bevel)) + v * (j * d)
            section.extend((across, along) if i == j else (along, across))
        else:
            section.append(u * (i * w) + v * (j * d))
    perimeter = [0]
    for p, q in zip(section, section[1:] + section[:1]):
        perimeter.append(perimeter[-1] + (p - q).length)
    rings = [[p + offset for offset in section] for p in (a, b)]
    faces = _shapes.loft(bm, rings, lambda i, j: (i * axis.length + a.y, perimeter[j] + a.x),
                         cap_start=caps, cap_end=caps)
    _kit.paint(bm, color, faces)
    if caps:
        _kit.paint(bm, _kit.mul(color, 0.68), faces[-2:])
        uv, _ = _kit.layers(bm)
        for face in faces[-2:]:
            for loop in face.loops:
                loop[uv].uv = (loop.vert.co.dot(u), loop.vert.co.dot(v))


def bolt(bm, x, y, z, side, radius=0.022):
    """Hex head projecting from the outer face of a timber."""
    path = [Vector((x + side * dx, y, z)) for dx in (-0.003, 0.013)]
    faces = _shapes.tube(bm, path, [radius, radius * 0.84], 6, cap_end=True)
    _kit.paint(bm, IRON, faces)
