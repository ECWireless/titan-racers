"""Five deep shelves, with the picture books and wooden toys in reach."""

from math import cos, sin, tau
from random import Random

from mathutils import Vector

from . import _garden, _kit, _shapes
from ._crates import board, face
from ._hall import part
from ._kit import linear, mul
from ._living import (BRICK, CREAM, DARK, MUSTARD, PINE, SAGE, SLATE,
                      books, picture, stack, vessel)

SIZE = (1.8, 1.8, 0.45)
SHELVES = (0.105, 0.478, 0.807, 1.133, 1.465)
FRONT_EDGE = -0.225
SOFTWOOD = linear("#c1a78a")


def carcass(bm):
    board(bm, (-0.9, FRONT_EDGE, 0), (0.9, 0.225, 0.073), 0, mul(SOFTWOOD, 0.75),
          skip="-z +z +y")
    board(bm, (-0.86, 0.199, 0.073), (0.86, 0.225, 1.758), 2, mul(SOFTWOOD, 0.31),
          skip="-x +x -z +z +y")
    for x in (-0.88, 0.88):
        board(bm, (x - 0.02, FRONT_EDGE, 0.073), (x + 0.02, 0.225, 1.758), 2,
              mul(SOFTWOOD, 0.96), skip="-z +z +y")
    board(bm, (-0.019, FRONT_EDGE, 0.105), (0.019, 0.199, 1.758), 2, SOFTWOOD, skip="-z +z")
    for i, z in enumerate(SHELVES):
        for a, b in [(-0.86, -0.019), (0.019, 0.86)] if i else [(-0.86, 0.86)]:
            board(bm, (a, FRONT_EDGE, z - 0.032), (b, 0.199, z),
                  0, mul(SOFTWOOD, 1.22 if i == 2 and a > 0 else 0.98), skip="-x +x +y")
    board(bm, (-0.9, FRONT_EDGE, 1.758), (0.9, 0.225, 1.8), 0, SOFTWOOD, skip="+y")


def truck(bm):
    z = SHELVES[1]
    board(bm, (-0.78, -0.175, z + 0.042), (-0.425, 0.006, z + 0.088), 0, MUSTARD)
    board(bm, (-0.775, -0.172, z + 0.088), (-0.576, 0, z + 0.15), 0, SAGE, skip="-z")
    board(bm, (-0.567, -0.172, z + 0.088), (-0.46, 0, z + 0.213), 0, BRICK, skip="-z")
    board(bm, (-0.544, -0.174, z + 0.144), (-0.473, -0.172, z + 0.198), 0, SLATE,
          skip="-x +x +y -z +z")
    for x in (-0.708, -0.493):
        for side in (-1, 1):
            y = -0.083 + side * 0.112
            axle = [Vector((x, y - side * d, z + 0.047)) for d in (0.032, 0)]
            wheel = _shapes.tube(bm, axle, 0.047, 8, cap_end=True)
            _kit.paint(bm, linear("#33373a"), wheel)
            if side == -1:
                radius, offset, color = 0.019, 0.002, CREAM
                points = [(x + radius * cos(j * tau / 8), y + side * offset,
                           z + 0.047 + radius * sin(j * tau / 8)) for j in range(8)]
                face(bm, points, [(u, h) for u, v, h in points], color, Vector((0, side, 0)))


def basket(bm):
    base = SHELVES[0]
    board(bm, (0.299, -0.205, base), (0.81, 0.11, base + 0.2), 0, PINE,
          top=DARK, skip="-z")
    for i in range(6):
        z = base + i * 0.033
        board(bm, (0.299, -0.207, z), (0.81, -0.205, z + 0.025), 0,
              mul(CREAM, 0.68 + 0.07 * (i % 2)), skip="+y +x -x +z -z")
    for i in range(9):
        x = 0.317 + i * 0.057
        board(bm, (x, -0.21, base), (x + 0.019, -0.207, base + 0.2),
              2, mul(PINE, 0.83), skip="+y +x -x +z -z")
    board(bm, (0.293, -0.214, base + 0.193), (0.816, 0.118, base + 0.217),
          0, mul(PINE, 1.23), top=DARK, skip="-z")
    for i, c in enumerate([SLATE, BRICK, MUSTARD, SAGE]):
        x = 0.325 + i * 0.116
        board(bm, (x, -0.161 + 0.042 * (i % 2), base + 0.217),
              (x + 0.102, 0.014, base + (0.295, 0.249, 0.279, 0.317)[i]), 0, c, skip="-z")


def build():
    wood, toys, bindings, pots, shadow = (_kit.new_bmesh() for _ in range(5))
    carcass(wood)
    basket(toys)
    truck(toys)
    # The lowest spines sit just behind the front of the case.
    for level, start, length, count, h, lean in [
        (0, -0.855, 0.811, 12, 0.334, 0), (0, 0.025, 0.233, 4, 0.317, 0),
        (1, -0.372, 0.343, 7, 0.287, 0), (1, 0.023, 0.401, 8, 0.273, 0),
        (1, 0.489, 0.061, 2, 0.265, -0.29), (2, -0.846, 0.393, 8, 0.264, 0),
        (2, 0.152, 0.681, 12, 0.283, 0), (3, -0.84, 0.745, 13, 0.262, 0),
        (3, 0.035, 0.421, 9, 0.295, 0), (4, 0.068, 0.513, 9, 0.272, 0),
        (4, 0.656, 0.108, 3, 0.27, -0.31),
    ]:
        books(bindings, start, -0.22 + level * 0.017, SHELVES[level], length,
              count, h, count + level * 17, lean, aligned=True)
    stack(bindings, -0.243, -0.073, SHELVES[2], [SLATE, BRICK, SAGE, MUSTARD])
    stack(bindings, 0.657, -0.044, SHELVES[3], [SAGE, CREAM, BRICK])
    picture(toys, -0.447, -0.085, SHELVES[4])
    vessel(pots, -0.174, -0.043, SHELVES[4])
    vessel(pots, -0.719, -0.048, SHELVES[4], True)
    rng = Random(328)
    for j in range(11):
        _garden.leaflet(toys, Vector((-0.719, -0.048, 1.602)), j * _garden.TURN,
                        0.133 - 0.007 * j, 0.035 + 0.012 * j, 0.033,
                        mul(SAGE, rng.uniform(0.46, 1)))
    board(shadow, (-0.9, FRONT_EDGE, 0), (0.9, 0.225, 1.8), 0, PINE)
    parts = [part(wood, "Shelves"), part(toys, "Toys and picture", _kit.coat(0.13)),
             part(bindings, "Bindings", _kit.coat(0.09)),
             part(pots, "Jar and pot", _kit.coat(0.36), 51)]
    # The boards meet flush. Let the books cast the contact shadows and
    # darken the deep returns by hand so the joints do not bake black.
    case = parts[0].object
    case.visible_shadow = False
    _kit.set_shade(case, [1 if v.co.z < 0.074 else 1 - 0.47 * max(0, (v.co.y - FRONT_EDGE) / 0.45)
                          for v in case.data.vertices])
    return _kit.Model("bookcase", SIZE, 1200, parts, shadow, 0.02)
