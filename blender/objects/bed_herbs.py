"""A narrow picking bed of chives, sage and flowering strawberries."""

import math
import random

import bmesh
from mathutils import Vector

from . import _kit
from ._garden import TURN, UP, leaflet, radial, row_shadow, stem, strip
from ._kit import linear, mix, mul

SIZE = (1.25, 0.45, 0.44)
CHIVE = linear("#67855f")
SAGE = linear("#87a18a")
BERRY = linear("#5e8349")


def chives(bm, rng):
    for i in range(30):
        out = radial(i * TURN)
        base = Vector((-0.46, 0, 0)) + out * rng.uniform(0.009, 0.069)
        edge = UP.cross(out) * 0.011
        tip = base + UP * rng.uniform(0.16, 0.355) + out * rng.uniform(0.022, 0.095)
        color = mix(CHIVE, linear("#a3b379"), rng.uniform(0, 0.62))
        if i % 6:
            strip(bm, [base - edge, base + edge, tip], [CHIVE, CHIVE, color])
        else:
            bend = base.lerp(tip, 0.57) + UP * 0.065
            strip(bm, [base - edge, base + edge, bend - edge, bend + edge, tip],
                  [CHIVE, CHIVE, color, color, mul(color, 1.3)])

    for x, y, height in [(-0.549, 0.011, 0.354), (-0.448, -0.037, 0.405), (-0.37, 0.065, 0.32)]:
        top = Vector((x, y, height))
        base = Vector((x * 0.5 - 0.23, y * 0.6, 0))
        stem(bm, [base, top], 0.005, CHIVE)
        # Mauve umbels with the tips of the florets catching the light.
        head = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.029)
        _, tint = _kit.layers(bm)
        for v in head["verts"]:
            for loop in v.link_loops:
                loop[tint] = (*mul(linear("#b280b7"), 1 + 9 * v.co.z), 1)
        bmesh.ops.translate(bm, verts=head["verts"], vec=top)


def sage(bm, rng):
    for i in range(5):
        base = Vector((-0.126, 0, 0)) + radial(i * TURN) * 0.038
        top = base + radial(i * TURN) * 0.075 + UP * rng.uniform(0.138, 0.225)
        stem(bm, [base, top], 0.006, linear("#767751"))
        for j in range(3):
            node = base.lerp(top, 0.23 + j * 0.385)
            for side in (0, math.pi):
                angle = i * TURN + j * math.pi / 2 + side
                leaflet(bm, node, angle, 0.119 - j * 0.014, 0.029 + 0.045 * math.sin(3 * angle + j),
                        0.044, mul(SAGE, rng.uniform(0.75, 1.24)))


def strawberry(bm, rng, x):
    base = Vector((x, 0, 0))
    for i in range(3):
        angle = i * math.tau / 3 + x * 6
        crown = base + radial(angle) * 0.064 + UP * rng.uniform(0.077, 0.147)
        stem(bm, [base, crown], 0.005, BERRY)
        for j in (-1, 0, 1):
            leaflet(bm, crown, angle + j * 1.25, 0.098 if j == 0 else 0.083,
                    rng.uniform(-0.029, 0.062), 0.049, mul(BERRY, rng.uniform(0.81, 1.18)))
    flower = base + Vector((0.015, -0.046, 0.168))
    stem(bm, [base, flower], 0.004, BERRY)
    for j in range(5):
        angle = j * math.tau / 5
        edge = UP.cross(radial(angle)) * 0.016
        lip = flower + radial(angle) * 0.026 + UP * (0.006 + 0.023 * math.sin(angle))
        ivory = linear("#fffaec")
        strip(bm, [flower, lip - edge, lip + edge], [linear("#dac574"), ivory, ivory])


def build():
    rng = random.Random(37)
    leaves, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    chives(leaves, rng)
    sage(leaves, rng)
    for x in (0.164, 0.445):
        strawberry(leaves, rng, x)
    for x, width, height in [(-0.46, 0.18, 0.29), (-0.126, 0.31, 0.22), (0.31, 0.52, 0.13)]:
        row_shadow(shadow, x, 0, width, 0.24, height)
    part = _kit.Part(_kit.to_object(leaves, "picking herbs"), _kit.coat(0.12), shadow_floor=0.64)
    return _kit.Model("bed-herbs", SIZE, 450, [part], shadow, 0.07, cull=False)
