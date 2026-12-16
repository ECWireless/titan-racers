"""Hollyhocks, peonies and starry alliums above lady's mantle."""

from math import cos, sin, sqrt, tau

from mathutils import Vector

from ._garden import TURN, UP, radial, stem
from ._green import FRONT, LEAF, PINK, RIGHT, STEM, WHITE, blade, border, bud, crown, rim, rosette
from ._kit import linear, mix, mul
from ._square import facet

MANTLE = linear("#4a6533")
ROSE = linear("#be365f")
PLUM = linear("#942657")
PURPLE = linear("#935abf")
CREAM = linear("#fff0ce")
HOLLYHOCKS = [(-1.49, 0.77, CREAM), (-0.94, 0.855, ROSE), (-0.62, 0.735, ROSE),
              (0.335, 0.819, CREAM), (0.63, 0.852, ROSE), (1.433, 0.766, CREAM)]
ALLIUMS = [(-1.25, 0.669), (-0.336, 0.616), (0.833, 0.693), (1.56, 0.573)]


def hollyhock(bm, rng, shadow, x, height, color):
    root = crown(shadow, x, rng.uniform(0.126, 0.162), 0.47, 0.345)
    tip = Vector((x + rng.uniform(-0.077, 0.077), 0.061, height))
    stem(bm, [root, tip], [0.014, 0.007], STEM)
    rosette(bm, rng, root, LEAF, 6, 0.246, 0.298, 0.086, shape="broad")
    for side in (-1, 1):
        blade(bm, root.lerp(tip, 0.36 + side * 0.068), RIGHT * (0.177 * side) + FRONT * 0.065,
              0.117, 0.076, LEAF, shape="broad")
    turn = rng.uniform(-0.15, 0.15)
    for j in range(4):
        start = root.lerp(tip, 0.483 + j * 0.132)
        angle = turn + (-1) ** j * rng.uniform(0.31, 0.68)
        n = (FRONT * cos(angle) + RIGHT * sin(angle) + UP * (0.12 + 0.13 * j)).normalized()
        node = start + n * 0.055
        facet(bm, [start - UP * 0.007, start + UP * 0.007, node], [STEM] * 3, angle > 0)
        r = 0.052 - j * 0.003
        # A scalloped disk. Sink the dark veining just behind the ivory eye.
        ring = [node + d * r * (0.84 if k % 2 else 1) + n * 0.01
                for k, d in enumerate(rim(n, j, 10))]
        throat = PLUM if color == ROSE else PINK
        for k, p in enumerate(ring):
            facet(bm, [node, ring[k - 1], p],
                  [throat, color, mix(color, WHITE, 0.18)])
        facet(bm, [node + n * 0.006 + d * 0.014 for d in rim(n, j, 5)], [WHITE] * 5)
    bud(bm, root.lerp(tip, 0.923), tip + RIGHT * 0.037 - UP * 0.02, 0.023, color)
    bud(bm, tip - UP * 0.02, tip - RIGHT * 0.013 + UP * 0.022, 0.018, color)


def allium(bm, rng, shadow, x, height):
    root = crown(shadow, x, rng.uniform(-0.033, 0.021), 0.35, 0.257)
    rosette(bm, rng, root, linear("#395747"), 7, 0.186, 0.35, 0.03)
    center = Vector((x + rng.uniform(-0.044, 0.044), -0.065, height))
    stem(bm, [root, center], [0.01, 0.007], STEM)
    radius = rng.uniform(0.068, 0.082)
    phase = rng.uniform(0, tau)
    # Distribute stars over the sphere, leaving daylight between the spokes.
    for j in range(24):
        z = (j + 0.5) / 12 - 1
        out = radial(phase + j * TURN) * sqrt(1 - z * z) + UP * z
        p = center + out * radius
        side = FRONT.cross(out).normalized() * 0.0026
        normal = ((out if out.y < 0 else -out) + FRONT * 0.17).normalized()
        color = mix(PURPLE, WHITE, rng.uniform(0.09, 0.36) if out.y < 0 else rng.uniform(0, 0.09))
        facet(bm, [center, p - side, p + side], [mul(PURPLE, 0.51), PURPLE, PURPLE])
        for d in (-1, 1):
            axis = (normal + UP * (0.36 * d)).normalized()
            facet(bm, [p + a * (0.018 * d) for a in rim(axis, j, 3)], [color, PURPLE, color])


def peony(bm, rng, center, n, r, color):
    # Broad, overlapping petals in two whorls. Tip the inner petals up
    # more steeply and leave a little of the raspberry heart visible.
    phase = rng.uniform(0, tau)
    for inner in (False, True):
        radius = r * (0.63 if inner else 1)
        lift = r * (0.68 if inner else 0.44)
        hue = mix(color, ROSE, 0.31) if inner else color
        for out in rim(n, phase + (0.57 if inner else 0), 5):
            side = n.cross(out) * radius
            edge = center + out * (radius * 0.76) + n * lift
            tip = center + out * radius + n * (lift + 0.007)
            left = edge - side * 0.67 + n * 0.007
            right = edge + side * 0.67 - n * 0.007
            lip = mix(hue, WHITE, 0.31)
            facet(bm, [center, left, tip], [PLUM, hue, lip])
            facet(bm, [center, tip, right], [PLUM, lip, hue])
    facet(bm, [center + n * (0.275 * r) + d * (r * 0.19) for d in rim(n, phase, 5)],
          [PLUM, ROSE, ROSE, PLUM, ROSE])


def bush(bm, rng, shadow, x, height, color):
    root = crown(shadow, x, -0.014, 0.64, 0.35)
    rosette(bm, rng, root, LEAF, 9, 0.285, 0.303, 0.059)
    for j in (-1, 0, 1):
        p = Vector((x + (0.17 + 0.023 * sin(x * 9 + j)) * j, rng.uniform(-0.149, -0.068),
                    height - abs(j) * rng.uniform(0.035, 0.088) + j * 0.022 * cos(8 * x)))
        stem(bm, [root, p], [0.01, 0.006], STEM)
        for k in range(4):
            out = radial(j + k * TURN) * 0.138
            blade(bm, root.lerp(p, 0.27 + 0.123 * k), out, 0.093, 0.049, LEAF)
        normal = (FRONT + UP * rng.uniform(0.34, 0.9) + RIGHT * (0.59 * j)).normalized()
        peony(bm, rng, p, normal, rng.uniform(0.076, 0.103), color)
        if j:
            start = root.lerp(p, 0.58)
            end = p + RIGHT * (0.105 * j) - UP * 0.031
            stem(bm, [start, end], 0.005, STEM)
            bud(bm, end, end + RIGHT * (0.017 * j) + UP * 0.063, 0.038, ROSE)


def mantle(bm, rng, shadow, x):
    root = crown(shadow, x, rng.uniform(-0.191, -0.156), 0.39, 0.19)
    rosette(bm, rng, root, MANTLE, 8, 0.227, 0.154 + 0.023 * sin(x * 8), 0.071, shape="lobed")
    for j in (-1, 0, 1):
        top = root + Vector((j * 0.094, rng.uniform(-0.074, 0.048), rng.uniform(0.154, 0.242)))
        side = RIGHT * 0.004
        facet(bm, [root - side, root + side, top + side, top - side], [STEM] * 4)
        for k in range(6):
            out = radial(TURN * k + j + x * 6)
            tip = top + out * 0.036 + UP * rng.uniform(0.016, 0.046)
            side = (RIGHT + UP.cross(out) * 0.43) * 0.012
            facet(bm, [top, tip + side, tip - side],
                  [MANTLE, linear("#dfda92"), linear("#e9e3ae")])


def plant(bm, rng, shadow):
    for spire in HOLLYHOCKS:
        hollyhock(bm, rng, shadow, *spire)
    for data in ALLIUMS:
        allium(bm, rng, shadow, *data)
    bush(bm, rng, shadow, -1.04, 0.471, linear("#f39da9"))
    bush(bm, rng, shadow, -0.082, 0.475, PINK)
    bush(bm, rng, shadow, 1.007, 0.492, linear("#ee8999"))
    for x in (-1.516, -1.071, -0.49, -0.101, 0.365, 0.788, 1.46):
        mantle(bm, rng, shadow, x)


def build():
    return border("flower-border-b", 213, plant)
