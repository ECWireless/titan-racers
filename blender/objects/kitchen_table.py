"""Scrubbed pine across the race line. The underside has two loose cleats."""

from math import dist

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear, mul
from ._shapes import loft

SIZE = (0.9, 0.75, 2.6)
UNDER = 0.65
RAIL = 0.57
PINE = linear("#b08a62")
PEG = linear("#765337")


def build():
    wood, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    board(shadow, (-0.45, -1.3, UNDER), (0.45, 1.3, 0.75), 1, PINE)

    # Rounded arrises make a fine V on both faces of each joint.
    for j, color in enumerate(("#c19d73", "#b99670", "#dcc19a", "#bb9468", "#c5a579")):
        x = (j - 2) * 0.18
        profile = [(-0.086, UNDER), (-0.09, 0.654), (-0.09, 0.745), (-0.085, 0.75),
                   (0.085, 0.75), (0.09, 0.745), (0.09, 0.654), (0.086, UNDER)]
        rings = [[(x + u, y, h) for u, h in profile] for y in (-1.3, 1.3)]
        across = [0]
        for a, b in zip(profile, profile[1:] + profile[:1]):
            across.append(across[-1] + dist(a, b))
        faces = loft(wood, rings, lambda i, k: (2.6 * i + j, across[k]), True, True)
        for f, tone in zip(faces, (0.63, 0.8, 1.12, 1, 1.12, 0.8, 0.63, 0.83, 0.77, 0.77)):
            _kit.paint(wood, mul(linear(color), tone), [f])
        for k in (1, 5):
            if (k == 1 and j > 0) or (k == 5 and j < 4):
                wood.faces.remove(faces[k])

    for side in (-1, 1):
        x, y = side * 0.37, side * 1.25
        board(wood, (x - 0.021, -1.197, RAIL), (x + 0.021, 1.197, UNDER),
              1, PINE, skip="-y +y +z")
        board(wood, (-0.317, y - 0.022, RAIL), (0.317, y + 0.022, UNDER),
              0, mul(PINE, 0.9), skip="-x +x +z")
        y = side * 0.64
        board(wood, (-0.336, y - 0.048, 0.617), (0.336, y + 0.048, UNDER),
              0, mul(PINE, 1.18), skip="+z")
        for i in range(-2, 3):
            points = [(0.145 * i + u, y + v, 0.616) for u, v in
                      ((0, -0.01), (0.01, 0), (0, 0.01), (-0.01, 0))]
            face(wood, points, [(u, v) for u, v, _ in points], PEG, Vector((0, 0, -1)))
        for sign in (-1, 1):
            y = sign * 1.25
            board(shadow, (x - 0.05, y - 0.05, 0), (x + 0.05, y + 0.05, UNDER),
                  2, PINE, skip="+z -z")
            section = [(-50, -42), (-42, -50), (42, -50), (50, -42),
                       (50, 42), (42, 50), (-42, 50), (-50, 42)]
            rings = [[(x + u / 1000, y + v / 1000, z) for u, v in section] for z in (0, UNDER)]
            faces = loft(wood, rings, lambda i, j: (i * UNDER, j // 2 * 0.095 + j % 2 * 0.011))
            for j, f in enumerate(faces):
                _kit.paint(wood, mul(PINE, (0.96 if j % 2 else 1.23) + 0.06 * side * sign), [f])
            for h in (0.589, 0.628):
                points = [(x + side * 0.051, y + u, h + v)
                          for u, v in ((0, -0.009), (0.009, 0), (0, 0.009), (-0.009, 0))]
                face(wood, points, [(z, v) for _, v, z in points], PEG, Vector((side, 0, 0)))
    return _kit.Model("kitchen-table", SIZE, 300, [part(wood, "Pine and oak pins")],
                      shadow, 0.005, cull=False)
