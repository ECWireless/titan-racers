"""Kitchen garden foliage. Blender Z is up and the path is to the north (+Y)."""

import math

from mathutils import Vector

from . import _kit, _shapes
from ._kit import mul

UP = Vector((0, 0, 1))
TURN = math.pi * (3 - math.sqrt(5))


def radial(angle):
    return Vector((math.cos(angle), math.sin(angle), 0))


def strip(bm, points, colors):
    """Across successive pairs of leaf edges. Separate skins keep the two
    normals independent, with identical triangle cuts through every bend."""
    _, tint = _kit.layers(bm)
    for side in (1, -1):
        verts = [bm.verts.new(p) for p in points]
        for i in range(len(verts) - 2):
            order = (i, i + 1, i + 2)
            if i % 2:
                order = order[::-1]
            face = bm.faces.new([verts[j] for j in order[::side]])
            for loop, j in zip(face.loops, order[::side]):
                loop[tint] = (*colors[j], 1)


def leaflet(bm, base, angle, reach, rise, width, color):
    """A small leaf folded along the midrib, one facet either side."""
    out = radial(angle)
    edge = (UP.cross(out) + UP * (0.36 * math.sin(3 * angle))) * width
    shoulder = base + out * (reach * 0.46) + UP * (rise * 0.53 + width * 0.37)
    tip = base + out * reach + UP * rise
    strip(bm, [shoulder - edge, base, tip, shoulder + edge],
          [color, mul(color, 0.55), mul(color, 1.35), mul(color, 0.92)])


def stem(bm, path, radius, color, sides=3, cap=False):
    # Keep one reference direction through a bend. Using up on a
    # near-vertical stem would twist the rings as it passes upright.
    hint = Vector((0, 1, 0)) if len(path) > 2 else UP
    faces = _shapes.tube(bm, path, radius, sides, cap_end=cap, hint=hint)
    _kit.paint(bm, color, faces)
    # Trim the buried ends of sloping poles and stalks at soil level.
    if path[0].z == 0:
        for face in faces[:sides]:
            for v in face.verts:
                v.co.z = max(0, v.co.z)


def row_shadow(bm, x, y, width, depth, height):
    """Low triangular prism with a ridge running across the bed."""
    rings = [[(x - width / 2, end, 0), (x, end, height), (x + width / 2, end, 0)]
             for end in (y - depth / 2, y + depth / 2)]
    faces = _shapes.loft(bm, rings, lambda i, j: (0, 0), True, True)
    bm.faces.remove(faces[2])  # The bottom rests on the soil.
