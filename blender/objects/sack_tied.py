"""A squat grain sack pulled shut off center, with a flared, pleated tuft."""

import math

from mathutils import Vector

from . import _kit
from ._shapes import sack_cloth, sack_shadow, tube

SIZE = (0.42, 0.50, 0.40)
# Height, radius, drift toward the tied side, depth of the gathers.
PROFILE = [
    (0, 0.157, 0, 0), (0.012, 0.184, 0, 0), (0.046, 0.195, 0, 0),
    (0.080, 0.194, 0, 0), (0.108, 0.188, 0, 0), (0.130, 0.190, 0, 0),
    (0.175, 0.187, 0.003, 0.002), (0.215, 0.178, 0.009, 0.006),
    (0.247, 0.163, 0.015, 0.012), (0.280, 0.140, 0.023, 0.019),
    (0.315, 0.106, 0.032, 0.021), (0.350, 0.069, 0.039, 0.015),
    (0.379, 0.030, 0.044, 0.004), (0.395, 0.028, 0.044, 0.002),
    (0.420, 0.045, 0.040, 0.011), (0.450, 0.057, 0.024, 0.017),
    (0.471, 0.068, 0.008, 0.019), (0.464, 0.051, 0.009, 0.012),
    (0.438, 0.022, 0.027, 0.006),
]


def section(z, radius, drift, depth):
    ring = []
    for j in range(48):
        a = math.tau * j / 48
        lower = max(0, 1 - (z / 0.31) ** 3)
        fold = (z - 0.10 + 0.049 * math.cos(2 * a + 1)) / 0.022
        belly = 0.009 * math.sin(3 * a + z * 14) - 0.017 * math.exp(-fold ** 2)
        pleat = 1.05 * math.cos(6 * a - z * 8) + 0.35 * math.sin(11 * a + z * 6)
        r = radius + lower * belly + depth * pleat
        sag = depth * (0.81 * math.cos(a) + 0.42 * math.sin(4 * a))
        ring.append(Vector((drift + r * math.cos(a), 0.91 * r * math.sin(a), z + sag)))
    return ring


def build():
    rings = [section(*row) for row in PROFILE]
    body = sack_cloth(rings, 327, _kit.SACKING)
    # A folded seam rides up one panel and disappears into a gather.
    seam = _kit.new_bmesh()
    path = [ring[42] for ring in rings[1:12:2]]
    tube(seam, path, 0.0045, 3, hint=Vector((0, 1, 0)))
    _kit.paint(seam, _kit.mul(_kit.SACKING, 0.74))
    cord = _kit.new_bmesh()
    loop = [Vector((0.044 + 0.034 * math.cos(a), 0.031 * math.sin(a), 0.387 + 0.003 * math.cos(a)))
            for a in (math.tau * j / 8 for j in range(9))]
    tube(cord, loop, 0.007, 3)
    tube(cord, [loop[6], Vector((0.053, -0.049, 0.375)), Vector((0.062, -0.104, 0.320))],
         [0.007, 0.005, 0.003], 3, cap_end=True, hint=Vector((1, 0, 0)))
    _kit.paint(cord, _kit.linear("#70442a"))
    parts = [body, _kit.Part(_kit.to_object(seam, "seam"), body.finish),
             _kit.Part(_kit.to_object(cord, "cord"), _kit.cloth())]
    shadow = sack_shadow([(0, 0.18, 0), (0.16, 0.19, 0), (0.27, 0.15, 0.02),
                          (0.39, 0.034, 0.044), (0.47, 0.07, 0.01)])
    return _kit.Model("sack-tied", SIZE, 420, parts, shadow, 0.12)
