"""Three stacks of supers on the orchard side of the hedge."""

from math import tau
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import radial, UP
from ._hall import part
from ._kit import linear, mul, weathered
from ._shapes import loft
from ._yard import NEW

SIZE = (2.4, 1.45, 0.7)
DECK = 0.45
START = 0.519
HALF = 0.313
FRONT = Vector((0, -1, 0))
ZINC = linear("#9ba6a6")
SLATE = linear("#586f82")
SAGE = linear("#84967a")
WASH = linear("#e4ddce")
SLOT = linear("#231b15")


def stand(wood, shadow):
    board(shadow, (-1.2, -0.3, 0.4), (1.2, 0.3, DECK), 0, NEW)
    for i, x in enumerate((-1.1, 0, 1.1)):
        for y in (-0.26, 0.26):
            for bm in (wood, shadow):
                board(bm, (x - 0.04, y - 0.04, 0), (x + 0.04, y + 0.04, 0.4),
                      2, weathered(0.45 + 0.1 * i, 0.86 + y * 0.23), skip="-z +z")
    for i, y in enumerate((-0.225, -0.075, 0.075, 0.225)):
        board(wood, (-1.2, y - 0.073, 0.4), (1.2, y + 0.073, DECK),
              0, NEW if i == 2 else weathered(0.62, 0.87 + 0.058 * i))


def super_box(paint, x, bottom, top, color):
    # Chamfered shoulder above a dark, recessed joint. Each box has a
    # scalloped handhold cut into the front and back.
    rings = [[(x + dx * (HALF - d), dy * (0.283 - d), z)
              for dx, dy in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
             for z, d in [(bottom, 0.006), (bottom + 0.008, 0),
                          (top - 0.006, 0), (top, 0.006)]]
    faces = loft(paint, rings, lambda i, j: (0, 0))
    _kit.paint(paint, mul(color, 0.34), faces[:4])
    _kit.paint(paint, color, faces[4:8])
    _kit.paint(paint, mul(color, 1.13), faces[8:])
    for side in (-1, 1):
        shape = [(-0.097, 0), (-0.076, 0.032), (0.076, 0.032), (0.097, 0)]
        points = [(x + u, side * 0.2845, top - 0.086 + h) for u, h in shape]
        face(paint, points, shape, mul(color, 0.34), FRONT * -side)
        edge = [(x + u, side * 0.293, top - 0.079) for u in (-0.097, 0.097)]
        face(paint, [points[0], points[3], *reversed(edge)], shape, mul(color, 1.24), UP)


def entrance(wood, paint, x, color):
    board(paint, (x - HALF, -0.283, DECK), (x + HALF, 0.283, START),
          0, mul(color, 0.74), skip="+z -z")
    board(paint, (x - 0.178, -0.286, 0.481), (x + 0.178, -0.283, 0.507),
          0, SLOT, skip="+y -x +x")
    board(wood, (x - 0.229, -0.35, DECK), (x + 0.229, -0.286, 0.481),
          0, NEW, skip="+y -z")
    board(wood, (x - 0.229, -0.35, DECK), (x + 0.229, -0.3, 0.481),
          0, NEW, skip="+y -y -x +x +z")


def pitched(paint, tin, x, z):
    profile = [(-HALF, 0), (-HALF, 0.036), (0, 0.17), (HALF, 0.036), (HALF, 0)]
    rings = [[(x + u, y, z + h) for u, h in profile] for y in (-0.286, 0.286)]
    faces = loft(paint, rings, lambda i, j: (0, 0), True, True)
    _kit.paint(paint, mul(SAGE, 1.14), faces)
    for h, w in [(0.067, 0.087), (0.095, 0.058)]:
        board(paint, (x - w, -0.288, z + h), (x + w, -0.286, z + h + 0.013),
              0, SLOT, skip="-x +x -z +z +y")
    profile = [(-0.34, 0.026), (-0.34, 0.057), (0, 0.202),
               (0.34, 0.057), (0.34, 0.026), (0, 0.17)]
    rings = [[(x + u, y, z + h) for u, h in profile] for y in (-0.314, 0.314)]
    _kit.paint(tin, linear("#586367"), loft(tin, rings, lambda i, j: (0, 0), True, True))


def build():
    wood, paint, tin, stone, shadow = (_kit.new_bmesh() for _ in range(5))
    stand(wood, shadow)
    rng = Random(815)
    for x, count, height, color in [(-0.82, 2, 0.27, WASH), (0, 3, 0.221, SAGE),
                                    (0.82, 4, 0.186, SLATE)]:
        entrance(wood, paint, x, color)
        z = START
        for i in range(count):
            super_box(paint, x, z, z + height, mul(color, rng.uniform(0.86, 1.14)))
            z += height
        board(shadow, (x - 0.32, -0.283, DECK), (x + 0.32, 0.283, z + 0.074),
              0, color, skip="-z")
        if count == 3:
            pitched(paint, tin, x, z)
            continue
        board(paint, (x - 0.321, -0.29, z), (x + 0.321, 0.29, z + 0.052),
              0, mul(color, 0.77), skip="+z")
        board(tin, (x - 0.33, -0.301, z + 0.052), (x + 0.33, 0.301, z + 0.078),
              0, ZINC if count == 2 else mul(ZINC, 0.61))
        if count == 4:
            # One fieldstone holds the lid against the wind.
            base = Vector((x + 0.043, -0.148, z + 0.078))
            rim = [radial(i * tau / 7) * rng.uniform(0.118, 0.158) for i in range(7)]
            rings = [[base + Vector((p.x * s, p.y * s * 0.69, h)) for p in rim]
                     for s, h in [(1, 0), (1, 0.048), (0.68, 0.109)]]
            _kit.paint(stone, linear("#958b7b"), loft(stone, rings, lambda i, j: (0, 0), cap_end=True))
    parts = [part(wood, "stand and landing boards"), part(paint, "supers", _kit.coat(0.24)),
             part(tin, "folded lids", _kit.coat(0.52)), part(stone, "weight", _kit.concrete())]
    return _kit.Model("beehives", SIZE, 1100, parts, shadow, 0.007, cull=False)
