"""Six supper tables on folding trestles, with crates at the ramp landing."""

import random

from . import _crates, _hall, _kit
from ._hall import EDGE, LENGTH, SIZE, WIDTH

NAME = "table-deck"
CAP = 3600
ROWS = (-3.06, -0.54, 0.54, 3.06)
UNDERSIDE = SIZE[1] - _hall.THICKNESS
HEAD = UNDERSIDE - 0.034
FOOT = 0.20
SPAN = 0.384
LEG = 0.078
STOCK = 0.027
SPLAY = (FOOT - STOCK - 0.002) / HEAD


def leaf(wood, iron, x, y, side, color, foot, rail, direction):
    """Build one leaf upright, then open it about the head, keeping level cuts."""
    start = len(wood.verts)
    fittings = len(iron.verts)
    back, front = sorted((0, -side * STOCK))
    shoulder = HEAD - 0.069
    inner = SPAN - LEG
    for end in (-1, 1):
        a, b = sorted((end * inner, end * SPAN))
        _crates.board(wood, (back, a, 0), (front, b, shoulder), 2, color, skip="-z +z")
        # Dark hinge leaves and the square heads of the fixing bolts.
        u = (a + b) / 2
        _hall.elevation(iron, side, 0.001, [(u + du, HEAD - dz, 0) for du, dz in
                        [(-0.023, 0.127), (0.023, 0.127), (0.023, 0.012), (-0.023, 0.012)]],
                        _kit.STEEL, end=True)
        for z in (HEAD - 0.036, HEAD - 0.099, foot - 0.038):
            _hall.elevation(iron, side, 0.002, [(u + du, z + dz, 0) for du, dz in
                            [(0, -0.009), (0.009, 0), (0, 0.009), (-0.009, 0)]],
                            _kit.SILVER if z > 0.5 else _kit.STEEL, end=True)

    _crates.board(wood, (back, -SPAN, shoulder), (front, SPAN, HEAD), 1,
                  _kit.mul(color, 0.92), skip="+z")
    _crates.board(wood, (back, -inner + 0.001, foot - 0.078), (front, inner - 0.001, foot),
                  1, rail, skip="-y +y")
    # The diagonal is cut flush between the rails. The other leaf braces
    # the opposite way, so a row reads as crossed timbers from either bay.
    brace = len(wood.verts)
    _crates.board(wood, (back + 0.003, -0.047, foot + 0.001),
                  (front - 0.003, 0.047, shoulder - 0.001),
                  2, _kit.mul(color, 1.12), skip="-z +z")
    for v in list(wood.verts)[brace:]:
        v.co.y += direction * (inner - 0.05) * (1 if v.co.z > 0.4 else -1)
    for bm, first in [(wood, start), (iron, fittings)]:
        for v in list(bm.verts)[first:]:
            v.co.x += x + side * (FOOT - SPLAY * v.co.z)
            v.co.y += y


def trestle(wood, iron, rng, x, row, lane):
    # Set the outside pairs toward the aisle, just inside the tops' edges.
    y = lane * (WIDTH + 0.047)
    color = _kit.weathered(rng.uniform(0.26, 0.79), rng.uniform(0.84, 1.12))
    foot = rng.uniform(0.115, 0.137)
    stay = rng.uniform(0.24, 0.33)
    for side in (-1, 1):
        tone = _kit.mul(color, rng.uniform(0.89, 1.1))
        rail = _hall.PALE if (row, lane, side) == (0, 0, -1) else _kit.mul(tone, 1.09)
        leaf(wood, iron, x, y, side, tone, foot, rail, side if (row + lane) % 2 else -side)
        # A folding iron stay with a central pivot and a pin at each leg.
        reach = FOOT - SPLAY * stay - STOCK / 2
        edge = y + side * SPAN
        a, b = sorted((edge + side * 0.001, edge + side * 0.007))
        _crates.board(iron, (x - reach - 0.012, a, stay - 0.014),
                      (x + reach + 0.012, b, stay + 0.014), 0, _kit.STEEL)
        # End plate across the split head, with the hinge pin above the stay.
        _hall.elevation(iron, side, side * edge + 0.001,
                        [(x + u, HEAD - d, 0) for u, d in
                         [(-0.028, 0.005), (0.028, 0.005), (0.036, 0.052), (-0.036, 0.052)]],
                        _kit.STEEL)
        for u, z, depth in [(x - reach, stay, 0.008), (x, stay, 0.008),
                            (x + reach, stay, 0.008), (x, HEAD - 0.026, 0.002)]:
            _hall.elevation(iron, side, side * edge + depth, [(u + du, z + dz, 0)
                            for du, dz in [(0, -0.009), (0.009, 0), (0, 0.009), (-0.009, 0)]],
                            _kit.SILVER)
    # A cross cleat directly under each line of plugs in the scrubbed top.
    center = lane * WIDTH
    _crates.board(wood, (x - 0.061, center - 0.434, HEAD), (x + 0.061, center + 0.434, UNDERSIDE),
                  1, _kit.mul(color, 0.83), skip="+z")


def build():
    rng = random.Random(819)
    wood, iron, stand = _kit.new_bmesh(), _kit.new_bmesh(), _kit.new_bmesh()
    _crates.board(stand, (-LENGTH, -EDGE, UNDERSIDE), (LENGTH, EDGE, SIZE[1]), 0, _hall.PALE)
    for row, x in enumerate(ROWS):
        for lane in (-1, 0, 1):
            trestle(wood, iron, rng, x, row, lane)
        east = LENGTH if x == ROWS[-1] else x + FOOT
        _crates.board(stand, (x - FOOT, -EDGE, 0), (east, EDGE, UNDERSIDE), 1, _hall.PALE)

    # Only the landing is packed. Its back is against the ramp.
    landing = ROWS[-1] + FOOT
    for low in (0, UNDERSIDE / 2):
        high = low + UNDERSIDE / 2
        for side in (-1, 1):
            _hall.cases(wood, None, rng, side, EDGE, landing, LENGTH, 1, low, high, full_share=0)
        _hall.cases(wood, None, rng, -1, -landing, -EDGE, EDGE, 6, low, high, end=True, full_share=0)
    parts = [_hall.tops(False), _hall.part(wood, "Trestles, cleats and landing"),
             _hall.part(iron, "Hinges and stays", _kit.coat(0.33))]
    return _kit.Model(NAME, SIZE, CAP, parts, stand, 0.062, cull=False)
