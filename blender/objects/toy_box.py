"""A loose slat crate. All the grain travels with it as painted color."""

from math import cos, sin, tau

from mathutils import Vector

from . import _crockery, _kit, _shapes
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mul
from ._living import BRICK, CREAM, DARK, MUSTARD, PINE, SAGE, SLATE

SIZE = (0.6, 0.4, 0.6)
BED = 0.236
RIM = 0.4
BEECH = linear("#c69e6e")


def crate(bm, rope):
    # The top end slats sit back between the long side boards to leave
    # the rope bights entirely inside the rolling box.
    _, tint = _kit.layers(bm)
    for side in (-1, 1):
        for end in (False, True):
            def point(u, r, h):
                return (u, side * r, h) if end else (side * r, u, h)

            def panel(a, b, lo, hi, r, color, normal=1):
                points = [point(u, r, h) for u, h in [(a, lo), (b, lo), (b, hi), (a, hi)]]
                f = face(bm, points, [(0, 0)] * 4, color, Vector(point(0, normal, 0)))
                for loop in f.loops:
                    if loop.vert.co.z > lo + 0.0001:
                        loop[tint] = (*mul(color, 1.16), 1)

            extent = 0.27 if end else 0.3
            for i, (lo, hi, color) in enumerate([(0, 0.124, PINE), (0.124, 0.133, DARK),
                                                  (0.133, 0.254, BEECH), (0.254, 0.263, DARK),
                                                  (0.263, RIM, PINE)]):
                r = 0.263 if end and i == 4 else 0.3
                if i % 2:
                    panel(-extent, extent, lo, hi, r, color)
                    continue
                # A lighter streak follows the grain on each sawn face.
                z = lo + 0.048 + side * 0.008 * (i - 2)
                panel(-extent, extent, lo, z, r, mul(color, 0.94))
                panel(-extent, extent, z, hi, r, color)

            inner = 0.239 if end else 0.27
            outer = 0.263 if end else 0.3
            panel(-extent, extent, BED, RIM, inner, mul(PINE, 0.64), -1)
            pts = [point(u, r, RIM) for u, r in
                   [(-extent, inner), (extent, inner), (extent, outer), (-extent, outer)]]
            face(bm, pts, [(0, 0)] * 4, BEECH, UP)
            if end:
                for sign in (-1, 1):
                    a, b = sorted((sign * 0.27, sign * 0.3))
                    panel(a, b, 0, RIM, 0.3, mul(PINE, 0.66))
                lip = [point(u, r, 0.263) for u, r in
                       [(-0.27, 0.263), (0.27, 0.263), (0.27, 0.3), (-0.27, 0.3)]]
                face(bm, lip, [(0, 0)] * 4, BEECH, UP)

        path = [Vector((x, side * y, z)) for x, y, z in
                [(-0.134, 0.257, 0.363), (-0.111, 0.286, 0.306), (0, 0.287, 0.282),
                 (0.111, 0.286, 0.306), (0.134, 0.257, 0.363)]]
        _kit.paint(rope, CREAM, _shapes.tube(rope, path, 0.012, 3, hint=UP))
    board(bm, (-0.3, -0.3, 0), (0.3, 0.3, BED), 0, DARK, skip="-x +x -y +y")


def duck(bm):
    # The silhouette is sawn through a thick blank. Four little wheels
    # are represented by the two pairs of painted outer disks.
    outline = [(-0.093, 0.029), (0.052, 0.029), (0.084, 0.068), (0.079, 0.101),
               (0.12, 0.112), (0.086, 0.127), (0.065, 0.157), (0.025, 0.152),
               (0.008, 0.125), (0.017, 0.093), (-0.072, 0.087), (-0.121, 0.113)]
    rings = [[(x - 0.119, y, BED + h) for x, h in outline] for y in (-0.044, -0.135)]
    faces = _shapes.loft(bm, rings, lambda i, j: (0, 0), True, True)
    _kit.paint(bm, MUSTARD, faces)
    _kit.paint(bm, BRICK, faces[3:5])
    for side, y in [(-1, -0.136), (1, -0.043)]:
        for x, h, radius, sides, color in [(-0.18, 0.028, 0.028, 7, BRICK),
                                           (-0.08, 0.028, 0.028, 7, BRICK),
                                           (-0.06, 0.134, 0.009, 4, DARK)]:
            pts = [(x + radius * cos(tau * j / sides), y, BED + h + radius * sin(tau * j / sides))
                   for j in range(sides)]
            face(bm, pts, [(0, 0)] * sides, color, Vector((0, side, 0)))


def build():
    wood, rope, toys, ball, shadow = (_kit.new_bmesh() for _ in range(5))
    crate(wood, rope)
    duck(toys)
    for x, y, width, h, color in [(-0.25, 0.053, 0.149, 0.116, SAGE),
                                   (-0.089, 0.084, 0.112, 0.149, BRICK),
                                   (0.054, 0.066, 0.131, 0.096, SLATE),
                                   (0.166, -0.192, 0.095, 0.141, CREAM)]:
        board(toys, (x, y, BED), (x + width, y + width, BED + h), 0, color, skip="-z")
    _crockery.turn(ball, [(0, 14, 3, SLATE), (24, 55, 6, SLATE), (79, 79, 7, SLATE),
                         (134, 55, 6, CREAM), (156, 15, 3, BRICK)], SLATE)
    for v in ball.verts:
        v.co += Vector((0.071, -0.073, BED))
    board(shadow, (-0.3, -0.3, 0), (0.3, 0.3, RIM), 0, DARK)
    parts = [part(wood, "Slats", _kit.coat(0.17)), part(rope, "Rope", _kit.coat(0.06), True),
             part(toys, "Duck and blocks", _kit.coat(0.31)), part(ball, "Ball", _kit.coat(0.42), True)]
    return _kit.Model("toy-box", SIZE, 300, parts, shadow, 0.033, ground=False, cull=False)
