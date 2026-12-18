"""A faded flatweave runner with a row of stepped stars and short knotted fringe."""

import random

from mathutils import Vector

from . import _crates, _kit
from ._hall import UP, part

SIZE = (5.6, 0.03, 1.9)
MADDER = _kit.linear("#a64943")
WINE = _kit.linear("#742e35")
WOOL = _kit.linear("#d1b991")
SLATE = _kit.linear("#444f5a")
ROSE = _kit.linear("#bf7360")


def build():
    cloth, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = random.Random(570)
    _, tint = _kit.layers(cloth)

    def patch(points, color):
        f = _crates.face(cloth, points, [(x, y) for x, y, z in points], color, UP)
        for loop in f.loops:
            x, y, _ = loop.vert.co
            # Worn lighter through the center of the old hallway.
            faded = 0.22 * (1 - abs(y)) * (1 - 0.15 * abs(x))
            loop[tint] = (*_kit.mix(color, ROSE, faded), 1)

    def band(outer, inner, color):
        for j in range(4):
            k = (j + 1) % 4
            patch([outer[j], outer[k], inner[k], inner[j]], color)

    def rectangle(a, b, z):
        return [(-a, -b, z), (a, -b, z), (a, b, z), (-a, b, z)]

    # The binding pulls up at one corner. Only the outer two stripes lift.
    last = rectangle(2.733, 0.95, 0)
    for inset, height, color in [(0, 0.007, WINE), (0.038, 0.008, WINE), (0.058, 0.008, WOOL),
                                 (0.126, 0.008, MADDER), (0.145, 0.008, SLATE), (0.17, 0.008, WOOL)]:
        ring = rectangle(2.733 - inset, 0.95 - inset, height)
        if inset < 0.05:
            ring[2] = (ring[2][0], ring[2][1], 0.029 if inset == 0 else 0.016)
        if inset == 0:
            for j in range(4):
                k = (j + 1) % 4
                pts = [last[j], last[k], ring[k], ring[j]]
                _crates.face(cloth, pts, [(x + y, z) for x, y, z in pts], WINE, Vector(ring[j][:2] + (0,)))
        else:
            band(last, ring, color)
        last = ring

    step = 2.563 / 5
    for i in range(-2, 3):
        x = i * 2 * step

        def diamond(scale):
            return [(x + u * step * scale, v * 0.78 * scale, 0.008)
                    for u, v in [(0, -1), (1, 0), (0, 1), (-1, 0)]]

        rim = diamond(1)
        corners = [(x + u, v, z) for u, v, z in rectangle(step, 0.78, 0.008)]
        for j in range(4):
            patch([corners[j], rim[j], rim[j - 1]], _kit.mul(MADDER, rng.uniform(0.88, 1.11)))
        band(rim, diamond(0.9), WINE)
        band(diamond(0.9), diamond(0.82), WOOL if i % 2 else ROSE)
        field = diamond(0.82)
        star = diamond(0.58)
        for j in range(4):
            k = (j + 1) % 4
            a, b = corners[k][:2]
            notch = (0.83 * x + 0.17 * a, 0.17 * b, 0.008)
            patch([field[j], field[k], star[k], notch, star[j]], SLATE if i % 2 else WINE)
            patch([star[j], notch, star[k], (x, 0, 0.008)], ROSE if i % 2 else WOOL)
    for sign in (-1, 1):
        def base(y):
            h = 0.007 + (0.022 * (y + 0.95) / 1.9 if sign > 0 else 0)
            return (sign * 2.733, y, h)

        for j in range(24):
            a = -0.91 + j * 0.076
            length = rng.uniform(2.774, 2.8)
            patch([base(a), (length * sign, a + rng.uniform(0.02, 0.058), 0.002), base(a + 0.075)],
                  _kit.mul(WOOL, rng.uniform(0.63, 1)))
    _crates.board(shadow, (-2.733, -0.95, 0), (2.733, 0.95, 0.008), 0, WINE, skip="-z")
    return _kit.Model("carpet", SIZE, 300, [part(cloth, "Wool", _kit.cloth(_kit.CLOTH_BURLAP))],
                      shadow, 0.018, cull=False)
