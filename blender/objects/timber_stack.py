"""Fresh sawn bed boards drying on three lines of stickers."""

import random

from . import _crates, _hall, _kit

SIZE = (2.4, 0.45, 0.9)
PINE = _kit.linear("#dbbd91")
HEART = _kit.linear("#c59b71")
BEARER = 0.071
STICK = 0.021
BOARD = 0.079


def build():
    rng = random.Random(552)
    wood, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    for layer in range(4):
        base = (BOARD + STICK) * layer + BEARER
        thick = STICK if layer else BEARER
        for x in (-1.03, 0.02, 1.04):
            half = 0.021 if layer else 0.056
            x += rng.uniform(-0.012, 0.012)
            y = rng.uniform(0.418, 0.446)
            _crates.board(wood, (x - half, -y, base - thick), (x + half, y, base),
                          1, _kit.mul(HEART, rng.uniform(0.75, 1.13)), skip="-z +z")
        for row in range(5):
            a = -1.2 + rng.uniform(0.001, 0.017)
            b = 1.2 - rng.uniform(0.001, 0.017)
            y = -0.45 + 0.18 * row + rng.uniform(0, 0.006)
            color = _kit.mix(PINE, HEART, rng.uniform(0, 0.83))
            _crates.board(wood, (a, y, base), (b, y + 0.174, base + BOARD),
                          0, color, top=_kit.mul(color, 1.07))
            # A few cuts through darker heartwood on the exposed ends.
            for sign, end in [(-1, a), (1, b)]:
                if rng.random() > 0.14:
                    continue
                u = y + rng.uniform(0.073, 0.10)
                arc = [(-0.068, 0), (-0.022, 0.028), (0.017, 0.032), (0.067, 0)]
                for (x, z), (a0, h) in zip(arc, arc[1:]):
                    _hall.elevation(wood, sign, abs(end) + 0.0007,
                                    [(u + dx, base + dz, 0) for dx, dz in
                                     [(x, z), (a0, h), (a0 * 0.88, h * 0.79), (x * 0.88, z * 0.79)]],
                                    _kit.mul(HEART, 0.49), end=True)
    _crates.board(shadow, (-1.197, -0.448, BEARER), (1.197, 0.448, 0.45), 0, PINE)
    for x in (-1.03, 0.02, 1.04):
        _crates.board(shadow, (x - 0.056, -0.43, 0), (x + 0.056, 0.43, BEARER),
                      1, HEART, skip="-z +z")
    return _kit.Model("timber-stack", SIZE, 400, [_hall.part(wood, "Pine and stickers")], shadow, 0.059)
