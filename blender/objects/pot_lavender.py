"""A low mound of narrow, silvery leaves with the spikes well clear of it."""

from math import tau
from random import Random

from . import _kit
from ._garden import TURN, UP, radial
from ._hall import part
from ._kit import linear, mul
from ._paved_yard import bud, planter
from ._square import facet, turned

SIZE = (0.6, 0.8, 0.6)
SAGE = linear("#9db6a9")
MAUVES = ("#a48aca", "#b69bdb", "#927ab6")


def build():
    parts = planter([(0.145, 0), (0.135, 0.026), (0.192, 0.322),
                     (0.22, 0.355), (0.209, 0.397), (0.176, 0.376)],
                    [0, 0.02, 0.12, 0.24, 0.75, 0.07], sharp=(1, 2))
    shoots, heads, shadow = (_kit.new_bmesh() for _ in range(3))
    rng = Random(482)
    # Separate tiers of flowering shoots, with the outer tier leaning
    # nearly sideways. Measure the clearance along the shoot.
    for tier, (count, radius, height) in enumerate([
        (4, 0.078, 0.79), (8, 0.216, 0.737), (12, 0.289, 0.605),
    ]):
        for i in range(count):
            a = tier * TURN + tau * (i + rng.uniform(-0.19, 0.19)) / count
            out = radial(a)
            side = UP.cross(out)
            root = out * (radius * 0.46) + UP * 0.377
            tip = out * (radius + rng.uniform(-0.016, 0.008))
            tip += UP * (height + rng.uniform(-0.034, 0.009))
            axis = (tip - root).normalized()
            base = tip - axis * rng.uniform(0.062, 0.081)
            edge = side * 0.007
            facet(shoots, [root - edge, root + edge, base + axis * 0.023],
                  [mul(SAGE, 0.52), SAGE, SAGE])
            violet = linear(MAUVES[i % 3])
            bud(heads, base, tip, 0.4, rng.uniform(0.014, 0.019), 3,
                [mul(violet, 0.49), violet, mul(violet, 1.48)], a)
            facet(shadow, [root, tip - side * 0.018, tip + side * 0.018], [SAGE] * 3)

    # Fans of lance-shaped leaves. A low skirt crosses the lip, then
    # progressively shorter runs inward take the crown up to the spikes.
    for tier, (count, radius, height) in enumerate([
        (10, 0.284, 0.49), (11, 0.254, 0.564), (8, 0.172, 0.642), (5, 0.068, 0.69),
    ]):
        for i in range(count):
            a = tier * TURN + tau * (i + rng.uniform(-0.14, 0.14)) / count
            out = radial(a)
            root = out * (radius * 0.51) + UP * 0.385
            for j in (-1, 0, 1):
                aim = radial(a + j * rng.uniform(0.16, 0.33))
                point = aim * (radius + rng.uniform(-0.012, 0.014))
                point += UP * (height + rng.uniform(-0.046, 0.017))
                twist = rng.uniform(-0.34, 0.34)
                width = (UP.cross(aim) + UP * twist) * rng.uniform(0.017, 0.031)
                color = mul(SAGE, rng.uniform(0.65, 1.22))
                facet(shoots, [root - width, root + width, point],
                      [mul(color, 0.38), mul(color, 0.71), mul(color, 1.34)])
    turned(shadow, [(0.14, 0), (0.212, 0.39), (0.248, 0.509), (0.102, 0.66)], 9, [], closed=True)
    parts += [part(shoots, "Silver shoots", _kit.coat(0.1)),
              part(heads, "Lavender spikes", _kit.coat(0.14), True)]
    return _kit.Model("pot-lavender", SIZE, 380, parts, shadow, 0.019, cull=False)
