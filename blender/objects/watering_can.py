"""An oval zinc watering can with a braced spout pointing east."""

from math import cos, pi, sin, tau

from mathutils import Vector

from . import _kit, _shapes
from ._crockery import loop, turn
from ._kit import linear, mul
from ._square import facet, turned

SIZE = (.32, .30, .32)
ZINC = linear("#a2b0b3")
EDGE = linear("#d3d9d5")
SEAM = linear("#93726a")
BRASS = linear("#d8c683")
INSIDE = linear("#49565e")


def build():
    body, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    # Millimeters. Two pressed ribs and the rolled top edge catch the sun.
    rings = turn(body, [(0, 91, 12, ZINC), (43, 95, 12, ZINC), (49, 89, 12, EDGE),
                        (143, 95, 12, ZINC), (149, 89, 12, EDGE), (191, 96, 12, ZINC),
                        (198, 91, 12, EDGE), (198, 56, 6, ZINC), (176, 54, 4, INSIDE)],
                 SEAM, sharp=(1, 2, 3, 4, 5, 6, 7))
    _, tint = _kit.layers(body)
    for i, ring in enumerate(rings):
        for j, v in enumerate(ring):
            v.co.y *= 160 / 96 if i < 7 else 1.22
            for corner in v.link_loops:
                tone = .96 + .16 * cos(3 * j + i) + .11 * sin(5 * i - j)
                color = SEAM if (i, j) in [(1, 9), (4, 4), (5, 11)] else corner[tint][:3]
                corner[tint] = (*mul(color, tone), 1)

    # Bend the two lengths of tube in the plane of the spout.
    loop(body, [(-86, 177), (-84, 228), (-65, 266), (-30, 289),
                (8, 291.05), (50, 280), (79, 246), (87, 179)], 9, ZINC)
    loop(body, [(-86, 45), (-118, 48), (-145, 71), (-151.015, 109),
                (-141, 143), (-115, 164), (-86, 170)], 9, ZINC)
    loop(body, [(85, 158), (118, 157)], 5, EDGE)
    path = [Vector((x, 0, z)) / 1000 for x, z in [(59, 38), (124, 203), (132, 228), (134.01, 234)]]
    faces = _shapes.tube(body, path, [.027, .011, .0274, .0274], 7, phase=pi / 7,
                         cap_end=True, hint=Vector((0, 1, 0)))
    _kit.paint(body, ZINC, faces[:7])
    _kit.paint(body, BRASS, faces[7:14])
    _kit.paint(body, mul(BRASS, .68), faces[14:21])
    _kit.paint(body, mul(BRASS, 1.34), faces[21:])
    # Dark marks for the holes punched in the brass face.
    axis = (path[-1] - path[-2]).normalized()
    u, v = _shapes.frame(axis)
    for j in range(5):
        angle = tau * j / 5
        p = path[-1] + axis * .0005 + (u * cos(angle) + v * sin(angle)) * .014
        points = [p + (u * cos(a) + v * sin(a)) * .0036 for a in (0, tau / 3, -tau / 3)]
        facet(body, points, [INSIDE] * 3)
    turned(shadow, [(.09, 0), (.093, .195)], 6, [], closed=True)
    part = _kit.Part(_kit.to_object(body, "Rolled zinc"), _kit.coat(.51), .58)
    return _kit.Model("watering-can", SIZE, 320, [part], shadow, .038, ground=False, cull=False)
