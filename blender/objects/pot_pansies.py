"""A shallow flared pot with a cushion of blotched garden pansies."""

from math import cos, sin, tau
from random import Random

from . import _kit
from ._garden import TURN, UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._paved_yard import STEM, planter
from ._square import facet, turned

SIZE = (0.52, 0.62, 0.52)
LEAF = linear("#87ae8b")
PETALS = ("#8569b2", "#f7edca", "#c3a9de", "#f2dd91", "#9171bb")
BLOTCH = linear("#49385e")
EYE = linear("#ffe588")


def pansy(bm, center, normal, radius, roll, color):
    right = UP.cross(normal).normalized() * radius
    up = normal.cross(right)
    # Two tall ears behind the wings and the broad lower lip. Cup the
    # petals slightly and stagger their depths where the margins overlap.
    for i, angle in enumerate((0.61, -0.61, 1.81, -1.81, 3.14)):
        a = angle + roll
        axis = up * cos(a) + right * sin(a)
        edge = normal.cross(axis)
        # The three lower petals carry a dark thumbprint each. Let the
        # markings run into one another at the throat below the eye.
        tip = center + axis * (0.86 if i < 2 else 0.81) + normal * (0.001 * i)
        base = center - axis * 0.24
        width = edge * (0.54 if i < 2 else 0.56)
        tone = mix(color, BLOTCH, 0.21) if i < 2 else color
        facet(bm, [base, tip - width, tip + width], [BLOTCH, tone, mul(tone, 1.13)])
        if i >= 2:
            p = center + normal * (0.002 + 0.00042 * i)
            end = p + axis * (0.4 if i < 4 else 0.46)
            facet(bm, [p - axis * 0.14, end - edge * 0.19, end + edge * 0.19],
                  [mul(BLOTCH, 0.54), BLOTCH, mix(BLOTCH, tone, 0.16)])
    p = center + normal * 0.0044
    facet(bm, [p - right * 0.16, p - up * 0.19, p + right * 0.16 + up * 0.025], [EYE] * 3)


def build():
    parts = planter([(0.13, 0), (0.124, 0.022), (0.183, 0.209),
                     (0.179, 0.268), (0.20, 0.314), (0.165, 0.296)],
                    [0, 0.08, 0.19, 0.04, 0.68, 0.18], sharp=(1, 3, 4), sides=8)
    plant, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(342)
    for tier, (count, reach, height, tilt) in enumerate([
        (3, 0.061, 0.571, 0.54), (6, 0.147, 0.536, 1.37), (9, 0.223, 0.479, 3.15),
    ]):
        for i in range(count):
            a = tier * TURN + tau * (i + rng.uniform(-0.13, 0.13)) / count
            out = radial(a)
            side = UP.cross(out)
            root = out * (reach * 0.53) + UP * 0.297
            head = out * (reach + rng.uniform(-0.011, 0.003))
            head += UP * (height + rng.uniform(-0.023, 0.008))
            normal = (UP + radial(a + rng.uniform(-0.27, 0.27)) * tilt).normalized()
            facet(plant, [root - side * 0.008, root + side * 0.008, head], [STEM] * 3)
            pansy(plant, head, normal, rng.uniform(0.047, 0.059),
                  rng.uniform(-0.42, 0.42), linear(PETALS[(i + 2 * tier) % len(PETALS)]))
            facet(shadow, [root, head + side * 0.053, head - side * 0.053], [LEAF] * 3)

            for j in range(2 if tier == 2 else 1):
                aim = radial(a + (-1) ** j * rng.uniform(0.15, 0.34))
                blade = root.lerp(head, 0.035 + j * 0.25)
                tip = aim * (0.117 + tier * 0.042 + 0.009 * j)
                tip += UP * (0.53 - tier * 0.078 + rng.uniform(-0.017, 0.018) + j * 0.059)
                w = (UP.cross(aim) + UP * rng.uniform(-0.34, 0.34)) * rng.uniform(0.048, 0.063)
                # Fold the lower skirt back over the lip of the pot.
                mid = blade.lerp(tip, 0.55) + UP * 0.039
                if tier == 2 and not j:
                    tip += aim * 0.011 - UP * 0.044
                    mid += aim * 0.015
                green = mul(LEAF, rng.uniform(0.67, 1.24))
                facet(plant, [blade, mid - w, tip - w * 0.48, tip + w * 0.43, mid + w],
                      [mul(green, k) for k in (0.36, 0.79, 1.3, 1.13, 0.64)])
    turned(shadow, [(0.128, 0), (0.197, 0.31), (0.20, 0.42), (0.079, 0.55)],
           8, [], closed=True)
    parts.append(part(plant, "Pansies", _kit.coat(0.12), True))
    return _kit.Model("pot-pansies", SIZE, 350, parts, shadow, 0.016, cull=False)
