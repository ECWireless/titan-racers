"""The cooper's casks, both in storage and out by the press."""

import math

from mathutils import Vector

from . import _kit, _shapes
from ._crates import face
from ._garden import UP, radial

IRON = _kit.linear("#40484c")
PINE = _kit.linear("#d6bc92")


def cask(wood, iron, rng, x, y, base, age, stored=False):
    # The shop keeps larger, squatter casks. Their tops sit just below
    # the rafters, where only the bung and the head show.
    n = 10 if stored else 12
    r, height = (0.44 if stored else 0.30), 0.90
    center = Vector((x, y, base))
    tone = _kit.mix(_kit.linear("#b49162"), _kit.SILVER, age)
    staves = [_kit.mul(tone, rng.uniform(0.67, 1.16)) for _ in range(n)]
    staves[rng.randrange(n)] = _kit.mix(PINE, tone, 0.39)

    def point(i, radius, rise):
        return center + radial(math.tau * i / n) * (radius * r) + UP * (rise * height)

    def band(bm, a, b, color):
        rings = [[point(j, *p) for j in range(n)] for p in (a, b)]
        faces = _shapes.loft(bm, rings, lambda i, j: ((a, b)[i][1] * height, j * 0.124))
        for i, f in enumerate(faces):
            _kit.paint(bm, color or staves[i], [f])

    def radius(h):
        # Parabolic taper toward the two heads, hoops let into the staves.
        return 1 - 0.093 * (2 * h - 1) ** 2

    start = (radius(0), 0)
    for h in ((0.083, 0.5, 0.917) if stored else (0.068, 0.31, 0.69, 0.932)):
        low, high = h - 0.028, h + 0.028
        a, b = (radius(low), low), (radius(high), high)
        band(wood, start, a, None)
        band(iron, a, b, _kit.mul(IRON, rng.uniform(0.8, 1.25)))
        start = b
    rim = (radius(1), 1)
    band(wood, start, rim, None)
    seat = rim if stored else (0.821, 0.961)
    if not stored:
        band(wood, rim, seat, _kit.mul(tone, 0.68))
    head = [point(j, *seat) for j in range(n)]
    face(wood, head, [(p.x, p.y) for p in head], _kit.mul(tone, 0.83), UP)
    p = center + radial(rng.random() * math.tau) * (r * 0.5) + UP * (height * seat[1])
    bung = _shapes.tube(wood, [p, p + UP * 0.018], [0.041, 0.036], 6, cap_end=True)
    _kit.paint(wood, _kit.mul(tone, 0.54), bung)
    _kit.paint(wood, PINE, bung[-1:])
