"""A slatted potting bench against the garden wall, with a full low shelf."""

import math
from random import Random

from mathutils import Vector

from . import _kit, _play, _shapes
from ._crates import board
from ._garden import radial, strip
from ._hall import part
from ._orchard import IRON, PINE
from ._square import turned

SIZE = (1.8, 1.5, 0.6)
TOP, SHELF = 0.85, 1.305
CLAY = _kit.linear("#a66054")
ZINC = _kit.linear("#899597")
SOIL = _kit.linear("#49382c")
SAGE = _kit.linear("#596c60")


def bench(wood, rng):
    for x in (-0.9, 0.824):
        for y in (-0.298, 0.222):
            board(wood, (x, y, 0), (x + 0.076, y + 0.076, 0.804), 2, _play.OLD, skip="-z +z")
        board(wood, (x, -0.222, 0.016), (x + 0.076, 0.222, 0.176), 1, _play.OLD)
        board(wood, (x, -0.222, 0.186), (x + 0.076, 0.222, 0.354), 1, _play.NEW, skip="-y +y")
        board(wood, (x, 0.223, TOP), (x + 0.076, 0.299, 1.5), 2, _play.OLD)
        _play.beam(wood, (x + 0.038, 0.23, 1.109), (x + 0.038, 0.066, 1.278),
                   0.04, 0.046, _play.NEW, caps=False)
    for y in (-0.296, 0.262):
        for z, high in [(0.016, 0.166), (0.714, 0.804)]:
            board(wood, (-0.824, y, z), (0.824, y + 0.034, high), 0,
                  _kit.weathered(0.58, 0.89), skip="-x +x +z")
    board(wood, (-0.824, -0.3, 0.166), (0.824, 0.3, 0.2), 0, _play.NEW)
    for j in range(4):
        y = -0.3 + 0.15 * j
        board(wood, (-0.9, y, 0.804), (0.9, y + 0.148, TOP), 0,
              _kit.weathered(0.37 + j * 0.13, 1.06))
        h = 0.868 + j * 0.127
        board(wood, (-0.824, 0.256, h), (0.824, 0.286, h + 0.108), 0,
              _kit.weathered(rng.uniform(0.28, 0.87)), skip="-x +x")
    board(wood, (-0.9, 0.039, SHELF - 0.032), (0.9, 0.255, SHELF), 0, _play.OLD)


def pots(clay, x, y, base, radius, count, color):
    # Only the rims of the lower nested pots stand proud of one another.
    profile = [(0.63, 0), (0.88, 1.23)]
    tones = [color]
    for i in range(count):
        h = 1.29 + i * 0.433
        profile.extend([(1, h), (1, h + 0.342)])
        tones.extend([_kit.mul(color, 0.62), _kit.mul(color, 1.23 - 0.14 * (i % 2))])
        if i < count - 1:
            profile.append((0.907, h + 0.375))
            tones.append(_kit.mul(color, 0.75))
    profile.extend([(0.848, h + 0.342), (0.61, h - 1.18)])
    tones.extend([_kit.mul(color, 1.45), _kit.mul(color, 0.67), _kit.mul(color, 0.48)])
    turned(clay, [(r * radius, z * radius) for r, z in profile], 8, tones,
           Vector((x, y, base)), True)


def watering_can(zinc):
    center = Vector((-0.562, -0.039, TOP))
    profile = [(0.142, 0), (0.147, 0.02), (0.137, 0.248), (0.148, 0.265),
               (0.137, 0.278), (0.081, 0.298), (0.076, 0.28)]
    turned(zinc, profile, 10, [IRON, ZINC, _kit.mul(ZINC, 1.34), IRON, ZINC, IRON, IRON], center, True)
    # Rear loop, overhead grip, tapering spout and flared rose.
    for coords, radius, tone in [
        ([(-0.118, 0.046), (-0.219, 0.068), (-0.251, 0.195), (-0.213, 0.261), (-0.113, 0.241)], 0.015, ZINC),
        ([(-0.123, 0.255), (-0.098, 0.37), (-0.047, 0.396), (0.062, 0.396),
          (0.127, 0.367), (0.129, 0.244)], 0.014, IRON),
        ([(0.115, 0.055), (0.237, 0.119), (0.436, 0.314), (0.463, 0.331),
          (0.478, 0.345)], [0.044, 0.032, 0.015, 0.052, 0.052], ZINC),
    ]:
        path = [center + Vector((dx, -0.23 * dx, dz)) for dx, dz in coords]
        spout = isinstance(radius, list)
        faces = _shapes.tube(zinc, path, radius, 6 if spout else 4, cap_end=spout, hint=Vector((0, 1, 0)))
        _kit.paint(zinc, tone, faces)
        if spout:
            _kit.paint(zinc, IRON, faces[-1:])


def hand_tools(wood, zinc):
    for x in (0.072, 0.281):
        board(zinc, (x - 0.019, 0.175, 1.204), (x + 0.019, 0.261, 1.224), 1, IRON)
        path = [Vector((x, 0.191, h)) for h in (1.096, 1.205, 1.25)]
        _kit.paint(wood, PINE, _shapes.tube(wood, path, [0.018, 0.023, 0.028], 6, True, True))
        board(zinc, (x - 0.009, 0.183, 1.026), (x + 0.009, 0.2, 1.12), 2, IRON)
    # The concave blade has a turned-down point.
    points = [Vector((0.072 + u, 0.185 + v, h)) for u, v, h in
              [(-0.057, 0, 1.041), (-0.051, -0.011, 0.943), (0, 0.019, 1.05),
               (0, 0.001, 0.888), (0.056, 0, 1.041), (0.051, -0.011, 0.943)]]
    strip(zinc, points, [ZINC, ZINC, IRON, ZINC, ZINC, ZINC])
    board(zinc, (0.222, 0.179, 1.017), (0.34, 0.198, 1.043), 0, ZINC)
    for x in (0.23, 0.281, 0.332):
        _play.beam(zinc, (x, 0.19, 1.018), (x, 0.157, 0.902), 0.013, 0.014, ZINC)


def supplies(wood, sack, bulbs, rng):
    # A folded-down mouth and two corners poking up above the compost.
    rings = []
    for r, z in [(0.85, 0.2), (1, 0.247), (0.96, 0.463), (0.76, 0.605),
                 (0.83, 0.646), (0.69, 0.682), (0.6, 0.634)]:
        ring = []
        for i in range(8):
            v = radial(i * math.tau / 10)
            lip = 0.032 * (v.x * v.x * 2 - 1) if z > 0.6 else 0
            ring.append((0.246 * r * v.x - 0.044 * z, 0.27 * r * v.y - 0.011, z + lip))
        rings.append(ring)
    faces = _shapes.loft(sack, rings, lambda i, j: (j * 0.188, rings[i][j % 8][2]), cap_end=True)
    _kit.paint(sack, _kit.linear("#c3b18a"), faces)
    _kit.paint(sack, SOIL, faces[-1:])
    # Old bulb crate on the left, shallow seed trays nested on the right.
    board(wood, (-0.822, -0.28, 0.2), (-0.284, 0.285, 0.438), 0, _play.OLD, top=SOIL)
    for j in range(3):
        h = 0.2 + 0.084 * j
        board(wood, (-0.82, -0.298, h), (-0.284, -0.28, h + 0.074), 0,
              PINE if j == 1 else _kit.weathered(0.67), skip="+y")
        board(wood, (0.247 + j * 0.009, -0.293 + j * 0.008, h), (0.822, 0.286, h + 0.082),
              0, SAGE if j != 1 else _play.NEW, top=SOIL, skip="-z")
    for x in (-0.819, -0.319):
        board(wood, (x, -0.3, 0.2), (x + 0.034, -0.276, 0.46), 2, _play.OLD)
    for j in range(4):
        x = -0.749 + j * 0.126
        y = rng.uniform(-0.217, -0.142)
        center = Vector((x, y, 0.435))
        h = rng.uniform(0.062, 0.097)
        r = rng.uniform(0.042, 0.06)
        tip = center + Vector((rng.uniform(-0.029, 0.029), 0.014, h))
        rings = [[center + radial(i * math.tau / 5) * radius + Vector((0, 0, z))
                  for i in range(5)] for radius, z in [(r, 0), (r * 0.86, 0.031)]]
        rings.append([tip + radial(i * math.tau / 5) * 0.004 for i in range(5)])
        faces = _shapes.loft(bulbs, rings, lambda i, j: (0, 0), cap_end=True)
        _kit.paint(bulbs, _kit.linear("#94664c"), faces[:5])
        _kit.paint(bulbs, _kit.linear("#c3a577"), faces[5:])


def build():
    wood, clay, zinc, sack, bulbs, shadow = (_kit.new_bmesh() for _ in range(6))
    rng = Random(621)
    bench(wood, rng)
    supplies(wood, sack, bulbs, rng)
    pots(clay, 0.672, -0.071, TOP, 0.151, 2, CLAY)
    pots(clay, -0.19, -0.104, TOP, 0.113, 1, _kit.mul(CLAY, 0.84))
    pots(clay, -0.691, 0.149, SHELF, 0.088, 2, _kit.mul(CLAY, 1.15))
    watering_can(zinc)
    hand_tools(wood, zinc)
    parts = [part(wood, "Bench and boxes"), part(clay, "Clay pots", _kit.coat(0.17), 46),
             part(zinc, "Watering can and tools", _kit.coat(0.45), 49),
             part(sack, "Compost", _kit.cloth(_kit.CLOTH_BURLAP), True),
             part(bulbs, "Bulbs", _kit.coat(0.08), True)]
    for p in parts:
        p.object.visible_shadow = False
    board(shadow, (-0.9, -0.298, 0), (0.9, 0.298, 0.496), 0, PINE)
    board(shadow, (-0.9, -0.3, 0.789), (0.9, 0.3, TOP), 0, PINE)
    board(shadow, (-0.9, 0.202, TOP), (0.9, 0.299, SHELF), 0, PINE)
    for x in (-0.9, 0.824):
        board(shadow, (x, -0.298, 0.496), (x + 0.076, -0.222, 0.789), 2, PINE)
    for x in (-0.562, 0.672):
        turned(shadow, [(0.115, TOP), (0.148, 1.186)], 6, [], Vector((x, -0.056, 0)), True)
    return _kit.Model("potting-bench", SIZE, 1300, parts, shadow, 0.022)
