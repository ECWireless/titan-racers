"""A trailing ivy on a pair of forged shelf brackets."""

from math import cos, sin
from random import Random

from mathutils import Vector

from . import _garden, _kit
from ._crates import board
from ._hall import part
from ._kit import linear, mul
from ._living import PINE, books, picture, vessel
from ._square import facet
from ._yard import IRON

SIZE = (1.2, 0.9, 0.26)
TOP = 0.5
GREENS = [linear(c) for c in ("#4a733d", "#768c41", "#335939")]


def ivy(bm):
    rng = Random(404)

    def leaf(root, angle, length, i):
        axis = Vector((sin(angle), rng.uniform(-0.14, 0.12), -cos(angle))) * length
        across = Vector((cos(angle), rng.uniform(-0.28, 0.28), sin(angle))) * length
        mid = root + axis * 0.32
        tip = root + axis
        c = GREENS[i % 3]
        # Paired lobes, a fold at the central vein and a single drawn point.
        for sign in (-1, 1):
            lobes = [root, root + sign * across * 0.32 - axis * 0.1,
                     mid + sign * across * 0.5, tip]
            colors = [mul(c, k) for k in (0.56, 1.1, 1 + sign * 0.22, 0.81)]
            for reverse in (False, True):
                facet(bm, lobes, colors, reverse)

    root = Vector((-0.455, 0.007, 0.636))
    for i, (reach, bottom, count) in enumerate([(-0.064, 0.263, 6), (0.009, 0.13, 8),
                                                (0.104, 0.207, 7)]):
        path = [root, root + Vector((reach * 0.52, -0.064, 0.053)),
                root + Vector((reach, -0.111, 0.013))]
        for j in range(count - 2):
            t = (j + 1) / (count - 2)
            path.append(Vector((root.x + reach + 0.019 * sin(5 * t + i),
                                -0.106 + 0.004 * cos(4 * t), 0.649 + (bottom - 0.649) * t)))
        _garden.stem(bm, path, 0.0036, GREENS[2])
        for j, p in enumerate(path[1:]):
            angle = (-1 if j % 2 else 1) * rng.uniform(0.58, 1.17)
            if j == 0:
                angle = 2.87 - i * 0.32
            if j == count - 1:
                angle = 0.18
            leaf(p, angle, rng.uniform(0.065, 0.091), i + j)
    for i in range(5):
        tip = root + Vector(((i - 2) * 0.027, 0.036 * sin(i), 0.077 + 0.023 * cos(i)))
        _garden.stem(bm, [root, tip], 0.003, GREENS[0])
        leaf(tip, (i - 2) * 0.74, 0.087, i)


def build():
    wood, fittings, plant, pots, shadow = (_kit.new_bmesh() for _ in range(5))
    for bm in (wood, shadow):
        board(bm, (-0.6, -0.09, TOP - 0.03), (0.6, 0.13, TOP), 0, PINE, skip="+y")
    for x in (-0.365, 0.365):
        board(fittings, (x - 0.018, 0.111, 0.055), (x + 0.018, 0.13, 0.469),
              2, IRON, skip="+y +z")
        board(fittings, (x - 0.018, -0.076, 0.455), (x + 0.018, 0.111, 0.469),
              1, IRON, skip="+y +z")
        _garden.stem(fittings, [Vector((x, 0.116, 0.105)), Vector((x, -0.059, 0.463))],
                     0.014, IRON, sides=4)
    vessel(pots, -0.455, 0.007, TOP, True)
    vessel(pots, -0.247, 0.013, TOP)
    books(fittings, -0.137, -0.07, TOP, 0.329, 9, 0.331, 13)
    books(fittings, 0.263, -0.057, TOP, 0.04, 1, 0.321, 3, -0.246)
    picture(fittings, 0.45, 0.06, TOP)
    ivy(plant)
    board(shadow, (-0.31, -0.07, TOP), (0.286, 0.1, 0.769), 0, PINE)
    board(shadow, (-0.55, -0.099, 0.32), (-0.36, 0.067, 0.724), 0, PINE)
    parts = [part(wood, "Shelf"), part(fittings, "Brackets and books", _kit.coat(0.15)),
             part(pots, "Stoneware", _kit.coat(0.38), 50),
             part(plant, "Ivy", _kit.coat(0.1))]
    return _kit.Model("wall-shelf", SIZE, 700, parts, shadow, 0.023, ground=False, cull=False)
