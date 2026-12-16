"""The gardener's staging. Herbs, a tied tomato and the next sowing."""

from math import pi
from random import Random

import bmesh
from mathutils import Vector

from . import _kit
from ._crates import board
from ._garden import TURN, UP, leaflet, radial, stem, strip
from ._hall import part
from ._kit import linear, mul
from ._square import bloom, turned
from ._sunroom import CREAM, SHELF, bench
from .potting_bench import SAGE, SOIL, ZINC, pots, watering_can

SIZE = (3.3, 1.45, 0.6)
TOP = 0.8
GREEN = linear("#4a7039")
# The pots sit in deep shade, where the warm light takes most of the blue.
CLAY = linear("#c5a5a9")
DAMP = linear("#a78f95")
LIME = linear("#ddc5c4")


def damp_foot(bm, faces, base):
    _, tint = _kit.layers(bm)
    for f in faces:
        for loop in f.loops:
            if loop.vert.co.z < base + 0.001:
                loop[tint] = (*DAMP, 1)


def herbs(bm, root, rng, thyme=False):
    # Opposite pairs, each tier at right angles to the one below.
    for i in range(5):
        angle = TURN * i
        rise = rng.uniform(0.095, 0.174) if thyme else rng.uniform(0.18, 0.283)
        tip = root + radial(angle) * (0.016 * i) + UP * rise
        stem(bm, [root, tip], 0.003 if thyme else 0.005, GREEN)
        for j in range(3):
            node = root.lerp(tip, 0.28 + j * 0.36)
            length = (0.055 if thyme else 0.129) * (1 - 0.16 * j)
            for sign in (0, pi):
                color = linear("#678451" if thyme else "#6a9d33")
                leaflet(bm, node, angle + j * pi / 2 + sign, length,
                        length * rng.uniform(-0.33, 0.65), length * 0.43,
                        mul(color, rng.uniform(0.76, 1.26)))


def parsley(bm, root, rng):
    for i in range(8):
        angle = i * TURN
        crown = root + radial(angle) * (0.013 * i) + UP * rng.uniform(0.116, 0.203)
        stem(bm, [root, crown], 0.003, GREEN)
        for j in (-1, 0, 1):
            leaflet(bm, crown, angle + j * 1.07, 0.068 if j == 0 else 0.053,
                    rng.uniform(-0.023, 0.048), 0.027, mul(GREEN, rng.uniform(0.86, 1.37)))


def chives(bm, root, rng):
    green = linear("#628448")
    for i in range(34):
        out = radial(i * TURN)
        foot = root + out * rng.uniform(0.01, 0.078)
        edge = UP.cross(out) * 0.007
        tip = foot + out * rng.uniform(0.012, 0.087) + UP * rng.uniform(0.14, 0.328)
        strip(bm, [foot - edge, foot + edge, tip], [green, green, mul(green, 1.72)])
    for i in range(3):
        tip = root + radial(i * TURN) * 0.099 + UP * (0.378 - 0.031 * i)
        stem(bm, [root, tip], 0.004, green)
        bloom(bm, tip, UP, 0.032, 5, linear("#b782b6"), i)


def geranium(bm, root, rng):
    for i in range(13):
        out = radial(i * TURN)
        side = UP.cross(out) * 0.069
        tip = root + out * rng.uniform(0.10, 0.155) + UP * rng.uniform(0.062, 0.184)
        stem(bm, [root, tip], 0.004, GREEN)
        mid = tip + out * 0.043 + UP * 0.009
        rim = mid + out * 0.051 - UP * 0.023
        strip(bm, [tip, mid - side, mid + side, rim - side * 0.65, rim + side * 0.65,
                   rim + out * 0.023 - UP * 0.02],
              [mul(GREEN, k) for k in (0.65, 1.15, 1.36, 0.58, 0.71, 1.31)])
    for i in range(3):
        top = root + radial(i * TURN - 0.38) * 0.113 + UP * (0.262 + i * 0.041)
        stem(bm, [root, top], 0.005, GREEN)
        for j in range(3):
            out = radial(j * TURN + i)
            bloom(bm, top + out * 0.034, (out + UP * 0.61).normalized(), 0.044, 5,
                  linear(("#df3452", "#f15a73", "#bc2142")[j]), j, anchor=top)


def tomato(bm, root):
    cane = root + Vector((0.019, 0.008, 0))
    stem(bm, [cane, cane + UP * 0.421], 0.008, linear("#bc9961"), 4, True)
    stem(bm, [root, root + UP * 0.38], 0.006, GREEN)
    for z in (0.107, 0.305):
        turned(bm, [(0.019, z), (0.019, z + 0.017)], 5, [CREAM], root.lerp(cane, 0.5))
    for i in range(8):
        angle = i * TURN + 0.57
        base = root + UP * (0.066 + i * 0.038)
        tip = base + radial(angle) * (0.143 - i * 0.009) + UP * 0.049
        stem(bm, [base, tip], 0.004, GREEN)
        for j in (-1, 0, 1):
            leaflet(bm, base.lerp(tip, 0.57 if j else 1), angle + j * 1.2,
                    0.084, -0.025 if j else 0.014, 0.036, mul(GREEN, 0.87 + i * 0.064))
        if i in (0, 2, 4, 5):
            center = tip - UP * 0.034
            ball = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.042)
            color = linear("#b82c29" if i < 4 else "#97af45")
            _kit.paint(bm, color, {f for v in ball["verts"] for f in v.link_faces})
            bmesh.ops.translate(bm, verts=ball["verts"], vec=center)


def tray(bm, center):
    for z, r, color in [(0, 0.164, SAGE), (0.052, 0.173, mul(SAGE, 1.32))]:
        board(bm, center + Vector((-0.222, -r, z)), center + Vector((0.222, r, 0.052 if not z else 0.073)),
              0, color, top=SOIL, skip="+z" if not z else "-z")


def build():
    wood, pots_bm, zinc, leaves, shadow = (_kit.new_bmesh() for _ in range(5))
    bench(wood, shadow, SIZE[0], TOP, staging=True)
    rng = Random(887)
    # Reuse the garden can at half scale. Its handle clears the apron.
    watering_can(zinc)
    for v in zinc.verts:
        v.co = (v.co - Vector((-0.562, -0.039, 0.85))) * 0.46 + Vector((-0.51, -0.16, SHELF))
    pots(pots_bm, -1.13, -0.132, SHELF, 0.074, 3, CLAY)
    damp_foot(pots_bm, pots_bm.faces, SHELF)
    tray(pots_bm, Vector((0.96, -0.067, SHELF)))
    for i, (plant, x, y, r, h, color) in enumerate([
        (herbs, -1.39, -0.063, 0.144, 0.217, CREAM),
        (chives, -0.991, 0.07, 0.113, 0.183, ZINC),
        (parsley, -0.645, -0.096, 0.124, 0.159, mul(CLAY, 0.84)),
        (geranium, -0.175, 0.013, 0.166, 0.248, CLAY),
        (herbs, 0.278, -0.078, 0.108, 0.132, mul(CLAY, 1.18)),
        (tomato, 0.71, 0.038, 0.153, 0.236, mul(CLAY, 0.93)),
    ]):
        center = Vector((x, y, TOP))
        profile = [(r * 0.68, 0), (r * 0.91, h - 0.045), (r, h - 0.04),
                   (r, h), (r * 0.87, h - 0.012)]
        bm = zinc if i < 2 else pots_bm
        if bm is pots_bm:
            tones = [color, mul(color, 0.72), _kit.mix(color, LIME, 0.56), LIME]
        else:
            tones = [mul(color, k) for k in (1, 0.62, 1.16, 1.32)]
        faces = turned(bm, profile, 8, tones, center)
        if bm is pots_bm:
            damp_foot(bm, faces[:8], TOP)
        _kit.paint(bm, SOIL, [bm.faces.new([f.verts[3] for f in faces[-8:]])])
        root = center + UP * (h - 0.015)
        if plant == tomato:
            tomato(leaves, root)
        elif plant == herbs:
            herbs(leaves, root, rng, thyme=i == 4)
        else:
            plant(leaves, root, rng)
        turned(shadow, [(r * 0.82, 0), (r * 0.91, h + (0.28 if i in (1, 3, 5) else 0.135))],
               4, [], center, True)
    center = Vector((1.265, -0.053, TOP))
    tray(pots_bm, center)
    board(shadow, (1.05, -0.22, TOP), (1.48, 0.113, TOP + 0.089), 0, SAGE)
    for i in range(4):
        for j in range(3):
            foot = center + Vector((0.098 * (i - 1.5), 0.098 * (j - 1), 0.072))
            tip = foot + UP * rng.uniform(0.052, 0.096)
            stem(leaves, [foot, tip], 0.003, GREEN)
            for a in (0, pi):
                leaflet(leaves, tip, a + i * 0.57 + j, 0.042, 0.019, 0.017, linear("#86aa49"))
    parts = [part(wood, "Slatted staging"), part(pots_bm, "Clay and trays", _kit.coat(0.16), 42),
             part(zinc, "Glaze and zinc", _kit.coat(0.47), 49),
             part(leaves, "Garden plants", _kit.coat(0.19), False)]
    return _kit.Model("plant-staging", SIZE, 2400, parts, shadow, 0.005, cull=False)
