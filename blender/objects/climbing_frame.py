"""Two lookout towers joined by a plank bridge over the racing line."""

import math

from mathutils import Vector

from . import _kit, _shapes
from ._play import NEW, OLD, beam, bolt

SIZE = (1.4, 1.8, 7.4)
NORTH, SOUTH = 3.025, -1.021  # tower centers on Blender Y
START, END = SOUTH + 0.6, NORTH - 0.6
POST = 0.12
PLANKS = 16
ROPE = _kit.linear("#96734c")
SLIDE = (-1.621, -3.525)


def tower(wood, iron, shadow, center):
    beam(shadow, (-0.6, center, 0.85), (0.6, center, 0.85), 1.2, 0.1)
    for i in range(8):
        y = center + (i - 3.5) * 0.15
        color = NEW if center == SOUTH and i in (2, 3) else _kit.weathered(0.48, 0.85 + i % 3 * 0.09)
        beam(wood, (-0.6, y, 0.85), (0.6, y, 0.85), 0.145, 0.1, color)

    for side in (-1, 1):
        x = side * 0.55
        for direction in (-1, 1):
            y = center + direction * 0.55
            beam(wood, (x, y, 0), (x, y, 1.68), POST, POST, OLD, 0.009)
            beam(shadow, (x, y, 0), (x, y, 1.68), POST, POST, caps=False)
            for dx, dy in ((-side * 0.31, 0), (0, -direction * 0.31)):
                beam(wood, (x, y, 0.52), (x + dx, y + dy, 0.84),
                     0.077, 0.09, _kit.weathered(0.38), caps=False)
            for z in (0.55, 0.85):
                bolt(iron, side * 0.61, y, z, side)

    # Leave both ends of the south tower open for the bridge and chute.
    for sx, sy in [(-1, 0), (1, 0)] + ([(0, 1)] if center == NORTH else []):
        def point(offset, z):
            return (sx * 0.55 + sy * offset, center + sy * 0.55 + sx * offset, z)

        for z in (1.02, 1.56):
            beam(wood, point(-0.51, z), point(0.51, z), 0.084, 0.098, caps=False)
        beam(shadow, point(-0.51, 1.56), point(0.51, 1.56), 0.084, 0.098, caps=False)
        for i in range(-2, 3):
            beam(wood, point(i * 0.176, 1.05), point(i * 0.176, 1.53),
                 0.062, 0.062, _kit.weathered(0.4, 0.96), caps=False)


def bridge(wood, rope, shadow):
    pitch = (END - START) / PLANKS
    beam(shadow, (0, START, 0.81), (0, END, 0.81), 0.8, 0.1)

    def rise(t):
        return (2 * t - 1) ** 2

    for i in range(PLANKS):
        y = START + (i + 0.5) * pitch
        z = 0.797 + 0.032 * rise((i + 0.5) / PLANKS)
        color = _kit.weathered(0.33 + i % 3 * 0.09, 0.82 + (i * 3 % 5) * 0.065)
        beam(wood, (-0.4, y, z), (0.4, y, z), pitch - 0.026, 0.1, color, 0.009)

    def cord(path, radius, sides=6, tone=1, hint=(1, 0, 0)):
        faces = _shapes.tube(rope, [Vector(p) for p in path], radius, sides,
                             hint=Vector(hint))
        _kit.paint(rope, _kit.mul(ROPE, tone), faces)

    for side in (-1, 1):
        top, bottom = [], []
        for i in range(9):
            t = i / 8
            y = START + t * (END - START)
            high = 1.245 + 0.29 * rise(t)
            low = 0.73 + 0.032 * rise(t)
            x = side * (0.4 + 0.14 * rise(t))
            foot = side * 0.34
            if i in (0, 8):
                y += 0.05 if i else -0.05
                # Turn the bearer up into the deck at its anchor.
                low = 0.821
            top.append((x, y, high))
            bottom.append((foot, y, low))
            if i in (0, 8):
                continue
            # The drop passes through a gap, turns under the bearer and
            # tucks back into the standing part on the outside.
            turn = [(foot + side * 0.04 * math.sin(a), y + 0.004 * k, low - 0.04 * math.cos(a))
                    for k, a in enumerate(math.radians(d) for d in (-100, -35, 35, 100))]
            cord([(x, y, high), *turn, (foot + side * 0.036, y + 0.02, low + 0.045)],
                 0.014, 4, 1.15, (0, 1, 0))
            cord([(x, y + dy, high) for dy in (-0.035, 0, 0.035)],
                 [0.023, 0.048, 0.024], 5, 0.83)
        cord(top, 0.027)
        bottom.insert(1, (foot, START + 0.04, 0.76))
        bottom.insert(-1, (foot, END - 0.04, 0.76))
        cord(bottom, 0.025)


def slide(wood, sheet, shadow):
    # Vertical end cuts keep the heel against the deck and the toe on grade.
    def strip(bm, left, right, profile, color):
        rings = []
        lengths = []
        for t, bottom, top in profile:
            y = SLIDE[0] + t * (SLIDE[1] - SLIDE[0])
            z = 0.9 - 0.85 * t
            rings.append([(x, y, max(0, z + dz)) for x, dz in
                          ((left, bottom), (right, bottom), (right, top), (left, top))])
            lengths.append(t * math.hypot(SLIDE[1] - SLIDE[0], 0.85))
        width = right - left
        around = (0, width, width + 0.1, 2 * width + 0.1, 2 * width + 0.2)
        faces = _shapes.loft(bm, rings, lambda i, j: (lengths[i], around[j]), True, True)
        _kit.paint(bm, color, faces)

    slab = [(t, -0.1, -0.006) for t in (0, 0.94, 1)]
    strip(shadow, -0.3, 0.3, slab, OLD)
    for i in range(5):
        x = -0.3 + i * 0.12
        strip(wood, x, x + 0.117, slab, _kit.weathered(0.46, 0.83 + i % 2 * 0.15))
    for x in (-0.3, 0.254):
        strip(wood, x, x + 0.046, [(0, -0.007, 0.105), (0.56, -0.007, 0.084),
                                   (0.65, -0.007, 0.018), (1, -0.007, 0.012)], OLD)
    strip(sheet, -0.255, 0.255, [(0, -0.009, 0), (1, -0.009, 0)], _kit.linear("#929696"))


def build():
    wood, rope, iron, sheet, shadow = [_kit.new_bmesh() for _ in range(5)]
    for center in (NORTH, SOUTH):
        tower(wood, iron, shadow, center)
    bridge(wood, rope, shadow)
    slide(wood, sheet, shadow)
    parts = [
        _kit.Part(_kit.to_object(wood, "boards", False), _kit.timber()),
        _kit.Part(_kit.to_object(rope, "lashings"), _kit.cloth(_kit.CLOTH_BURLAP)),
        _kit.Part(_kit.to_object(iron, "bolts", False), _kit.coat(0.38)),
        _kit.Part(_kit.to_object(sheet, "lining", False), _kit.coat(0.56)),
    ]
    return _kit.Model("climbing-frame", SIZE, 3000, parts, shadow, 0.18, cull=False)
