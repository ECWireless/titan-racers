"""A turned lawn pin. The grain follows the length of the blank."""

from math import atan2, cos

from . import _kit
from ._crockery import turn
from ._kit import linear, mul
from ._square import turned

SIZE = (0.1, 0.3, 0.1)
BEECH = linear("#d1ae80")
BAND = linear("#486981")


def build():
    pin, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    # Height and radius in millimeters. The eight belly points include
    # the full diameter on both axes of the loose box.
    rings = turn(pin, [(0, 35, 5, BEECH), (99, 50, 8, BEECH),
                       (163, 38, 5, BEECH), (188, 28, 5, BAND),
                       (229, 17, 6, BEECH), (252, 31, 6, BEECH),
                       (275, 33, 6, BEECH), (300, 12, 6, BEECH)], mul(BEECH, 0.6))
    _, tint = _kit.layers(pin)
    for ring in rings:
        for v in ring:
            a = atan2(v.co.y, v.co.x) + v.co.z * 0.54
            for loop in v.link_loops:
                if loop[tint][0] > 0.2:
                    k = 0.95 + 0.13 * cos(3 * a) + 0.07 * cos(5 * a)
                    loop[tint] = (*mul(loop[tint][:3], k), 1)
    turned(shadow, [(0.035, 0), (0.05, 0.1), (0.026, 0.3)], 5, [], closed=True)
    part = _kit.Part(_kit.to_object(pin, "waxed beech"), _kit.coat(0.36))
    return _kit.Model("skittle", SIZE, 90, [part], shadow, 0.03, ground=False, cull=False)
