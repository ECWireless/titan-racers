"""A coopered tub of gray-green shoots with purple flower spikes."""

from math import tau
from random import Random

from . import _kit
from ._garden import TURN, UP, radial, stem, strip
from ._kit import linear, mul
from ._square import facet, turned
from ._yard import IRON, NEW

SIZE = (0.7, 0.9, 0.7)
STAVES = 14
RIM = 0.275
HEIGHT = 0.4
SAGE = linear("#88976e")


def cooperage(wood, hoops, rng):
    faces = turned(wood, [(0.229, 0), (RIM, HEIGHT), (0.25, HEIGHT)],
                   STAVES, [_kit.weathered(0.64), _kit.weathered(0.64, 1.3)])
    for j, f in enumerate(faces[:STAVES]):
        c = NEW if j == 11 else _kit.weathered(rng.uniform(0.42, 0.9), rng.uniform(0.63, 0.94))
        _kit.paint(wood, c, [f])
    soil = wood.faces.new([f.verts[3] for f in faces[-STAVES:]])
    _kit.paint(wood, linear("#48392d"), [soil])
    for z in (0.059, 0.307):
        r = 0.233 + z * 0.115
        turned(hoops, [(r, z), (r + 0.005, z + 0.041)], STAVES, [IRON])


def lavender(bm, rng):
    # A hummock with longer, lower blades at the outside.
    for j in range(54):
        a = j * TURN
        out = radial(a)
        fraction = rng.random() ** 0.6
        base = out * (0.212 * fraction) + UP * 0.39
        side = radial(a + rng.uniform(0.7, 2.5)) * rng.uniform(0.019, 0.042)
        tip = out * (0.076 + 0.254 * fraction) + UP * (0.672 - 0.154 * fraction + rng.uniform(-0.04, 0.04))
        c = mul(SAGE, rng.uniform(0.68, 1.28))
        strip(bm, [base - side, base + side, tip], [mul(c, 0.41), mul(c, 0.81), mul(c, 1.38)])

    for j in range(18):
        a = j * TURN
        out = radial(a)
        run = (j / 18) ** 0.64
        tip = out * (0.031 + 0.276 * run) + UP * (0.865 - 0.14 * run + rng.uniform(-0.045, 0.025))
        axis = (UP + out * (0.36 * run)).normalized()
        foot = tip - axis * rng.uniform(0.087, 0.145)
        base = UP * 0.395 + out * (0.17 * run)

        stem(bm, [base, foot + axis * 0.026], 0.006, SAGE)
        # The darker whorl of open flowers tapers to a lighter bud.
        color = linear(("#795caa", "#67519b", "#9074b4")[j % 3])
        ring = [foot.lerp(tip, 0.38) + radial(a + i * tau / 3) * 0.017 for i in range(3)]
        for i, p in enumerate(ring):
            facet(bm, [foot, p, ring[i - 1]], [mul(color, 0.42), color, color])
            facet(bm, [tip, ring[i - 1], p], [mul(color, 1.7), color, color])


def build():
    rng = Random(313)
    wood, iron, foliage, shadow = (_kit.new_bmesh() for _ in range(4))
    cooperage(wood, iron, rng)
    lavender(foliage, rng)
    turned(shadow, [(0.229, 0), (RIM, HEIGHT), (0.25, 0.557), (0.105, 0.738)],
           9, [], closed=True)
    parts = [_kit.Part(_kit.to_object(wood, "staves", False), _kit.timber()),
             _kit.Part(_kit.to_object(iron, "hoops", 39), _kit.coat(0.41)),
             _kit.Part(_kit.to_object(foliage, "lavender", False), _kit.coat(0.08), 0.55)]
    return _kit.Model("tub-lavender", SIZE, 450, parts, shadow, 0.11, cull=False)
