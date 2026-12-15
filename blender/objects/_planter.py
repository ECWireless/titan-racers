"""Market hall planters. The course grows the clipped privet above the forks."""

import math
import random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._kit import linear, mul, weathered
from ._yard import IRON, NEW

UP = Vector((0, 0, 1))
HEIGHT = 0.35
DEPTH = 0.6
JOINT = 0.004
POST = 0.072
BATTEN_HALF = 0.034
FOOT = 0.017
SOIL = 0.268
BARK = linear("#574331")


def wall(wood, iron, along, out, span, depth, rng, length, repaired):
    """A side or end, measured along the boards and in from the rim. The
    square posts run down to the paving as part of the two end bearers."""
    end = bool(out.x)
    edge = span - POST
    inset = 0.003
    start = rng.uniform(0, 4)

    def strip(bm, left, right, low, high, color, upright=False, miter=False):
        # Each profile point is (height, inset). Shorten each edge of the
        # capping by its inset so the four rails meet on 45-degree cuts.
        points, uv = [], []
        for x, (z, recess) in ((left, low), (right, low), (right, high), (left, high)):
            if miter:
                x -= math.copysign(recess, x)
            points.append(along * x + out * (depth - recess) + UP * z)
            across = z if low[0] != high[0] else recess
            uv.append((z + start, x) if upright else (x + start, across))
        normal = UP if low[0] == high[0] else (out if low[0] < high[0] else -out)
        face(bm, points, uv, color, normal)

    def bolts(center):
        for z in ((0.09, 0.235) if length > 0.5 else (0.235,)):
            strip(iron, center - 0.011, center + 0.011, (z - 0.011, 0.0005),
                  (z + 0.011, 0.0005), IRON)

    for sign in (-1, 1):
        a, b = sorted((sign * edge, sign * (span - inset)))
        strip(wood, a, b, (0, inset), (0.309, inset), weathered(0.63, 0.67), upright=True)
        if not end:
            bolts((a + b) / 2)

    if end:
        strip(wood, -edge, edge, (0, inset), (FOOT, inset), weathered(0.6, 0.32))

    # Meeting chamfers. The bottom edge of the upper board stays in shade.
    lower = weathered(rng.uniform(0.51, 0.79), rng.uniform(0.62, 0.78))
    upper = NEW if repaired else weathered(rng.uniform(0.38, 0.67), rng.uniform(0.87, 1.01))
    gap = 0.0025 if end else 0.005
    low, high = (0.163 - gap, inset), (0.163 + gap, inset)
    strip(wood, -edge, edge, (FOOT, inset), low, lower)
    strip(wood, -edge, edge, high, (0.309, inset), upper)
    if end:
        strip(wood, -edge, edge, low, high, mul(lower, 0.23))
    else:
        groove = (0.163, 0.008)
        strip(wood, -edge, edge, low, groove, mul(lower, 0.86))
        strip(wood, -edge, edge, groove, high, mul(upper, 0.32))
        profile = [low, groove, high]
        for sign in (-1, 1):
            points = [along * (sign * edge) + out * (depth - d) + UP * z for z, d in profile]
            face(wood, points, profile, mul(lower, 0.45), -sign * along)
        if length == 2.4:
            # A third bearer and batten keep the long boards from bowing.
            strip(wood, -BATTEN_HALF, BATTEN_HALF, (0, 0.0015), (0.309, 0.0015),
                  weathered(0.68, 0.73), upright=True)
            bolts(0)

    cap = weathered(rng.uniform(0.38, 0.61), rng.uniform(0.98, 1.11))

    def rail(low, high, color):
        strip(wood, -span, span, low, high, color, miter=True)

    lip = (0.309, inset)
    if length > 1:
        rail(lip, (0.314, 0), mul(cap, 0.49))
        lip = (0.314, 0)
    rail(lip, (0.344, 0), cap)
    rail((0.344, 0), (0.349, 0.005), mul(cap, 1.12))
    rail((0.349, 0.005), (0.349, POST), mul(cap, 0.73 if end else 1.05))
    rail((0.349, POST), (SOIL, POST), mul(upper, 0.69))


def frame(wood, iron, half, length, rng):
    x = Vector((1, 0, 0))
    y = Vector((0, 1, 0))

    def bearer_side(edge, out, reach):
        points = [(-reach, 0), (reach, 0), (reach, FOOT), (-reach, FOOT)]
        face(wood, [Vector((edge, s, z)) for s, z in points], points, weathered(0.7, 0.3), out)

    for sign in (-1, 1):
        bearer_side(sign * (half - POST), -sign * x, 0.297)
        if length == 2.4:
            bearer_side(sign * BATTEN_HALF, sign * x, 0.2985)
        wall(wood, iron, x, sign * y, half, DEPTH / 2, rng, length,
             repaired=length == 1.4 and sign < 0)
        wall(wood, iron, y, sign * x, DEPTH / 2, half, rng, length,
             repaired=length == 0.8 and sign > 0)

        # Square through tenons, end grain just proud of the miter.
        for side in (-1, 1):
            cx, cy = sign * (half - POST / 2), side * (DEPTH - POST) / 2
            board(wood, (cx - 0.019, cy - 0.019, 0.349), (cx + 0.019, cy + 0.019, HEIGHT),
                  2, weathered(0.49, 0.85), skip="-x +x -y +y -z")


def privet_stems(bm, length, rng):
    """Three tapered faces around a stem. Each side shoot is one triangle
    seen from either side, so give it both windings."""
    count = round((length - 0.25) / 0.144) + 1
    for i in range(count):
        x = (i / (count - 1) - 0.5) * (length - 0.25)
        foot = Vector((x + rng.uniform(-0.002, 0.002), rng.uniform(-0.021, 0.021), SOIL))
        angle = rng.uniform(0, math.tau)
        axis = Vector((math.cos(angle), math.sin(angle), 0))
        width = UP.cross(axis)
        tip = foot + axis * rng.uniform(0.011, 0.033) + UP * (HEIGHT - SOIL)
        ring = [foot + 0.011 * (axis * math.cos(a) + width * math.sin(a))
                for a in (0, math.tau / 3, 2 * math.tau / 3)]
        for a, b in zip(ring, ring[1:] + ring[:1]):
            face(bm, [a, b, tip], [(0, 0)] * 3, BARK, (a + b) / 2 - foot)
        if count == 3 and i == 1:
            continue
        fork = foot.lerp(tip, rng.uniform(0.28, 0.57))
        shoot = foot - axis * rng.uniform(0.02, 0.046) + UP * rng.uniform(0.067, HEIGHT - SOIL)
        for normal in (width, -width):
            face(bm, [fork - UP * 0.007, fork + UP * 0.007, shoot], [(0, 0)] * 3, BARK, normal)


def build(length, cap, seed):
    rng = random.Random(seed)
    wood, iron, soil, stems, shadow = (_kit.new_bmesh() for _ in range(5))
    half = (length - JOINT) / 2
    frame(wood, iron, half, length, rng)
    a, b = half - POST, DEPTH / 2 - POST
    board(soil, (-a, -b, 0), (a, b, SOIL), 0, linear("#46352a"), skip="-x +x -y +y -z")
    privet_stems(stems, length, rng)
    board(shadow, (-half, -0.297, FOOT), (half, 0.297, HEIGHT), 0, _kit.SILVER)
    parts = [_kit.Part(_kit.to_object(wood, "trough", False), _kit.timber()),
             _kit.Part(_kit.to_object(iron, "bolt heads", False), _kit.coat(0.38)),
             _kit.Part(_kit.to_object(soil, "soil", False), _kit.concrete()),
             _kit.Part(_kit.to_object(stems, "privet stems", False), _kit.coat(0.09))]
    return _kit.Model(f"planter-trough-{round(length * 100)}", (length, HEIGHT, DEPTH),
                      cap, parts, shadow, 0.084, cull=False)
