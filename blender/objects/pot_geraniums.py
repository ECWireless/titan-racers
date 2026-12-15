"""A rolled clay lip almost hidden under zoned leaves and carmine heads."""

from random import Random

from . import _kit
from ._garden import TURN, UP, radial, stem, strip
from ._kit import linear, mul
from ._square import bloom, turned

SIZE = (0.5, 0.62, 0.5)
RIM = 0.17
LIP = 0.3
CLAY = linear("#a55944")
GREEN = linear("#487336")
SOIL = linear("#49372c")


def build():
    pot, leaves, shadow = (_kit.new_bmesh() for _ in range(3))
    profile = [(0.108, 0), (0.153, 0.237), (RIM, 0.244), (RIM, LIP),
               (0.148, LIP), (0.146, 0.277)]
    faces = turned(pot, profile, 10, [mul(CLAY, k) for k in (1, 0.66, 1.16, 1.45, 0.78)])
    soil = pot.faces.new([f.verts[3] for f in faces[-10:]])
    _kit.paint(pot, SOIL, [soil])

    rng = Random(71)
    for j in range(18):
        out = radial(j * TURN)
        side = UP.cross(out) * rng.uniform(0.064, 0.084)
        side.z = rng.uniform(-0.023, 0.023)
        reach = rng.uniform(0.21, 0.24) - 0.11 * (j / 18) ** 2
        height = rng.uniform(0.321, 0.346) + 0.0065 * j
        root = UP * (0.28 + 0.005 * j)
        mid = out * (reach * 0.55) + UP * height
        rim = out * (reach * 0.84) + UP * (height + rng.uniform(-0.032, 0.022))
        tip = out * reach + UP * (rim.z - 0.014)
        color = mul(GREEN, rng.uniform(0.63, 1.38))
        strip(leaves, [root, mid - side, mid + side, rim - side * 0.65, rim + side * 0.65, tip],
              [mul(color, k) for k in (0.41, 0.96, 1.31, 0.67, 0.82, 1.24)])

    for i, (reach, h, r) in enumerate(((0.135, 0.493, 0.047), (0.145, 0.474, 0.04),
                                       (0.119, 0.515, 0.046), (0.057, 0.547, 0.043))):
        out = radial(i * TURN - 0.26)
        head = out * reach + UP * h
        color = linear("#db2042" if i % 3 else "#bd1530")
        stem(leaves, [UP * 0.275, head], 0.006, GREEN)
        for j in range(3):
            side = radial(i * TURN + j * 2.09)
            normal = (UP + side * 1.37 + out * 0.66).normalized()
            center = head + side * (r * 0.72) + UP * (0.025 if j == 1 else -0.004)
            fork = head.lerp(UP * 0.275, 0.15)
            edge = UP.cross(side) * 0.007
            strip(leaves, [fork - edge, fork + edge, center], [GREEN] * 3)
            bloom(leaves, center, normal, r, 5, mul(color, 0.87 + 0.19 * j), i + j)
    turned(shadow, [(0.107, 0), (0.16, 0.3), (0.213, 0.377), (0.094, 0.52)], 8, [], closed=True)
    parts = [_kit.Part(_kit.to_object(pot, "fired clay", 43), _kit.coat(0.22)),
             _kit.Part(_kit.to_object(leaves, "geraniums", False), _kit.coat(0.18), 0.53)]
    return _kit.Model("pot-geraniums", SIZE, 420, parts, shadow, 0.09, cull=False)
