"""The long bed between the playground and the chalked path."""

import math
import random

from mathutils import Vector

from . import _kit, _shapes
from ._garden import TURN, UP, leaflet, radial, row_shadow, stem, strip
from ._kit import linear, mix, mul
from ._play import beam

SIZE = (7.9, 1.65, 1.3)
CABBAGE = linear("#659181")
BUTTER = linear("#9daf59")
BRONZE = linear("#8d4e50")
PEA = linear("#77954e")
BEAN = linear("#668744")
CANE = linear("#bcab7e")
STRING = linear("#dfcfac")
ZINC = linear("#96a19f")


def rosette(bm, rng, base, scale, crop):
    cabbage = crop == CABBAGE
    start = rng.random() * math.tau
    hue = mix(crop, linear("#abbd80"), rng.uniform(0, 0.12))
    heart = linear("#a7bc87") if cabbage else linear("#c7ce77")
    for i in range(11 if cabbage else 8):
        # The oldest leaves flare out low. The young ones fold inward
        # around a pale heart, with bronze still showing at the lip.
        age = i / (10 if cabbage else 7)
        radius = scale * (1 - 0.71 * age)
        height = scale * (0.46 + 0.67 * age) * rng.uniform(0.91, 1.09)
        out = radial(start + i * TURN + rng.uniform(-0.2, 0.2))
        edge = UP.cross(out) * scale * (0.49 - 0.19 * age)
        shoulder = base + out * (radius * (0.59 + 0.74 * age)) + UP * (height * 0.63)
        top = base + out * radius + UP * height
        if cabbage and i >= 7:
            top -= out * radius * 0.72
        color = mul(mix(hue, heart, age ** 3 * 0.68), rng.uniform(0.8, 1.14))
        lip = mix(color, crop, 0.6) if crop == BRONZE else mul(color, 1.22)
        curl = UP * scale * rng.uniform(-0.08, 0.11)
        points = [base, shoulder - edge, shoulder + edge + curl,
                  top - edge * 0.57 + curl, top + edge * 0.64]
        colors = [mul(color, 0.52), color, mul(color, 0.87), lip, lip]
        if cabbage and i < 7:
            points.append(top + UP * (0.13 * scale) + out * (0.04 * scale))
            colors.append(mul(lip, 1.12))
        strip(bm, points, colors)


def leeks(bm, rng, base):
    angle = rng.uniform(-0.95, 0.95)
    height = rng.uniform(0.36, 0.54)
    for i in range(5):
        side = (-1) ** i
        out = radial(angle + rng.uniform(-0.32, 0.32)) * side
        edge = radial(angle + 0.79 + i * 0.27) * rng.uniform(0.019, 0.027)
        bend = base + out * 0.048 + UP * (height * (0.45 + i * 0.065))
        tip = base + out * (0.184 - i * 0.038) + UP * height * (0.66 + i * 0.085)
        color = mix(linear("#537863"), linear("#90a97a"), rng.random())
        foot = linear("#c9cf99")
        strip(bm, [base - edge * 0.48, base + edge * 0.48, bend - edge, bend + edge,
                   tip + edge * rng.uniform(-1.6, 1.6)], [foot, foot, color, color, mul(color, 1.2)])


def chard(bm, rng, base):
    start = rng.random() * math.tau
    for i in range(6):
        out = radial(start + TURN * i)
        height = (0.21 + 0.034 * i) * rng.uniform(0.9, 1.14)
        edge = UP.cross(out) * rng.uniform(0.065, 0.091)
        tip = base + out * (0.21 - 0.033 * i) + UP * height
        neck = base.lerp(tip, 0.34) + UP * 0.012
        belly = base.lerp(tip, 0.7) + UP * 0.034
        red = linear("#bd4354")
        green = mix(linear("#476e47"), linear("#779051"), rng.random())
        strip(bm, [base - edge * 0.15, base + edge * 0.15, neck - edge * 0.12,
                   neck + edge * 0.12, belly - edge, belly + edge + UP * 0.024, tip],
              [red, red, red, red, green, mul(green, 0.86), mul(green, 1.27)])


def peas(bm, wood, rng):
    for i in range(7):
        base = Vector((1.58 + 0.34 * (i % 2), -0.45 + i * 0.15, 0))
        bend = base + Vector((0.06 * (-1) ** i, rng.uniform(-0.06, 0.06), 0.31))
        top = bend + Vector((rng.uniform(-0.12, 0.12), 0.045, rng.uniform(0.23, 0.36)))
        bark = _kit.weathered(0.53, 0.55)
        stem(wood, [base, bend, top], [0.012, 0.008, 0.003], bark)
        for side in (-1, 1):
            twig = bend + Vector((side * rng.uniform(0.09, 0.18), -0.065, rng.uniform(0.1, 0.24)))
            stem(wood, [bend, twig], [0.006, 0.002], bark)
        shoot = [base, bend - Vector((0.018, 0, 0)), top - Vector((0, 0.055, 0.049))]
        stem(bm, shoot, 0.006, PEA)
        for segment, t in [(0, 0.28), (0, 0.56), (0, 0.88), (1, 0.37), (1, 0.78)]:
            node = shoot[segment].lerp(shoot[segment + 1], t)
            angle = rng.random() * math.tau
            for side in (-1, 1):
                leaflet(bm, node, angle + side * 1.19, rng.uniform(0.086, 0.137),
                        rng.uniform(0.018, 0.08), 0.046, mul(PEA, rng.uniform(0.73, 1.25)))
        if i in (0, 2, 5):
            for side in (-1, 1):
                leaflet(bm, shoot[-1], -1.5 + side * 0.8, 0.036, 0.044, 0.026, linear("#fff8eb"))


def beans(bm, wood, shadow, rng):
    ridge = 3.16
    height = 1.41
    ends = [Vector((ridge, y, height)) for y in (-0.575, 0.575)]
    ridge_faces = _shapes.tube(wood, ends, 0.018, 5, cap_start=True, cap_end=True)
    _kit.paint(wood, CANE, ridge_faces)
    _shapes.tube(shadow, ends, 0.018, 3)
    for y in (-0.442, -0.15, 0.15, 0.439):
        crossing = Vector((ridge, y, height - 0.037))
        stem(bm, [crossing - UP * 0.022, crossing + UP * 0.048], 0.038, linear("#846a4b"), 4)
        turn = Vector((0.004, 0, 0.013))
        stem(bm, [crossing - turn, crossing + turn], 0.05, linear("#ad936d"))
        for side in (-1, 1):
            foot = Vector((ridge + side * rng.uniform(0.48, 0.565), y + rng.uniform(-0.019, 0.019), 0))
            tie = crossing + Vector((0, side * 0.012, 0))
            top = foot.lerp(tie, rng.uniform(1.078, 1.175))
            stem(wood, [foot, top], [0.016, 0.011], mul(CANE, rng.uniform(0.76, 1.15)), 4, True)
            stem(shadow, [foot, top], 0.016, CANE)
            # One turn of a young shoot, with a pair of leaves at each node.
            reach = rng.uniform(0.26, 0.37)
            start = rng.random() * math.tau
            path = [foot.lerp(tie, reach * j / 3) + radial(start + j * 2.1) * 0.03 for j in range(4)]
            stem(bm, path, 0.007, BEAN)
            for j, node in enumerate(path[1:]):
                for turn in (-1, 1):
                    leaflet(bm, node, start + j * TURN + turn * 1.28, 0.158 - 0.018 * j,
                            rng.uniform(-0.046, 0.064), 0.074, mul(BEAN, rng.uniform(0.82, 1.34)))


def tools(wood, metal, cord, shadow):
    for y in (-0.53, 0.53):
        beam(wood, (-1.95, y, 0), (-1.95, y, 0.18), 0.029, 0.029, _kit.weathered(0.42))
    stem(cord, [Vector((-1.95, y, 0.12)) for y in (-0.53, 0.53)], 0.003, STRING)

    # Three tines in the soil, with the worn handle leaning toward the path.
    for dx in (-0.04, 0, 0.04):
        stem(metal, [Vector((1.16 + dx, -0.42, 0)), Vector((1.16 + dx, -0.4, 0.09))],
             0.006, _kit.STEEL)
    beam(metal, (1.11, -0.4, 0.09), (1.21, -0.4, 0.09), 0.014, 0.02, _kit.STEEL)
    stem(metal, [Vector((1.16, -0.4, 0.09)), Vector((1.16, -0.38, 0.16))], 0.011, _kit.STEEL, 4)
    stem(wood, [Vector((1.16, -0.38, 0.15)), Vector((1.16, -0.33, 0.31))],
         [0.017, 0.023], _kit.weathered(0.29), 6, True)

    def can(x, z):
        return Vector((-0.34 + x, -0.27 + x * 0.22, z))

    # Rolled rim around a recessed dark mouth, arched bail and side grip.
    _shapes.tube(shadow, [can(0, 0), can(0, 0.265)], 0.135, 6, cap_end=True)
    profile = [(0, 0.138), (0.25, 0.129), (0.265, 0.136), (0.265, 0.091), (0.24, 0.091)]
    rings = [[can(0, z) + radial(i * math.tau / 9) * r for i in range(9)] for z, r in profile]
    body = _shapes.loft(metal, rings, lambda i, j: (0, 0), cap_end=True)
    _kit.paint(metal, ZINC, body)
    _kit.paint(metal, linear("#374342"), body[-1:])
    stem(metal, [can(x, z) for x, z in [(-0.115, 0.25), (-0.108, 0.337), (-0.062, 0.387),
                                      (0.063, 0.387), (0.11, 0.34), (0.115, 0.25)]], 0.012, ZINC, 4)
    stem(metal, [can(x, z) for x, z in [(-0.12, 0.22), (-0.209, 0.207), (-0.213, 0.096),
                                      (-0.125, 0.054)]], 0.012, ZINC, 4)
    stem(metal, [can(0.088, 0.06), can(0.36, 0.28), can(0.392, 0.306)],
         [0.043, 0.016, 0.052], ZINC, 6, True)


def build():
    rng = random.Random(23)
    leaves, wood, metal, cord, shadow = [_kit.new_bmesh() for _ in range(5)]
    for x, crop in [(-3.68, CABBAGE), (-3.23, CABBAGE), (-1.53, BUTTER),
                    (-1.18, BRONZE), (-0.83, BUTTER)]:
        cabbage = crop == CABBAGE
        rows = (-0.39, 0, 0.39) if cabbage else (-0.435, -0.145, 0.145, 0.435)
        for y in rows:
            if crop == BRONZE and y == 0.145:
                continue
            base = Vector((x + rng.uniform(-0.015, 0.015), y + rng.uniform(-0.01, 0.01), 0))
            scale = rng.uniform(0.17, 0.21) if cabbage else rng.uniform(0.127, 0.16)
            rosette(leaves, rng, base, scale, crop)
    for x, count in [(-2.72, 6), (-2.38, 5)]:
        for i in range(count):
            leeks(leaves, rng, Vector((x, -0.43 + 0.17 * i, 0)))
    for x in (0.3, 0.73):
        for y in (-0.365, 0.01, 0.38):
            chard(leaves, rng, Vector((x + 0.045 * math.sin(9 * y + x), y, 0)))
    peas(leaves, wood, rng)
    beans(leaves, wood, shadow, rng)
    tools(wood, metal, cord, shadow)
    for x, width, height in [(-3.46, 0.72, 0.19), (-2.55, 0.51, 0.35), (-1.18, 0.93, 0.14),
                             (0.51, 0.64, 0.29), (1.75, 0.52, 0.44)]:
        row_shadow(shadow, x, 0, width, 1.02, height)
    parts = [
        _kit.Part(_kit.to_object(leaves, "crops", 70.0), _kit.coat(0.13), shadow_floor=0.64),
        _kit.Part(_kit.to_object(wood, "canes and handles", False), _kit.timber()),
        _kit.Part(_kit.to_object(metal, "watering can and fork", 55.0), _kit.coat(0.46)),
        _kit.Part(_kit.to_object(cord, "seed line"), _kit.cloth()),
    ]
    return _kit.Model("bed-planting", SIZE, 3000, parts, shadow, 0.12, cull=False)
