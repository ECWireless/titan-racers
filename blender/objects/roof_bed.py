"""Roof allotment. Salad hearts, chard, leeks and climbing beans across the bed."""

import random
from math import sin, tau

from mathutils import Vector

from . import _kit
from ._garden import TURN, UP, leaflet, radial, row_shadow, stem, strip
from ._hall import part
from ._kit import coat, linear, mul, new_bmesh
from ._roofs import BED_LENGTH, BED_WIDTH, bed_frame, panel

SIZE = (BED_LENGTH, 1.1, BED_WIDTH)
SOIL = 0.393
HEART = linear("#abc842")
LETTUCE = linear("#6b982e")
BEET = linear("#bd3850")
CHARD = linear("#5d8538")
LEEK = linear("#4c8063")
BEAN = linear("#4e8934")
CANE = linear("#bca06a")


def salad(leaves, root, rng):
    phase = rng.random() * tau
    scale = rng.uniform(0.81, 1.08)
    for j in range(8):
        a = phase + TURN * j
        color = mul(LETTUCE if j < 5 else HEART, rng.uniform(0.77, 1.13))
        # Outer leaves spread flat. The pale heart is nearly upright.
        out = radial(a)
        reach = scale * (0.215 - j * 0.022)
        rise = scale * (0.104 + j * 0.015)
        crown = root + out * reach + UP * rise
        edge = UP.cross(out) * (0.112 - j * 0.008) * scale
        mid = root + out * reach * 0.65 + UP * rise * 0.95
        strip(leaves, [root, mid - edge, mid + edge, crown],
              [mul(color, 0.35), color, mul(color, 1.08), mul(color, 1.38)])


def chard(leaves, root, rng):
    phase = rng.random() * tau
    scale = rng.uniform(0.82, 1.12)
    for j in range(7):
        a = phase + TURN * j
        out = radial(a)
        rise = (0.142 + j * 0.034) * scale
        reach = (0.247 - j * 0.027) * scale
        side = (UP.cross(out) + UP * 0.29 * sin(a * 2)) * scale
        blade = root + out * reach * 0.82 + UP * rise
        color = mul(CHARD, rng.uniform(0.82, 1.45))
        # Red ribs open into a broad blade with one shoulder curled over.
        strip(leaves, [root, blade - side * 0.081, blade + side * 0.076,
                       blade + out * 0.052 - side * 0.054 + UP * 0.063,
                       blade + out * 0.063 + side * 0.013 + UP * 0.092],
              [BEET, mul(color, 0.84), color, mul(color, 1.4), mul(color, 1.16)])


def leeks(leaves, root, rng):
    phase = rng.uniform(-1.6, 1.6)
    scale = rng.uniform(0.69, 1.1)
    for j in range(5):
        out = radial(phase + j * 2.81)
        edge = UP.cross(out) * 0.036
        bend = root + (UP * (0.25 + j * 0.029) + out * (0.064 - j * 0.01)) * scale
        tip = bend + (UP * (j * 0.056 - 0.077) + out * (0.136 - 0.021 * j)) * scale
        color = mul(LEEK, rng.uniform(0.88, 1.36))
        strip(leaves, [root, bend - edge, bend + edge, tip],
              [linear("#c4c67a"), color, color, mul(color, 1.44)])


def beans(poles, leaves, shadow, center, rng, height):
    phase = rng.random() * tau
    tie = center + UP * height
    for i in range(5):
        angle = phase + tau * i / 5
        root = center + radial(angle) * 0.36
        end = tie.lerp(root, -0.095)
        stem(poles, [root, end], [0.012, 0.008], mul(CANE, rng.uniform(0.9, 1.1)), cap=True)
        stem(shadow, [root, tie], 0.043, CANE)
        for j in range(8):
            base = root.lerp(tie, 0.09 + j * 0.112)
            a = angle + (1 if j % 2 else -1) * rng.uniform(0.12, 1.45)
            leaflet(leaves, base, a, rng.uniform(0.124, 0.194), rng.uniform(-0.049, 0.082),
                    0.094 - j * 0.003, mul(BEAN, rng.uniform(0.74, 1.35)))
    stem(poles, [tie - UP * 0.026, tie + UP * 0.013], 0.037, _kit.SACKING_DARK, 5, True)


def build():
    metal, earth, leaves, poles, shadow = (new_bmesh() for _ in range(5))
    frame = bed_frame(metal, shadow, True)
    rng = random.Random(827)
    # Low ridges with dark furrows between them.
    rows = [(-2.185, salad, 6, 0.55), (-1.652, salad, 6, 0.55),
            (-1.087, chard, 5, 0.71), (-0.481, chard, 5, 0.69),
            (0.071, leeks, 8, 0.72), (0.531, leeks, 8, 0.68)]
    a = -2.54
    for x, crop, count, height in rows:
        b = 2 * x - a
        for x0, z0, x1, z1 in ((a, 0.372, x, SOIL), (x, SOIL, b, 0.372)):
            panel(earth, [(x0, -1.24, z0), (x1, -1.24, z1), (x1, 1.24, z1), (x0, 1.24, z0)],
                  mul(linear("#483326"), rng.uniform(0.8, 1.12)))
        row_shadow(shadow, x, 0, 0.4, 2.03, height)
        for j in range(count):
            y = (j + 0.5) * 2.05 / count - 1.025
            root = Vector((x + rng.uniform(-0.043, 0.043), y + rng.uniform(-0.033, 0.033), SOIL - 0.012))
            crop(leaves, root, rng)
        a = b
    panel(earth, [(a, -1.24, 0.372), (2.54, -1.24, 0.372),
                  (2.54, 1.24, 0.372), (a, 1.24, 0.372)], linear("#433328"))
    for x, y, height in ((1.514, -0.54, 0.666), (1.718, 0.552, 0.605)):
        beans(poles, leaves, shadow, Vector((x, y, 0.366)), rng, height)
    return _kit.Model("roof-bed", SIZE, 1800, [
        *frame, part(metal, "washers", coat(0.41)), part(earth, "soil", _kit.concrete()),
        part(poles, "bean canes"), part(leaves, "rows", coat(0.14), 48),
    ], shadow, 0.19, cull=False)
