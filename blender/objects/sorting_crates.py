"""Two sorting trays, one empty and the other heaped with windfalls."""

import random

from . import _crates, _kit

NAME = "sorting-crates"
SIZE = (0.5, 0.5, 0.4)
CAP = 800
LOWER = 0.17
UPPER = 0.24


def build():
    rng = random.Random(34)
    lower, _, _ = _crates.frame(rng, SIZE[2], LOWER, False, 33)
    upper, rows, ends = _crates.frame(rng, SIZE[2], UPPER, False, 15)
    bed, apples, stems = _crates.orchard(rng, NAME, rows, ends)
    # Fit the market pattern to these shorter rails. Stretch the bed to
    # the inside of the deeper tray, adjusting the spacing of the fruit.
    parts = [lower, upper, bed, apples, stems]
    for part in parts:
        for v in part.object.data.vertices:
            if part in (lower, upper, bed):
                v.co.x *= SIZE[0] / _crates.WIDTH
            if part is bed:
                v.co.y *= 0.184 / 0.164
            if part in (apples, stems):
                v.co.x *= 0.96
                v.co.y *= 1.1
            if part is lower:
                v.co.x *= 0.978
                v.co.y *= 0.976
            else:
                v.co.z += LOWER
    shadow = _kit.new_bmesh()
    _crates.board(shadow, (-0.25, -0.2, 0), (0.25, 0.2, LOWER + UPPER), 0, _kit.SILVER)
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.065)
