"""Borrowed staging laid downhill from the crate store. Blender Z is up."""

import math
import random

from mathutils import Vector

from . import _kit, _play, _shapes
from ._crates import board, face
from ._hall import part
from ._scaffold import section, strip, surface
from ._store import crosspiece
from .scaffold_ramp import BAND, DARK

SIZE = (4.2, 1.1, 5.0)
START, FOOT = -1.85, 1.95
EDGE = 2.2
SLOPE = 1 / (FOOT - START)
SCALE = math.hypot(1, SLOPE)
PLANK = 0.038 * SCALE
DEPTH = 0.1 * SCALE
GAP = 0.004
PITCH = 0.225 + GAP
PALE = _kit.linear("#d0b389")


def top(x):
    return (FOOT - x) * SLOPE


def deck(wood, metal, shadow, rng):
    # The same two courses as the scaffold run. The underboards span the
    # seams. Both courses are cut level where they meet the path.
    heel = FOOT - PLANK / SLOPE
    toe = FOOT - DEPTH / SLOPE
    back = START - PLANK * SLOPE / SCALE**2
    bottom = START - DEPTH * SLOPE / SCALE**2
    backing = _kit.new_bmesh()
    # Show the end grain of the cross planks along the two exposed sides.
    # The timber shader cuts the same joints across their underside.
    for side in (-1, 1):
        x = bottom
        while x < heel:
            u = min(heel, (math.floor(x / 0.19 + 0.001) + 1) * 0.19)
            profile = [(x, max(0, top(x) - DEPTH))]
            if x < toe < u:
                profile.append((toe, 0))
            profile.append((u, max(0, top(u) - DEPTH)))
            if u < heel:
                profile.append((u, top(u) - PLANK))
            start = max(back, x)  # Square cut against the upper course.
            profile.append((start, top(start) - PLANK))
            tone = _kit.weathered(0.48, rng.uniform(0.52, 0.88))
            face(wood, [(p, side * EDGE, h) for p, h in profile], profile, tone, Vector((0, side, 0)))
            x = u
    points = [(bottom, -EDGE, top(bottom) - DEPTH), (toe, -EDGE, 0),
              (toe, EDGE, 0), (bottom, EDGE, top(bottom) - DEPTH)]
    face(backing, points, [(y, x) for x, y, h in points], _kit.weathered(0.58, 0.84), Vector((0, 0, -1)))
    head = [points[0], points[-1], (back, EDGE, top(back) - PLANK), (back, -EDGE, top(back) - PLANK)]
    face(wood, head, [(y, h) for x, y, h in head], DARK, Vector((-1, 0, 0)))
    # Close the top of the backing, seen through the narrow board gaps.
    strip(wood, top, back, heel, -EDGE, EDGE, DARK, -PLANK)
    section(shadow, [(bottom, top(bottom) - DEPTH), (toe, 0), (FOOT, 0), (START, 1)],
            -EDGE, EDGE, DARK, skip=(1,))

    # Two narrower edge boards keep the full boards down the middle.
    cuts = [-EDGE] + [i * PITCH - GAP / 2 for i in range(-9, 10)] + [EDGE]
    for i, (left, right) in enumerate(zip(cuts, cuts[1:])):
        if i:
            left += GAP
        color = _kit.weathered(rng.uniform(0.34, 0.87), rng.uniform(0.84, 1.17))
        if i in (2, 11, 16):
            color = PALE
        end = FOOT - (0.057 if i in (5, 17) else rng.uniform(0, 0.033))
        # Return the iron around the square head and the shallow lip
        # where the board bears against the paving.
        a, b = START + 0.032, end - 0.032
        strip(wood, top, a, b, left, right, color)
        section(wood, [(back, top(back) - PLANK), (heel, 0), (end, 0),
                       (end, top(end)), (START, 1)], left, right, _kit.mul(color, 0.8),
                skip=(0, 1, 2, 3, 4))
        for low, high in [(START, a), (b, end)]:
            band = _kit.mul(BAND, rng.uniform(0.74, 1.19))
            strip(metal, top, low, high, left, right, band)
            head = low == START
            x, base, out = (START, back, -1) if head else (end, end, 1)
            z = top(back) - PLANK if head else 0
            points = [(base, left, z), (base, right, z), (x, right, top(x)), (x, left, top(x))]
            face(metal, points, [(0, 0)] * 4, band, Vector((out, 0, 0)))
            if head or i % 3 == 0 or i == 19:
                for y in (left + 0.027, right - 0.027):
                    surface(metal, top, [((low + high) / 2 + u, y + v) for u, v in
                            [(-0.006, 0), (0, -0.006), (0.006, 0), (0, 0.006)]], _kit.STEEL, 0.001)
    return part(backing, "Cross planks", _kit.timber(0.19))


def trestles(wood, metal, shadow, rng):
    def timber():
        return _kit.weathered(rng.uniform(0.3, 0.72), rng.uniform(0.74, 1.13))

    # A pair of splayed frames under each head. Stretchers are nailed
    # to the two outside faces, low enough to bar a kart from either side.
    cuts = [-EDGE, -1.04, 0.04, 1.125, EDGE]
    for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
        a += 0.006
        b -= 0.006
        shoulder = 0.268
        board(wood, (-0.05, a, shoulder), (0.15, b, 0.36), 1, timber(), skip="+z")
        crosspiece(wood, [(-0.05, 0.36), (0.15, 0.36), (0.15, top(0.15) - DEPTH),
                          (-0.05, top(-0.05) - DEPTH)], a, b, PALE if i == 2 else timber(), skip=(0, 2))
        h = rng.uniform(0.081, 0.103)
        for sign in (-1, 1):
            x = 0.05 + sign * 0.048
            for end, direction in [(a, 1), (b, -1)]:
                foot = end + direction * 0.057
                knee = end + direction * 0.185
                _play.beam(wood, (x, foot, 0), (x, knee, shoulder),
                           0.052, 0.081, timber(), level=True, caps=False)
                for z, y in [(h + 0.044, foot + direction * 0.059), (0.313, knee)]:
                    p = [(0.05 + sign * 0.102, y + u, z + v) for u, v in
                         [(-0.014, 0), (0, -0.014), (0.014, 0), (0, 0.014)]]
                    face(metal, p, [(0, 0)] * 4, _kit.STEEL, Vector((sign, 0, 0)))
            x1, x2 = sorted((0.05 + sign * 0.074, 0.05 + sign * 0.10))
            board(wood, (x1, a + 0.041, h), (x2, b - 0.041, h + 0.089), 1,
                  PALE if (i, sign) == (0, 1) else timber())
        for y in (a + 0.105, b - 0.105):
            board(shadow, (-0.03, y - 0.06, 0), (0.13, y + 0.06, shoulder), 2, DARK, skip="+z -z")
    for low, high in [(0.09, 0.18), (0.268, 0.40)]:
        board(shadow, (-0.05, -EDGE, low), (0.15, EDGE, high), 1, DARK)


def lashing(wood, rope, shadow):
    # The store posts are at (-1.95, +/-2.3) here. The borrowed baulk is
    # turned to the slope and sits against their east faces.
    a, b = -1.87, -1.746
    for bm in (wood, shadow):
        crosspiece(bm, [(a, 0.723), (b, 0.723), (b, top(b) - DEPTH), (a, top(a) - DEPTH)],
                   -2.445, 2.43, _kit.weathered(0.48, 0.78))
    for side, color in [(-1, "#789b9e"), (1, "#ccc19c")]:
        def cord(points, radius=0.011, loose=False):
            path = [Vector((x, side * (2.3 + y), z)) for x, y, z in points]
            # Mirror the guide with the path so the rings do not twist
            # through one another at the tight turns of the hitch.
            guide = Vector((2, side, -1)).normalized()
            faces = _shapes.tube(rope, path, radius, 5, cap_end=loose, hint=guide)
            _kit.paint(rope, _kit.linear(color), faces)

        # The two turns cross on the face of the baulk. A short hitch
        # gathers the free end against the outside turn.
        for i in range(2):
            y = 0.086 + 0.017 * i
            low = 0.576 + 0.024 * i
            front = -1.737 + i * 0.016
            cord([(-2.04, y, low), (-2.04, -y, low), (-1.873, -y, 0.711),
                  (-1.753, -y, 0.711), (front, -y, 0.734), (front, -y, 0.837 - 0.057 * i),
                  (front, y, 0.778 + 0.054 * i), (front, y, 0.736), (-1.755, y, 0.711),
                  (-1.871, y, 0.711), (-2.04, y, low)])
        cord([(-1.725, 0.09, 0.838), (-1.703, 0.055, 0.802), (-1.729, 0.113, 0.765),
              (-1.754, 0.114, 0.704), (-1.765, 0.123, 0.614),
              (-1.749, 0.129, 0.558 + 0.036 * side), (-1.732, 0.145, 0.504 + 0.043 * side)], loose=True)
        cord([(-1.734, 0.082, 0.77), (-1.706, 0.098, 0.801),
              (-1.729, 0.122, 0.83), (-1.75, 0.093, 0.794), (-1.706, 0.098, 0.801)], 0.016)


def build():
    wood, metal, rope, shadow = (_kit.new_bmesh() for _ in range(4))
    rng = random.Random(6814)
    backing = deck(wood, metal, shadow, rng)
    trestles(wood, metal, shadow, rng)
    lashing(wood, rope, shadow)
    parts = [backing, part(wood, "Running boards and trestles"),
             part(metal, "Hoop iron and fasteners", _kit.coat(0.39)),
             part(rope, "Washing line", _kit.cloth(), True)]
    # The ends of the legs, lashings and inclined boards meet other faces.
    # Keep the ground in the bake without shading entire boards at a joint.
    for piece in parts:
        piece.object.visible_shadow = False
    return _kit.Model("board-ramp", SIZE, 1600, parts, shadow, 0.05, ground=True, cull=False)
