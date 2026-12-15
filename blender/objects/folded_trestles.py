"""Twelve folded frames, propped back against the hedge."""

import random

from . import _crates, _hall, _kit, _play

NAME = "folded-trestles"
SIZE = (0.9, 0.75, 0.5)
CAP = 700
PITCH = 0.0403


def build():
    wood, iron = _kit.new_bmesh(), _kit.new_bmesh()
    rng = random.Random(91)
    for i in range(12):
        y = -0.247 + i * PITCH
        top = 0.75 if i == 3 else rng.uniform(0.735, 0.749)
        lean = 0.017 + i * 0.00005
        span = 0.45 if not i else rng.uniform(0.441, 0.45)
        color = _kit.weathered(rng.uniform(0.24, 0.74), rng.uniform(0.83, 1.12))
        # Inside the bundle only the paired edges of the folded legs,
        # their sides and the tops of their head rails are exposed.
        for side in (-1, 1):
            x = side * (span - 0.04)
            for j in (0, 1):
                low = y + 0.019 * j
                tint = _hall.PALE if (side, i, j) == (-1, 4, 0) else _kit.mul(color, 1 - 0.17 * j)
                _crates.board(wood, (x - 0.04, low, 0), (x + 0.04, low + 0.017, top - 0.069),
                              2, tint, skip="-z +z" + (" -y" if i or j else "") + (" +y" if j == 0 else ""))
        _crates.board(wood, (-span, y, top - 0.069), (span, y + 0.036, top), 0, color, skip="-z")
        # The pair at the front has a broad replacement foot rail.
        for z in (0.092, 0.266):
            half = 0.085 if not i else 0.042
            _crates.board(wood, (0.08 - span, y, z - half), (span - 0.08, y + 0.012, z + half),
                          0, _kit.mul(color, 1.08 if z < 0.1 else 0.92), skip="-x +x" + (" -y" if i else ""))
        # Some were folded up the other way around. The diagonal is
        # screwed to the second leaf behind the middle cross rail.
        foot = (span - 0.08) * (-1 if i % 3 == 0 else 1)
        _play.beam(wood, (foot, y + 0.018, 0.269), (-foot, y + 0.018, top - 0.1),
                   0.014, 0.061, _kit.mul(color, 1.12), caps=False)
        if not i:
            for side in (-1, 1):
                x = side * (span - 0.04)
                _crates.board(iron, (x - 0.024, y - 0.003, top - 0.14), (x + 0.024, y, top - 0.022),
                              2, _kit.STEEL, skip="+y")
                for z in (top - 0.11, top - 0.04, 0.092, 0.266):
                    _hall.elevation(iron, -1, -y, [(x + a, z + b, -0.004 if z > 0.4 else -0.001)
                                    for a, b in [(0, -0.009), (0.009, 0), (0, 0.009), (-0.009, 0)]],
                                    _kit.SILVER if z > 0.4 else _kit.STEEL)
        for bm in (wood, iron):
            for v in bm.verts:
                if not v.tag:
                    v.co.y += v.co.z * lean / top
                    v.tag = True
    shadow = _kit.new_bmesh()
    _crates.board(shadow, (-0.45, -0.25, 0), (0.45, 0.232, 0.75), 0, _kit.SILVER)
    for v in shadow.verts:
        v.co.y += v.co.z * 0.023
    parts = [_hall.part(wood, "Folded legs"), _hall.part(iron, "Hinges", _kit.coat(0.33))]
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.065)
