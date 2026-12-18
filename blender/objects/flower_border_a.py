"""Foxgloves and delphiniums above catmint, oxeye daisies and lamb's ear."""

from math import cos, sin, tau

from mathutils import Vector

from ._garden import UP, radial, stem
from ._green import FRONT, LEAF, PINK, RIGHT, STEM, WHITE, blade, border, bud, crown, rim, rosette
from ._kit import linear, mix, mul
from ._square import facet

SILVER = linear("#667b66")
MINT = linear("#415f51")
BLUE = linear("#516ccf")
LILAC = linear("#9585cd")
BUTTER = linear("#f5da63")

# Roots, tip heights and lean. The two loose drifts of blue have different
# rhythms, with a single white foxglove between them.
SPIRES = [(-1.51, 0.774, 0.065, PINK), (-1.22, 0.856, 0.04, PINK),
          (-0.658, 0.715, -0.032, BLUE), (-0.40, 0.849, -0.018, BLUE),
          (0.10, 0.79, 0.026, WHITE), (0.63, 0.86, -0.07, PINK),
          (1.16, 0.827, 0.063, BLUE), (1.51, 0.714, -0.039, BLUE)]


def bell(bm, node, out, r, color):
    # The hood hangs down from the stem. Push the lower lip farther out
    # than the roof and paint a wine-colored throat inside the pale rim.
    mouth = node + (out * 1.88 - UP * 0.93) * r
    ring = [mouth + (d - out * (0.49 * d.z)) * r for d in rim(out, -tau / 4, 5)]
    throat = mouth - out * (r * 0.57)
    pale = mix(color, WHITE, 0.48)
    for j, p in enumerate(ring):
        facet(bm, [node, p, ring[j - 1]], [mul(color, 0.58), color, color])
        facet(bm, [throat, ring[j - 1], p], [linear("#8b2b58"), pale, pale])


def larkspur(bm, start, out, r, color):
    # Five lobes and the contrasting white bee in the center.
    n = (out + FRONT * 0.55 + UP * 0.23).normalized()
    node = start + out * (r * 0.89)
    facet(bm, [start - UP * 0.008, start + UP * 0.008, node], [STEM] * 3, out.x > 0)
    center = node + n * 0.009
    ring = [center + d * r * (0.66 if j % 2 else 1) + n * 0.008
            for j, d in enumerate(rim(n, 0.34, 10))]
    for j, p in enumerate(ring):
        facet(bm, [node, ring[j - 1], p],
              [mul(color, 0.53), color, mix(color, WHITE, 0.21)])
    facet(bm, [center + d * (0.31 * r) for d in rim(n, 0.4, 3)], [WHITE] * 3)


def spire(bm, rng, shadow, x, height, lean, color):
    blue = color == BLUE
    root = crown(shadow, x, rng.uniform(0.124, 0.18), 0.44, 0.36)
    top = Vector((x + lean, root.y - rng.uniform(0.027, 0.12), height))
    stem(bm, [root, top], [0.012, 0.005], STEM)
    rosette(bm, rng, root, MINT if blue else LEAF, 8, 0.234, 0.31,
            0.048 if blue else 0.074, shape="pointed" if blue else "broad")
    for side in (-1, 1):
        blade(bm, root.lerp(top, 0.41 + side * 0.086), RIGHT * (side * 0.137) + FRONT * 0.04,
              0.116, 0.032, LEAF)
    phase = rng.uniform(-0.31, 0.31)
    for j in range(7):
        t = j / 6
        node = root.lerp(top, 0.535 + t * 0.366)
        a = phase + (-1) ** j * (1.04 if j % 3 else 0.31)
        out = FRONT * cos(a) + RIGHT * sin(a)
        tint = mix(color, WHITE, rng.uniform(0, 0.12))
        if blue:
            larkspur(bm, node, out, 0.056 - t * 0.019, tint)
        else:
            bell(bm, node, out, 0.039 - t * 0.014, tint)
    for j in range(3):
        p = root.lerp(top, 0.919 + j * 0.0405)
        bud(bm, p, p + RIGHT * ((-1) ** j * (0.034 - 0.012 * j)) + UP * 0.022,
            0.019 - 0.003 * j, color)


def daisies(bm, rng, shadow, x, height):
    root = crown(shadow, x, rng.uniform(-0.081, -0.024), 0.4, 0.26)
    rosette(bm, rng, root, LEAF, 10, 0.2, 0.224, 0.038)
    for j in (-1, 0, 1):
        p = Vector((x + j * 0.129 + rng.uniform(-0.027, 0.027), rng.uniform(-0.21, -0.132),
                    height - abs(j) * rng.uniform(0.046, 0.094)))
        stem(bm, [root, p], [0.006, 0.004], STEM)
        normal = (FRONT + UP * rng.uniform(0.24, 1.21) + RIGHT * (0.57 * j)).normalized()
        radius = rng.uniform(0.047, 0.059)
        for out in rim(normal, rng.random(), 9):
            edge = normal.cross(out) * (radius * 0.23)
            base = p + out * (radius * 0.12)
            end = p + out * radius + normal * rng.uniform(-0.007, 0.005)
            facet(bm, [base - edge * 0.43, end - edge, end + edge, base + edge * 0.43],
                  [mul(WHITE, 0.78), WHITE, WHITE, mul(WHITE, 0.78)])
        facet(bm, [p + normal * 0.004 + d * (radius * 0.36) for d in rim(normal, 0, 6)],
              [BUTTER] * 6)


def catmint(bm, rng, shadow, x):
    root = crown(shadow, x, rng.uniform(-0.198, -0.161), 0.36, 0.205)
    rosette(bm, rng, root, MINT, 10, 0.208, 0.175, 0.051)
    for j in range(5):
        top = root + Vector(((j - 2) * 0.072, rng.uniform(-0.105, 0.074),
                             rng.uniform(0.213, 0.307) - 0.022 * abs(j - 2)))
        side = RIGHT * 0.004
        neck = root.lerp(top, 0.64)
        facet(bm, [root - side, root + side, neck + side, neck - side], [STEM] * 4)
        tint = mix(LILAC, BLUE, rng.uniform(0.06, 0.68))
        for k in range(3):
            base = neck.lerp(top, k * 0.27)
            tip = neck.lerp(top, k * 0.27 + 0.46)
            edge = (RIGHT + radial(j * 2.41 + k + x) * 0.39) * (0.018 - k * 0.003)
            middle = base.lerp(tip, 0.72)
            facet(bm, [base, middle + edge - UP * 0.005, tip, middle - edge],
                  [mul(tint, 0.52), tint, mix(tint, WHITE, 0.28), tint])


def plant(bm, rng, shadow):
    for spire_data in SPIRES:
        spire(bm, rng, shadow, *spire_data)
    for x, h in [(-1.39, 0.46), (-0.925, 0.485), (0.365, 0.45), (0.91, 0.482)]:
        daisies(bm, rng, shadow, x, h)
    for x in (-1.54, -1.14, -0.44, -0.063, 0.706, 1.49):
        catmint(bm, rng, shadow, x)
    root = crown(shadow, 1.16, -0.171, 0.39, 0.21)
    rosette(bm, rng, root, SILVER, 11, 0.221, 0.177, 0.061, shape="broad")


def build():
    return border("flower-border-a", 452, plant)
