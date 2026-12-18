"""The kids' ladder bridge. The run climbs north from the play yard."""

import math

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._end_yard import ASH, IRON, PINE, SHADOW, case, rails, ramp, tire_band, wedge
from ._hall import part
from ._kit import linear, mul
from ._scaffold import section, strip, surface
from ._shapes import loft

SIZE = (2.2, 1, 6.15)
FOOT, SHOULDER, LIP = -3.075, -2.075, 2.825
HEMP = linear("#d7cca7")


def line(x):
    return (x - FOOT) / 5.9


def deck(wood, iron, shadow, depth):
    # Fit the short boards to the unequal ends, with the two outer seams
    # running obliquely. The shoulder itself remains full width.
    joints = [(-.8, -.419, .064, "#ada596"), (-.419, -.018, -.036, "#d5c4a6"),
              (-.018, .368, .108, "#acb3a9"), (.368, .8, .012, "#bbaa90")]
    for i, (lo, hi, offset, color) in enumerate(joints):
        x = SHOULDER + offset
        tone = linear(color)
        strip(wood, line, x, LIP, lo, hi - .006, tone, -.004)
        strip(wood, line, x, LIP, hi - .006, hi, SHADOW, -.004)
        strip(wood, line, x - .008, x, lo, hi, SHADOW, -.004)
        # Cover the stagger with the head of the fan.
        strip(wood, line, SHOULDER - .06, x - .008, lo, hi,
              (ASH, PINE, PINE, ASH)[i], -.004)
        strip(iron, line, LIP - .055, LIP, lo, hi, mul(IRON, .79 + .12 * i), -.0019)
        for y in (lo + .04, hi - .04):
            surface(iron, line, [(LIP - .023 + u, y + v) for u, v in
                    [(-.009, 0), (0, -.009), (.009, 0), (0, .009)]], SHADOW, -.0004)

    for i, tone in enumerate((ASH, PINE, mul(ASH, .83))):
        l, r = [-1.1, -.34, .294, 1.1][i:i + 2]
        a, b = [-1.1, -.419, .368, 1.1][i:i + 2]
        surface(wood, line, [(FOOT, l), (FOOT, r - .007), (SHOULDER - .06, b - .007),
                (SHOULDER - .06, a)], tone, -.004)
        surface(wood, line, [(FOOT, r - .007), (FOOT, r), (SHOULDER - .06, b),
                (SHOULDER - .06, b - .007)], SHADOW, -.004)
    for a, b in [(-1.1, -.8), (.8, 1.1)]:
        strip(wood, line, SHOULDER - .06, SHOULDER, a, b, ASH, -.004)
    # Clip the riding face to the turf at the toe.
    for v in wood.verts:
        v.co.z = max(0, v.co.z)
    for bm in (wood, shadow):
        # Leave the full ladder exposed at the head. Thicken the boards
        # at the foot where a wheel can reach the underside of the slab.
        d = depth * .82 if bm == wood else depth
        skip = (0, 3) if bm == wood else (0,)
        section(bm, [(FOOT, 0), (FOOT + (d + .004) * 5.9, .004),
                     (SHOULDER, line(SHOULDER) - d),
                     (SHOULDER, line(SHOULDER) - .004)], -1.1, 1.1, ASH, skip=skip)
        underside = [(SHOULDER, line(SHOULDER) - d)]
        if bm == wood:
            underside.append((0, line(0) - d))
            d = depth / 2
        section(bm, underside + [(LIP, 1 - d), (LIP, .996),
                                (SHOULDER, line(SHOULDER) - .004)],
                -.8, .8, mul(ASH, .84), skip=(3, 4) if bm == wood else (3,))
        board(bm, (LIP, -.8, .9), (3.075, .8, .996), 1, PINE, skip="-x")
    for y, joint in zip((-.15, .15), joints[1:3]):
        _, _, offset, color = joint
        tire_band(wood, line, SHOULDER + offset, LIP - .06, y, linear(color), feather=True)


def ladder(wood, rope, depth):
    # A rung directly over the sawn stump takes the load to the rails.
    for i in range(-4, 13):
        a = -1.128 + i * .296
        b = a + .065
        profile = [(a, line(a) - depth / 2), (a, line(a) - depth),
                   (b, line(b) - depth), (b, line(b) - depth / 2)]
        for (x, h), (u, k) in zip(profile, profile[1:]):
            points = [(x, -.55, h), (x, .55, h), (u, .55, k), (u, -.55, k)]
            face(wood, points, [(y, p + z) for p, y, z in points],
                 PINE if i % 4 else ASH, Vector((k - h, 0, x - u)))
    # Two flat turns of cord at each edge, hitched under the rail.
    for x in (-.71, 2.39):
        for sign in (-1, 1):
            for turn in (-1, 1):
                a = x + .019 * turn
                path = [(.368 if sign > 0 else .419, -.001), (.81, -.001), (.81, -.084),
                        (.648, -.108), (.543, -.108), (.543, -.051)]
                if turn < 0:
                    path = path[:3]
                for (y, h), (v, k) in zip(path, path[1:]):
                    points = [(u + turn * .018 * j, sign * j, line(u + turn * .018 * j) + z)
                              for u, j, z in [(a, y, h), (a + .024, y, h),
                                              (a + .024, v, k), (a, v, k)]]
                    face(rope, points, [(p, q) for p, q, _ in points], mul(HEMP, 1 if turn > 0 else .74),
                         Vector((0, sign * (h - k), v - y)))


def props(wood, rope, shadow, depth):
    # The broad sides of the oval run across the track.
    rings = [(.2 * math.cos(j * math.pi / 6), .25 * math.sin(j * math.pi / 6))
             for j in range(12)]
    for bm in (wood, shadow):
        rows = [[(x - 1.105, y, h) for x, y in rings] for h in (0, .189)]
        faces = loft(bm, rows, lambda i, j: (.189 * i, .14 * j), cap_end=True)
        for i, f in enumerate(faces):
            _kit.paint(bm, PINE if i == 12 else mul(ASH, .47 + .1 * (i % 4)), [f])
    case(wood, shadow, .17, .57, .439, 1)
    case(wood, shadow, 1.763, 2.213, .709, 2)
    for a, b, half, h in [(-1.18, -1.02, .168, .189), (.29, .51, .596, .439),
                          (1.89, 2.134, .596, .709)]:
        board(rope, (a - .019, -half, h), (b + .025, half, h + .017), 1, HEMP, skip="-z")
        wedge(wood, lambda x: line(x) - depth, a, b, half - .002, h + .017)


def build():
    wood, iron, rope, shadow = (_kit.new_bmesh() for _ in range(4))
    depth = rails(wood, FOOT, LIP, .6)
    deck(wood, iron, shadow, depth)
    ladder(wood, rope, depth)
    props(wood, rope, shadow, depth)
    return ramp("kids-ramp", SIZE, 600, wood, iron, shadow, True,
                [part(rope, "Edge lashings and folded sacks", _kit.cloth(_kit.CLOTH_BURLAP))])
