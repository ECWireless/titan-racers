"""Windfalls in a blue-banded bowl. Dimensions of the turned profiles are mm."""

from math import cos, sin

from mathutils import Vector

from . import _kit
from ._crockery import INK, MILK, turn, ware
from ._garden import stem
from ._kit import linear, mul

SIZE = (0.34, 0.2, 0.34)
RED = linear("#b63037")
GREEN = linear("#91ad42")
RUSSET = linear("#a56e42")
PEAR = linear("#c1af4f")


def build():
    bm = _kit.new_bmesh()
    turn(bm, [(0, 78, 6, MILK), (46, 146, 10, MILK), (73, 165, 12, INK),
              (88, 170, 12, MILK), (47, 128, 10, mul(MILK, 0.73))], MILK, sharp=(3,))
    for x, y, z, color, angle in [
        (-72, -35, 54, RED, 2.9), (0, -79, 56, GREEN, 3.8), (73, -35, 50, PEAR, 0.4),
        (74, 46, 52, RED, 1.3), (-5, 81, 51, RUSSET, 1.7), (-74, 45, 54, GREEN, 2.2),
        (-4, 0, 89, PEAR, 2.5),
    ]:
        pear = color == PEAR
        profile = [(0, 27, 3, color), (33, 51, 5, color)]
        if pear:
            profile.extend([(60, 31, 4, color), (88, 14, 3, mul(color, 1.22))])
        else:
            profile.append((75, 33, 4, mul(color, 1.14)))
        rings = turn(bm, profile, mul(color, 0.76))
        for ring in rings:
            for v in ring:
                u, w, h = v.co
                v.co = (x / 1000 + u + h * 0.18 * cos(angle),
                        y / 1000 + w + h * 0.18 * sin(angle), z / 1000 + h)
        tip = Vector((x, y, z)) / 1000 + Vector((0.017 * cos(angle), 0.017 * sin(angle),
                                                0.088 if pear else 0.075))
        stem(bm, [tip, tip + Vector((0.009 * cos(angle), 0.009 * sin(angle), 0.021))],
             0.004, linear("#624030"))
    return ware("fruit-bowl", SIZE, 300, bm, 165, 166)
