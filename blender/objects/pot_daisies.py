"""A long tom of marguerites with deeply divided leaves."""

from math import tau
from random import Random

from . import _kit
from ._garden import TURN, UP, radial
from ._hall import part
from ._kit import linear, mul
from ._paved_yard import STEM, flower, planter
from ._square import facet, turned

SIZE = (0.56, 0.7, 0.56)
LEAF = linear("#88b18a")


def build():
    parts = planter([(0.127, 0), (0.12, 0.022), (0.178, 0.352),
                     (0.2, 0.358), (0.2, 0.425), (0.178, 0.41)],
                    [0, 0.03, 0.05, 0.11, 0.55, 0.19], sharp=(1, 2, 3, 4))
    flowers, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(262)
    for tier, (count, radius, height, tilt) in enumerate([
        (3, 0.067, 0.675, 0.48), (7, 0.184, 0.615, 0.96), (10, 0.249, 0.516, 2.9),
    ]):
        for i in range(count):
            a = tier * TURN + (i + rng.uniform(-0.19, 0.19)) * tau / count
            out = radial(a)
            side = UP.cross(out)
            base = UP * 0.412 + out * (0.55 * radius)
            head = UP * (height + rng.uniform(-0.023, 0.007))
            head += out * (radius + rng.uniform(-0.019, 0.008))
            normal = (UP + radial(a + rng.uniform(-0.41, 0.41)) * tilt).normalized()
            facet(flowers, [base - side * 0.008, base + side * 0.008, head],
                  [mul(STEM, 0.53), STEM, STEM])
            flower(flowers, head, normal, rng.uniform(0.033, 0.043), 6, a)
            # Paired divisions open off either side of a flowering stem.
            tone = mul(LEAF, rng.uniform(0.69, 1.21))
            for j in range(3 if tier != 1 else 4):
                node = base.lerp(head, 0.13 + 0.097 * j)
                aim = radial(a + (-1) ** j * rng.uniform(0.32, 1.24))
                point = node + aim * rng.uniform(0.069, 0.115)
                point += UP * (0.143 - tier * 0.049 + rng.uniform(-0.033, 0.052))
                w = (UP.cross(aim) + UP * rng.uniform(-0.62, 0.62)) * 0.032
                facet(flowers, [node - w, node + w, point],
                      [mul(tone, 0.42), mul(tone, 0.78), mul(tone, 1.37)])
            facet(shadow, [base, head + side * 0.042, head - side * 0.042], [LEAF] * 3)
    turned(shadow, [(0.124, 0), (0.198, 0.42), (0.213, 0.538), (0.088, 0.642)], 9, [], closed=True)
    parts.append(part(flowers, "Marguerites", _kit.coat(0.14)))
    return _kit.Model("pot-daisies", SIZE, 360, parts, shadow, 0.018, cull=False)
