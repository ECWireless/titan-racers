"""Six lifted tops over fruit boxes, shallow trays and timber packing."""

import random

from . import _crates, _hall, _kit
from ._hall import EDGE, LENGTH, plane

NAME = "table-ramp"
CAP = 1700
STACKS = [(0.26, 0.523), (0.19, 0.397), (0.270,), (0.143,)]


def build():
    rng = random.Random(388)
    wood, fruit = _kit.new_bmesh(), _kit.new_bmesh()
    # The tops and downhill ends of the stacks show through the gaps.
    for i, levels in enumerate(STACKS):
        a = -LENGTH + i * 1.2
        b = a + 1.2
        high = levels[-1]
        next_high = STACKS[i + 1][-1] if i < 3 else 0
        _crates.board(wood, (a, -EDGE + 0.019, next_high), (b, EDGE - 0.019, high),
                      1, _kit.weathered(0.54, 0.68), top=_kit.weathered(0.6), skip="-x -y +y -z")
    for side in (-1, 1):
        for i, levels in enumerate(STACKS):
            a = -LENGTH + i * 1.2
            b = a + 1.2
            low = 0
            for high in levels:
                # Three of the 28 exposed boxes still have apples.
                _hall.cases(wood, fruit, rng, side, EDGE, a, b, 3 if i == 1 else 2,
                            low, high, full_share=0.17)
                low = high
            y0, y1 = sorted((side * (EDGE - 0.34), side * (EDGE - 0.019)))
            # A short shim takes the load at the downhill end. The
            # highest stack also has room for a wedge at the uphill end.
            _crates.board(wood, (b - 0.14, y0, high), (b, y1, plane(b) - 0.1), 0,
                          _hall.PALE, skip="-z")
            if i == 0:
                left, right = a + 0.01, a + 0.47
                _hall.elevation(wood, side, EDGE, [(left, high, 0.012), (right, high, 0.012),
                                (right, plane(right) - 0.1, 0.012), (left, plane(left) - 0.1, 0.012)],
                                _kit.weathered(0.27, 1.14))
        # Sawn edge of the runner beneath the tops, cut level at the floor.
        foot = LENGTH - 0.1 * 7.2 / 0.76
        for x0, x1 in [(-LENGTH, 0), (0, foot), (foot, 3.2)]:
            _hall.elevation(wood, side, EDGE, [(x0, plane(x0) - _hall.THICKNESS, 0.006),
                            (x1, plane(x1) - _hall.THICKNESS, 0.006),
                            (x1, max(0, plane(x1) - 0.1), 0.006),
                            (x0, max(0, plane(x0) - 0.1), 0.006)], _kit.weathered(0.48, 0.78))
        _hall.elevation(wood, side, EDGE, [(3.2, 0, 0), (LENGTH, 0, 0),
                        (3.204, plane(3.204) - 0.001, 0), (3.2, plane(3.2) - _hall.JOINT, 0)],
                        _kit.weathered(0.43, _crates.END_GRAIN))
    # Short returns close the gap between the runner and the stacks.
    for side in (-1, 1):
        y = side * EDGE
        for depth, inset in [(_hall.THICKNESS, 0.011), (0.10, 0.02)]:
            b = min(3.2, LENGTH - depth * _hall.SIZE[0] / _hall.SIZE[1])
            corners = [(x, y - side * d, plane(x) - depth)
                       for x, d in [(-LENGTH, 0), (b, 0), (b, inset), (-LENGTH, inset)]]
            _crates.face(wood, corners, [(x, u) for x, u, z in corners], _hall.SHADOW, -_hall.UP)
    stand = _kit.new_bmesh()
    _crates.board(stand, (-LENGTH, -EDGE, 0), (LENGTH, EDGE, _hall.SIZE[1]), 0, _hall.PALE)
    for v in stand.verts:
        if v.co.x > 0:
            v.co.z = min(v.co.z, 0.001)
    parts = [_hall.tops(True), _hall.part(wood, "Cleats and boxes"),
             _hall.part(fruit, "Fruit behind slats", _kit.cloth(_kit.CLOTH_APPLES + 78))]
    return _kit.Model(NAME, _hall.SIZE, CAP, parts, stand, 0.062, ground=False)
