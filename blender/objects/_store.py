"""Sawn timbers running across the fall of the store and ramp."""

from mathutils import Vector

from . import _kit
from ._crates import END_GRAIN, face


def crosspiece(bm, profile, start, stop, color, skip=()):
    """Cut the ends to a counterclockwise (x, height) profile. Run grain along Y."""
    for y, sign in [(start, -1), (stop, 1)]:
        face(bm, [(x, y, h) for x, h in profile], profile,
             _kit.mul(color, END_GRAIN), Vector((0, sign, 0)))
    for i, (x, h) in enumerate(profile):
        if i in skip:
            continue
        u, k = profile[(i + 1) % len(profile)]
        points = [(x, start, h), (u, start, k), (u, stop, k), (x, stop, h)]
        across = 2 if abs(k - h) > abs(u - x) else 0
        face(bm, points, [(p[1], p[across]) for p in points], color, Vector((k - h, 0, x - u)))
