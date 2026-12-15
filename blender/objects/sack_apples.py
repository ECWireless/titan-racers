"""A deep turned cuff holding back a heap of red orchard apples."""

import math
import random

from mathutils import Vector

from . import _kit
from ._crates import fruit
from ._shapes import loft, rolled_sack, sack_shadow, tube

SIZE = (0.42, 0.42, 0.40)
PROFILE = [
    (0, 0.154, 0), (0.016, 0.184, 0), (0.055, 0.193, 0),
    (0.086, 0.192, 0), (0.115, 0.19, 0), (0.149, 0.184, 0.1),
    (0.207, 0.173, 0.4), (0.252, 0.153, 0.8), (0.282, 0.15, 1),
    (0.265, 0.177, 1), (0.278, 0.188, 1), (0.306, 0.18, 1),
    (0.317, 0.156, 1), (0.306, 0.137, 1), (0.244, 0.114, 0),
]


def build():
    body = rolled_sack(PROFILE, -0.032, 0.4, 185, _kit.mul(_kit.SACKING, 1.12))
    # The shaded layer beneath the whole fruit seals the gaps between apples.
    bed = _kit.new_bmesh()
    rings = [[(-0.01 + r * math.cos(a), r * math.sin(a), z)
              for a in (math.tau * j / 10 for j in range(10))]
             for r, z in [(0.135, 0.274), (0.069, 0.337)]]
    faces = loft(bed, rings, lambda i, j: rings[i][j % 10][:2], cap_end=True)
    _kit.paint(bed, _kit.mul(_kit.PRODUCE_RED, 0.24), faces)
    apples, stems = _kit.new_bmesh(), _kit.new_bmesh()
    rng = random.Random(73)
    places = [(0.097 * math.cos(a), 0.088 * math.sin(a), 0.312 + 0.014 * math.sin(a + 0.4))
              for a in (math.tau * j / 7 for j in range(7))]
    places += [(-0.045, 0.013, 0.365), (0.044, -0.016, 0.358)]
    for i, (x, y, z) in enumerate(places):
        axis = Vector((rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), 1)).normalized()
        color = _kit.mul(_kit.PRODUCE_RED, rng.uniform(0.9, 1.38))
        at = fruit(apples, Vector((x - 0.01, y, z)), axis, rng.uniform(0.047, 0.051),
                   rng.random() * math.tau, False, 6 if i >= 7 else 5, color, _kit.linear("#e36b29"))
        if i in (5, 7):
            tube(stems, [at - axis * 0.003, at + axis * 0.018], [0.0028, 0.0018], 3, cap_end=True)
    _kit.paint(stems, _kit.linear("#513726"))
    parts = [body, _kit.Part(_kit.to_object(bed, "bed"), _kit.cloth(_kit.CLOTH_APPLES + 85)),
             _kit.Part(_kit.to_object(apples, "apples"), _kit.coat(0.44), shadow_floor=0.3),
             _kit.Part(_kit.to_object(stems, "stems"), _kit.coat(0.1))]
    shadow = sack_shadow([(0, 0.17, 0), (0.10, 0.19, 0), (0.30, 0.18, -0.01), (0.39, 0.075, -0.01)])
    return _kit.Model("sack-apples", SIZE, 420, parts, shadow, 0.11)
