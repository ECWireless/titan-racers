"""The green's supper table. Crockery sits on the checks at 760 mm."""

from math import sin

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP
from ._hall import PALE, part
from ._kit import linear, weathered

SIZE = (4.8, 0.8, 1)
TOP = 0.76
UNDER = 0.70
RAIL = 0.565
LEGS = (-2.2, 0, 2.2)
CHECK = (linear("#f3e8cc"), linear("#d88780"), linear("#a63941"))


def gingham(bm):
    # The warp and weft each have a red and an unbleached thread group.
    # Keep the top level and let the last two rows ripple below the edge.
    def corner(i, j):
        x = (i - 8) * 0.15
        side = 1 if j > 0 else -1
        drop = max(0, abs(j) - 3)
        wave = sin(i * 2.26 + side) + 0.5 * sin(i * 3.9)
        if drop:
            y = 0.456 + drop * (0.011 + 0.006 * wave)
            z = TOP - 0.119 * drop + 0.004 * wave * drop
        else:
            y = abs(j) * 0.152
            z = TOP
        return (x, y * side, z), (x, j * 0.15)

    for i in range(16):
        for j in range(-5, 5):
            points, uv = zip(corner(i, j), corner(i + 1, j),
                             corner(i + 1, j + 1), corner(i, j + 1))
            color = CHECK[i % 2 + j % 2]
            if -3 <= j < 3:
                face(bm, points, uv, color, UP)
            else:
                side = 1 if j >= 3 else -1
                # Offset a matching skin toward the apron for views from below.
                back = [(x, y - side * 0.002, z) for x, y, z in points]
                for skin, normal in ((points, side), (back, -side)):
                    for tri in ((0, 1, 2), (0, 2, 3)):
                        face(bm, [skin[k] for k in tri], [uv[k] for k in tri],
                             color, Vector((0, normal, 0)))


def build():
    wood, cloth, shadow = (_kit.new_bmesh() for _ in range(3))
    board(shadow, (-2.4, -0.45, UNDER), (2.4, 0.45, TOP), 0, PALE)
    for i, tone in enumerate((weathered(0.64), PALE, weathered(0.55, 1.1),
                              weathered(0.73), weathered(0.46, 1.05))):
        y = (i - 2) * 0.18
        # The cloth itself closes the covered part of the top.
        board(wood, (-2.4, y - 0.088, UNDER), (2.4, y + 0.088, TOP), 0, tone, skip="+z")
        for a, b in [(-2.4, -1.2), (1.2, 2.4)]:
            board(wood, (a, y - 0.088, UNDER), (b, y + 0.088, TOP), 0, tone,
                  skip="-x +x -y +y -z")

    for i, x in enumerate(LEGS):
        board(wood, (x - 0.024, -0.328, RAIL), (x + 0.024, 0.328, UNDER),
              1, weathered(0.5, 0.9), skip="-y +y +z")
        for sign in (-1, 1):
            y = sign * 0.37
            lo, hi = (x - 0.04, y - 0.04, 0), (x + 0.04, y + 0.04, UNDER)
            tone = weathered(0.59 + sign * 0.11, 0.86 + 0.057 * i)
            for bm in (wood, shadow):
                board(bm, lo, hi, 2, tone, skip="-z +z")
            # Ends of two oak pegs through the apron tenon.
            for z in (0.602, 0.66):
                points = [(x + dx, sign * 0.411, z + dz) for dx, dz in
                          [(-0.01, 0), (0, -0.01), (0.01, 0), (0, 0.01)]]
                face(wood, points, [(u, h) for u, v, h in points],
                     weathered(0.19, 0.46), Vector((0, sign, 0)))
    for sign in (-1, 1):
        y = sign * 0.37
        for a, b in zip(LEGS, LEGS[1:]):
            board(wood, (a + 0.042, y - 0.022, RAIL), (b - 0.042, y + 0.022, UNDER),
                  0, weathered(0.48, 0.89 + sign * 0.07), skip="-x +x +z")
        y = sign * 0.46
        board(shadow, (-1.2, y - 0.006, 0.526), (1.2, y + 0.006, TOP), 0, PALE, skip="-x +x -z +z")
    gingham(cloth)
    parts = [part(wood, "planks and pegged frame"), part(cloth, "gingham", _kit.cloth())]
    return _kit.Model("long-table", SIZE, 800, parts, shadow, 0.005, cull=False)
