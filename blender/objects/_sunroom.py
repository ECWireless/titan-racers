"""The two benches share a pegged frame and a full, low rack on cleats."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._kit import linear, mul
from ._orchard import PINE

SHELF = 0.507
OAK = linear("#966d49")
FIR = linear("#ba9269")
CREAM = linear("#eadebf")
SLATE = linear("#3b5973")


def bench(wood, shadow, length, top, staging):
    half = length / 2
    inside = half - 0.15
    under = top - 0.1
    deck = top - (0.034 if staging else 0.052)
    board(shadow, (-half, -0.3, under), (half, 0.3, top), 0, FIR)
    board(shadow, (-inside, -0.26, 0.47), (inside, 0.26, SHELF), 0, FIR)
    count = 6 if staging else 4
    for i in range(count):
        gap = 0.004 if staging else 0.001
        a, b = (0.6 * k / count - 0.3 for k in (i, i + 1))
        tone = PINE if i == 1 and not staging else mul(FIR, (0.98, 0.83, 1.09)[i % 3])
        board(wood, (-half, a + (gap if i else 0), deck),
              (half, b - (gap if i + 1 < count else 0), top), 0, tone)
    for i in range(4):
        y = (i - 1.5) * 0.132
        board(wood, (-inside + 0.0045, y - 0.062, 0.477),
              (inside - 0.0045, y + 0.062, SHELF), 0, mul(FIR, 0.69 + i * 0.082))

    for side in (-1, 1):
        x = side * (half - 0.1)
        # A housed cross rail under the deck and a cleat below the shelf.
        board(wood, (x - 0.027, -0.168, under), (x + 0.027, 0.168, deck - 0.001),
              1, OAK, skip="-y +y +z")
        cleat = side * (inside - 0.0255)
        board(wood, (cleat - 0.021, -0.252, 0.45), (cleat + 0.021, 0.252, 0.476),
              1, OAK, skip="+z")
        y = side * 0.22
        board(wood, (-inside + 0.002, y - 0.024, under),
              (inside - 0.002, y + 0.024, deck - 0.001), 0, mul(OAK, 1.19), skip="-x +x +z")
        for sign in (-1, 1):
            y = sign * 0.22
            for bm in (wood, shadow):
                board(bm, (x - 0.05, y - 0.05, 0), (x + 0.05, y + 0.05, deck - 0.001),
                      2, mul(FIR, 0.66 + 0.08 * side + 0.045 * sign), skip="-z +z")
            for z in (under + 0.025, 0.465):
                points = [(x + u, sign * 0.271, z + v) for u, v in
                          [(-0.011, 0), (0, -0.011), (0.011, 0), (0, 0.011)]]
                face(wood, points, [(a, c) for a, b, c in points], mul(OAK, 0.41),
                     Vector((0, sign, 0)))
