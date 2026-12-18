"""A pegged pine table with the legs clear all the way up to the apron."""

from mathutils import Vector

from . import _crockery, _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear, mul
from ._living import BRICK, CREAM, DARK, SLATE, stack

SIZE = (1.2, 0.6, 0.6)
TOP, RAIL, UNDER = 0.45, 0.41, 0.35
PINE = linear("#c1a78a")


def build():
    wood, books, mug, shadow = (_kit.new_bmesh() for _ in range(4))
    board(shadow, (-0.6, -0.3, UNDER), (0.6, 0.3, TOP), 0, PINE)
    for j, k in enumerate((1.05, 0.89, 1.26, 0.97)):
        y = -0.3 + j * 0.15
        board(wood, (-0.6, y, RAIL), (0.6, y + 0.148, TOP), 0, mul(PINE, k))
    # Recessed bottom boards close the apron just above its lower edge.
    for j in range(3):
        y = -0.258 + j * 0.172
        board(wood, (-0.558, y, 0.362), (0.558, y + 0.172, 0.376), 0,
              mul(PINE, 0.54 + j * 0.06), skip="-x +x -y +y +z")
    for side in (-1, 1):
        a, b = sorted((side * 0.258, side * 0.288))
        board(wood, (-0.585, a, UNDER), (0.585, b, RAIL), 0, mul(PINE, 0.86), skip="+z")
        board(wood, (a + side * 0.3, -0.255, UNDER), (b + side * 0.3, 0.255, RAIL),
              1, PINE, skip="-y +y +z")
        for x in (-0.5, 0.5):
            y = side * 0.2
            for bm in (wood, shadow):
                board(bm, (x - 0.05, y - 0.05, 0), (x + 0.05, y + 0.05, RAIL if bm == wood else UNDER),
                      2, mul(PINE, 0.92 + x * 0.16), skip="-z +z")
            for u in (x - 0.023, x + 0.023):
                points = [(u + dx, side * 0.289, 0.381 + dz) for dx, dz in
                          [(-0.009, 0), (0, 0.009), (0.009, 0), (0, -0.009)]]
                face(wood, points, [(a, c) for a, b, c in points], mul(PINE, 0.29), Vector((0, side, 0)))

    stack(books, -0.212, -0.077, TOP, [BRICK, SLATE])
    _crockery.turn(mug, [(0, 42, 8, CREAM), (21, 53, 10, CREAM), (102, 55, 10, CREAM),
                        (110, 56, 10, SLATE), (110, 48, 10, CREAM), (79, 46, 8, DARK)],
                   DARK, sharp=(3, 4))
    _crockery.loop(mug, [(51, 88), (83, 87), (91, 60), (79, 36), (51, 29)], 8, SLATE)
    for v in mug.verts:
        v.co += Vector((0.158, -0.09, TOP))
    parts = [part(wood, "Pegged frame"), part(books, "Books", _kit.coat(0.11)),
             part(mug, "Stoneware", _kit.coat(0.55), True)]
    return _kit.Model("coffee-table", SIZE, 300, parts, shadow, 0.0015, cull=False)
