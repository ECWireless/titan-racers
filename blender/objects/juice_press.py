"""A timber-framed screw press. The juice runs south to a coopered pail."""

import math
from random import Random

from mathutils import Vector

from . import _kit, _play, _shapes
from ._crates import board, face
from ._garden import UP, radial
from ._hall import part
from ._orchard import IRON, PINE
from ._square import turned

SIZE = (1.3, 1.8, 0.9)
CENTER = Vector((0, 0.097, 0))
OAK = _kit.weathered(0.48, 0.77)
STEEL = _kit.linear("#828888")


def basket(wood, iron):
    # The narrow splits drain against a dark inner lining. Stagger the
    # cut ends a little above the follower.
    rng = Random(584)
    turned(wood, [(0.282, 0.391), (0.282, 0.984)], 20, [_kit.linear("#34251e")] * 2, CENTER, True)
    for j in range(20):
        d = radial(math.tau * j / 20)
        u = UP.cross(d)
        top = rng.uniform(0.988, 1.004)
        color = PINE if j in (8, 16) else _kit.weathered(rng.uniform(0.18, 0.69), rng.uniform(0.74, 1.22))
        rings = [[CENTER + d * r + u * w + UP * z
                  for r, w in [(0.274, -0.041), (0.303, -0.043), (0.303, 0.043), (0.274, 0.041)]]
                 for z in (0.39, top)]
        faces = _shapes.loft(wood, rings, lambda i, k: (i * 0.6, k * 0.08), cap_end=True)
        _kit.paint(wood, color, faces)
        _kit.paint(wood, _kit.mul(color, 1.25), faces[-1:])
    for h in (0.472, 0.87):
        turned(iron, [(0.312, h), (0.312, h + 0.051)], 20, [IRON], CENTER)
        for j in range(0, 20, 2):
            v = radial(math.tau * j / 20)
            p = CENTER + v * 0.313 + UP * (h + 0.025)
            uv = [(-0.012, 0), (0, -0.012), (0.012, 0), (0, 0.012)]
            face(iron, [p + UP * z + UP.cross(v) * x for x, z in uv], uv, STEEL, v)
    turned(wood, [(0.267, 0.975), (0.267, 1.026)], 14, [OAK, OAK], CENTER, True)
    board(wood, (-0.226, 0.01, 1.026), (0.226, 0.184, 1.094), 0, PINE)


def screw(iron, wood):
    for low, high, radius in [(1.094, 1.15, 0.094), (1.15, 1.697, 0.045),
                              (1.391, 1.429, 0.107), (1.606, 1.642, 0.108), (1.683, 1.8, 0.078)]:
        turned(iron, [(radius, low), (radius, high)], 10, [IRON, IRON], CENTER, True)
    # A continuous raised helical thread under the captive nut.
    thread = []
    for i in range(51):
        p = CENTER + UP * (1.135 + i * 0.0056)
        d = radial(math.tau * i / 10)
        thread.append([p + d * 0.041 + UP * 0.015, p + d * 0.067, p + d * 0.041 - UP * 0.015])
    faces = _shapes.loft(iron, thread, lambda i, j: (0, 0))
    _kit.paint(iron, STEEL, faces)
    # A sliding wooden tommy bar with a stop on either end.
    axis = radial(-0.315)
    line = [CENTER + UP * 1.745 + axis * x for x in (-0.615, -0.583, -0.56, 0.527, 0.55, 0.58)]
    _kit.paint(wood, _kit.weathered(0.34, 1.16),
               _shapes.tube(wood, line, [0.044, 0.044, 0.028, 0.028, 0.044, 0.044], 8, True, True))


def pail(wood, iron):
    center = Vector((0, -0.337, 0))
    profile = [(0.086, 0.128), (0.111, 0.324), (0.1, 0.324), (0.078, 0.147)]
    turned(wood, profile, 12, [PINE, OAK, _kit.mul(OAK, 0.75), OAK], center, True)
    for z, r in [(0.154, 0.092), (0.284, 0.109)]:
        turned(iron, [(r, z), (r + 0.002, z + 0.019)], 12, [IRON], center)
    path = [center + Vector((0.113 * math.cos(a), -0.102 * math.sin(a), 0.294 - 0.052 * math.sin(a)))
            for a in [math.pi * i / 8 for i in range(9)]]
    _kit.paint(iron, STEEL, _shapes.tube(iron, path, 0.005, 4))


def build():
    wood, iron, shadow = (_kit.new_bmesh() for _ in range(3))
    for side in (-1, 1):
        x = 0.521 * side
        board(wood, (x - 0.129, -0.443, 0), (x + 0.129, 0.45, 0.311), 1, OAK, skip="-z")
        _play.beam(wood, (x, 0.097, 0.312), (x, 0.097, 1.608), 0.176, 0.192,
                   _kit.weathered(0.36 + 0.24 * side), bevel=0.011)
        for z in (0.138, 1.517):
            y = -0.45 if z < 1 else -0.038
            pin = [Vector((x, y + 0.02, z)), Vector((x, y, z))]
            _kit.paint(iron, IRON, _shapes.tube(iron, pin, 0.039, 6, cap_end=True))
        # Stop boards either side of the recessed pail shelf.
        a, b = sorted((side * 0.132, side * 0.392))
        board(wood, (a, -0.447, 0.128), (b, -0.222, 0.311), 0, _kit.weathered(0.56))
        board(wood, (x - 0.12, -0.45, 0.311), (x + 0.12, 0.448, 0.388), 1, _play.OLD)
        board(shadow, (x - 0.09, -0.003, 0.39), (x + 0.09, 0.197, 1.42), 2, OAK)
    board(wood, (-0.392, -0.449, 0), (0.392, 0.45, 0.128), 0, _play.OLD, skip="-z")
    board(wood, (-0.392, -0.222, 0.128), (0.392, 0.45, 0.311), 0, OAK)
    board(wood, (-0.401, -0.224, 0.311), (0.401, 0.45, 0.39), 0, _kit.weathered(0.52))
    board(wood, (-0.646, -0.018, 1.42), (0.646, 0.212, 1.61), 0, OAK)
    # Folded outlet, open up the middle.
    for x, w, h in [(0, 0.118, 0.014), (-0.056, 0.012, 0.052), (0.056, 0.012, 0.052)]:
        _play.beam(iron, (x, -0.21, 0.372 + h / 2), (x, -0.357, 0.339 + h / 2), w, h, STEEL)
    basket(wood, iron)
    screw(iron, wood)
    pail(wood, iron)
    board(shadow, (-0.65, -0.45, 0), (0.65, 0.45, 0.39), 0, OAK)
    board(shadow, (-0.65, -0.018, 1.42), (0.65, 0.212, 1.61), 0, OAK)
    turned(shadow, [(0.31, 0.39), (0.31, 1.03)], 8, [], CENTER, True)
    turned(shadow, [(0.071, 1.03), (0.071, 1.8)], 6, [], CENTER, True)
    _play.beam(shadow, (-0.58, 0.285, 1.745), (0.55, -0.081, 1.745), 0.065, 0.065, OAK)
    parts = [part(wood, "Press frame and basket"), part(iron, "Screw and hoops", _kit.coat(0.46))]
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("juice-press", SIZE, 1400, parts, shadow, 0.042)
