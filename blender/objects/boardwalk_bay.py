"""Hardwood walk. The pair of piles and the cross bearer belong to the -X end."""
from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._shapes import loft

SIZE = (2.6, 0.9, 1.7)
END = SIZE[0] / 2
TOP = 0.60
THICK = 0.04
GAP = 0.015
HALF = 0.75
PILE = -END + 0.075
WET = _kit.linear("#575852")
BEAM = _kit.linear("#847466")
EDGE = _kit.linear("#9d8977")
PLANKS = ("#ac9b88", "#998c7e", "#c0ac94", "#a39380", "#a39584",
          "#c7ac8e", "#b3a08b", "#a79887", "#b09f89")


def support(wood, piles, shadow):
    for side in (-1, 1):
        # Keep the flats of the six-sided piles inside the edge timbers.
        y = side * 0.80
        rings = [[(PILE + 0.06 * cos(i * tau / 6), y + 0.056 * sin(i * tau / 6), h)
                  for i in range(6)] for h in (0, 0.25, TOP)]
        faces = loft(piles, rings, lambda i, j: (rings[i][0][2], j * 0.06))
        _kit.paint(piles, WET, faces[:6])
        _kit.paint(piles, BEAM, faces[6:])
        board(shadow, (PILE - 0.05, y - 0.05, 0), (PILE + 0.05, y + 0.05, TOP),
              2, BEAM, skip="+z -z")
        lo, hi = sorted((side * HALF, side * 0.85))
        for bm in (wood, shadow):
            board(bm, (-END, lo, TOP), (END, hi, TOP + 0.1), 0, EDGE,
                  top=_kit.linear("#b29e88"), skip="-x +x -z")
        board(wood, (-END, lo, TOP - THICK), (END, hi, TOP), 0, BEAM, skip="-x +x +z")
        # Only the bearer end owns the end grain at a joint.
        board(wood, (-END, lo, TOP - THICK), (END, hi, TOP + 0.1), 0, EDGE,
              skip="+x -y +y -z +z")
        # Recessed stringers carry the board ends between bent frames.
        a, b = sorted((side * 0.66, side * 0.83))
        board(wood, (-END, a, 0.46), (END, b, TOP - THICK), 0, BEAM, skip="+x")
    for bm in (wood, shadow):
        board(bm, (-END, -0.8, 0.34), (PILE + 0.075, 0.8, 0.46), 1, BEAM)


def deck(wood, iron):
    # Two narrower cuts share the shortfall at the ends of a 2.6 m bay.
    cuts = [-END] + [i * 0.30 for i in (-3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5)] + [END]
    for i, color in enumerate(PLANKS):
        a, b = cuts[i] + GAP / 2, cuts[i + 1] - GAP / 2
        tone = _kit.linear(color)
        lift = 0.004 if i == 3 else 0

        def height(y):
            return TOP + lift * (y + HALF) / (2 * HALF)

        # The sheltered ends keep more of the oil than the worn middle.
        for low, high in ((-HALF, -0.53), (-0.53, 0.53), (0.53, HALF)):
            corners = [(a, low), (b, low), (b, high), (a, high)]
            face(wood, [(x, y, height(y)) for x, y in corners],
                 [(y, x) for x, y in corners], tone, Vector((0, 0, 1)))
        for x, sign in ((a, -1), (b, 1)):
            corners = [(y, height(y) - d) for y, d in
                       ((-HALF, 0), (-HALF, THICK), (HALF, THICK), (HALF, 0))]
            face(wood, [(x, y, h) for y, h in corners], corners, tone, Vector((sign, 0, 0)))
        for side in (-1, 1):
            y = side * (0.70 + 0.004 * (i % 3))
            for j, x in enumerate((a + 0.042, b - 0.042)):
                if j and (i + side) % 3 == 0:
                    continue
                h = height(y) + 0.0009
                points = [(x + u, y + v, h) for u, v in
                          [(-0.007, -0.004), (0.004, -0.006), (0.007, 0.004), (-0.004, 0.006)]]
                face(iron, points, [(0, 0)] * 4, _kit.linear("#585350"), Vector((0, 0, 1)))


def build():
    wood, piles, iron, shadow = (_kit.new_bmesh() for _ in range(4))
    support(wood, piles, shadow)
    deck(wood, iron)
    board(shadow, (-END, -HALF, 0.46), (END, HALF, TOP), 0, BEAM, skip="-x +x")
    parts = [part(wood, "Deck and bearers"), part(piles, "Piles", _kit.timber(), True),
             part(iron, "Cut nails", _kit.coat(0.36))]
    # At abutting joints a black corner in the bake darkens a whole
    # board. Shade the narrow gaps, the ends and the underframe locally.
    for p in parts:
        p.object.visible_shadow = False

    def shade(v):
        if v.co.z < TOP - 0.001:
            return 0.56 if v.co.z > 0.45 else 0.74
        if v.co.z < TOP + 0.01 and abs(v.co.y) > 0.74:
            return 0.78
        return 1.0

    _kit.set_shade(parts[0].object, [shade(v) for v in parts[0].object.data.vertices])
    return _kit.Model("boardwalk-bay", SIZE, 260, parts, shadow, 0.034, ground=False, cull=False)
