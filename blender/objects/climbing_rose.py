"""Three old canes fanned against the wash, with the most bloom at right."""

from math import cos, sin, tau
from random import Random

from mathutils import Vector

from . import _kit
from ._garden import UP, stem, strip
from ._kit import linear, mul
from ._shapes import tube
from ._square import bloom
from ._yard import IRON

SIZE = (1.3, 2.6, 0.3)
WIRES = (0.94, 1.58, 2.19)
HEIGHTS = (0, 0.445, WIRES[0], WIRES[1], WIRES[2], 2.395)
CANES = [(-0.026, -0.068, -0.279, -0.379, -0.252, -0.416),
         (0, -0.021, -0.1, 0.006, -0.041, 0.182),
         (0.021, 0.094, 0.382, 0.305, 0.427, 0.342)]
# Heights of sprays on each cane. Two flowers open together at a cluster.
SPRAYS = [(0.957, 1.211, 1.37, 1.61, 1.768, 2.103, 2.33),
          (1.18, 1.48, 1.714, 1.917, 2.112, 2.384),
          (1.031, 1.383, 1.552, 1.847, 2.08, 2.315)]
CLUSTERS = ((0, 5), (1, 3), (1, 5), (2, 2), (2, 4), (2, 5))
WOOD = linear("#634935")
FRONT = Vector((0, -1, 0))
RIGHT = Vector((1, 0, 0))


def wires(bm):
    for z in WIRES:
        stem(bm, [Vector((x, 0.099, z)) for x in (-0.593, 0.593)], 0.005, IRON)
        for x in (-0.593, 0.593):
            eye = tube(bm, [Vector((x, y, z)) for y in (0.087, 0.15)],
                       [0.015, 0.009], 3, True, True)
            _kit.paint(bm, IRON, eye)


def spray(bm, rng, p, flowering):
    for j in range(5):
        a = p.z * 6 + (j + rng.uniform(-0.22, 0.22)) * tau / 5
        direction = RIGHT * cos(a) + UP * sin(a)
        side = (RIGHT * sin(a) - UP * cos(a)) * rng.uniform(0.038, 0.066)
        side.y = rng.uniform(-0.028, 0.028)
        end = p + direction * rng.uniform(0.132, 0.208) + FRONT * rng.uniform(0.051, 0.182)
        fold = p.lerp(end, 0.48) + FRONT * 0.026
        color = mul(linear("#496e34"), rng.uniform(0.67, 1.32))
        strip(bm, [fold - side, p, end, fold + side],
              [color, mul(color, 0.39), mul(color, 1.56), mul(color, 0.83)])
    if flowering:
        for sign in (-1, 1):
            normal = (FRONT + RIGHT * (0.61 * sign) + UP * rng.uniform(-0.63, 0.41)).normalized()
            center = p + normal * 0.091 + UP * (sign * 0.036)
            bloom(bm, center, normal, 0.076 if sign == 1 else 0.06, 5,
                  linear("#f1bfbd" if sign == 1 else "#da8e96"), rng.random() * tau, anchor=p)


def build():
    plant, metal, shadow = (_kit.new_bmesh() for _ in range(3))
    rng = Random(263)
    wires(metal)
    for i, xs in enumerate(CANES):
        path = [Vector((x, y, z)) for x, y, z in
                zip(xs, (0.022, 0.047, 0.081, 0.084, 0.087, 0.032), HEIGHTS)]
        stem(plant, path, [0.023, 0.019, 0.016, 0.013, 0.011, 0.006], WOOD)
        for p in path[2:5]:
            # Two crossed ends of a bast tie over the cane at the wire.
            for sign in (-1, 1):
                a = p - RIGHT * 0.026 + UP * (0.017 * sign)
                b = p + RIGHT * 0.026 - UP * (0.017 * sign)
                strip(plant, [a, b, p + FRONT * 0.023 + UP * 0.013], [linear("#a29368")] * 3)
        for j, height in enumerate(SPRAYS[i]):
            k = next(k for k, z in enumerate(HEIGHTS) if z >= height)
            t = (height - HEIGHTS[k - 1]) / (HEIGHTS[k] - HEIGHTS[k - 1])
            spray(plant, rng, path[k - 1].lerp(path[k], t), (i, j) in CLUSTERS)
        stem(shadow, path[:3], 0.019, WOOD)
        stem(shadow, [p + FRONT * 0.09 for p in path[2:]], [0.07, 0.137, 0.138, 0.086], WOOD, 4, True)
    parts = [_kit.Part(_kit.to_object(plant, "trained rose", False), _kit.coat(0.12), 0.61),
             _kit.Part(_kit.to_object(metal, "wall wires", True), _kit.coat(0.37))]
    return _kit.Model("climbing-rose", SIZE, 700, parts, shadow, 0.12, cull=False)
