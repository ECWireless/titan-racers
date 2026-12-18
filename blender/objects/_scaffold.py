"""Longitudinal sections of the two ramps, cut level where they meet the ground."""

from mathutils import Vector

from . import _crates, _kit


def section(bm, profile, left, right, color, skip=()):
    """Extrude (x, height) points, counterclockwise, across the run.
    Skip edges where another board or a detailed face takes their place.
    """
    for y, sign in [(left, -1), (right, 1)]:
        _crates.face(bm, [(x, y, h) for x, h in profile], profile, color, Vector((0, sign, 0)))
    for i, ((x, h), (u, k)) in enumerate(zip(profile, profile[1:] + profile[:1])):
        if i in skip:
            continue
        points = [(x, left, h), (u, left, k), (u, right, k), (x, right, h)]
        end = x == u
        uv = [(z if end else a, b) for a, b, z in points]
        _crates.face(bm, points, uv, _kit.mul(color, 0.65) if end else color, Vector((k - h, 0, x - u)))


def surface(bm, line, points, color, lift=0):
    """An inlay in the riding face. Keep UV grain along the run."""
    return _crates.face(bm, [(x, y, line(x) + lift) for x, y in points],
                        points, color, Vector((0, 0, 1)))


def strip(bm, line, a, b, left, right, color, lift=0):
    return surface(bm, line, [(a, left), (b, left), (b, right), (a, right)], color, lift)
