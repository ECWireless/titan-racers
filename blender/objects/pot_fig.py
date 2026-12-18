"""A young fig, trained as an open cup with one taller leader."""

from math import atan2
from random import Random

from mathutils import Vector

from . import _kit
from ._garden import TURN, UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._paved_yard import STEM, bud, planter
from ._shapes import tube
from ._square import facet, turned
from ._veg import blade

SIZE = (1.0, 1.5, 1.0)
BARK = linear("#a5a199")
LEAF = linear("#739d7f")
FRESH = linear("#b0ce9e")
PLUM = linear("#94779f")
GREEN = linear("#bbc998")


def leaf(bm, shadow, node, a, pitch, roll, length, color):
    out = radial(a)
    axis = (out + UP * pitch).normalized()
    side = (UP.cross(out) + UP * roll).normalized()
    normal = axis.cross(side).normalized()
    side = normal.cross(axis)
    root = node + out * 0.046 + UP * 0.024
    w = UP.cross(out) * 0.005
    facet(bm, [node - w, node + w, root], [BARK, STEM, FRESH])
    tip = root + axis * length
    # Two lateral lobes on each side of the long central one. The veins
    # radiate from the petiole. The steepest leaves show their tops.
    wings = []
    for sign in ((-1, 1) if pitch < -0.73 else (1, -1)):
        wing = []
        for x, y in ((-0.035, 0.42), (0.233, 0.336), (0.601, 0.54), (0.63, 0.218)):
            curled = side * (sign * y) - normal * (y * (0.34 + sign * roll * 0.21))
            wing.append(root + (axis * x + curled) * length)
        wings.append(wing)
    blade(bm, root, tip, wings, [mix(color, FRESH, 0.61), color, mul(color, 0.74),
                                 mul(color, 1.2), color, mul(color, 1.38)], fold=True)
    for i, wing in enumerate(wings):
        facet(shadow, [node, tip, wing[2]], [color] * 3, i > 0)


def build():
    parts = planter([(0.2, 0), (0.191, 0.042), (0.267, 0.212),
                     (0.3, 0.485), (0.273, 0.581), (0.298, 0.611),
                     (0.287, 0.66), (0.247, 0.63)],
                    [0, 0.03, 0.11, 0.29, 0.03, 0.39, 0.83, 0.18],
                    sharp=(1, 4), stamp=3, sides=12)
    wood, leaves, fruit, shadow = (_kit.new_bmesh() for _ in range(4))
    rng = Random(5241)
    fork = Vector((-0.038, 0.022, 0.948))
    foot = UP * 0.621
    trunk = [foot, Vector((-0.031, -0.004, 0.774)), fork]
    _kit.paint(wood, BARK, tube(wood, trunk, [0.052, 0.029, 0.024], 4, hint=radial(0)))
    turned(shadow, [(0.196, 0), (0.295, 0.43), (0.277, 0.65)], 7, [], closed=True)
    tube(shadow, [foot, fork], 0.038, 3)
    for i, points in enumerate([
        [(-148, -14, 1.021), (-268, -104, 1.12), (-282, -249, 1.302)],
        [(64, -123, 1.02), (231, -163, 1.117), (283, -112, 1.261)],
        [(5, 148, 1.106), (0, 237, 1.247), (109, 286, 1.421)],
    ]):
        path = [fork] + [Vector((x / 1000, y / 1000, z)) for x, y, z in points]
        hint = radial(1.12 + i * 2.1)
        faces = tube(wood, path, [0.022, 0.017, 0.012, 0.005], 3, hint=hint)
        for k, face in enumerate(faces):
            _kit.paint(wood, mix(BARK, STEM, (k // 3) ** 2 * 0.14), [face])
        tube(shadow, path, [0.026, 0.022, 0.018, 0.009], 3, hint=hint)
        bearing = atan2(path[-1].y, path[-1].x)
        for j in range(10):
            t = 0.88 + 2.12 * j / 9
            section = min(int(t), 2)
            node = path[section].lerp(path[section + 1], t - section)
            a = bearing + j * TURN + rng.uniform(-0.27, 0.27)
            pitch = rng.uniform(-1.35, -0.34) + 0.041 * j
            length = rng.uniform(0.161, 0.184)
            green = mix(LEAF, FRESH, rng.uniform(0, 0.31) + 0.042 * j)
            leaf(leaves, shadow, node, a, pitch, rng.uniform(-0.72, 0.72), length, green)
            if j in (2, 7):
                skin = PLUM if (i + j) % 2 else GREEN
                tip = node + radial(a) * 0.053 - UP * 0.061
                bud(fruit, tip, node, 0.36, 0.034, 4, [mul(skin, 0.6), skin, GREEN], a)
    parts += [part(wood, "Fig limbs", _kit.coat(0.13), True),
              part(leaves, "Five-lobed leaves", _kit.coat(0.19), True),
              part(fruit, "Ripening figs", _kit.coat(0.23), True)]
    return _kit.Model("pot-fig", SIZE, 600, parts, shadow, 0.022, cull=False)
