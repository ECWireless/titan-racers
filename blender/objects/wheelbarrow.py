"""A pressed steel barrow with ash grips and a replacement pneumatic wheel."""

import math

import bmesh
from mathutils import Vector

from . import _kit, _shapes
from ._hall import part

SIZE = (0.6, 0.55, 1.3)
RADIUS = 0.161
AXLE = -0.65 + RADIUS
STEEL = _kit.linear("#65767b")
BRIGHT = _kit.linear("#b1bab9")
RIM = _kit.linear("#783e36")
TIRE = _kit.linear("#292c30")
FRAME = _kit.linear("#445658")
LOAM = _kit.linear("#574338")


def tube(bm, path, r, sides, color, caps=False):
    hint = Vector((1, 0, 0)) if len(path) > 2 else Vector((0, 0, 1))
    faces = _shapes.tube(bm, [Vector(p) for p in path], r, sides, caps, caps, hint=hint)
    _kit.paint(bm, color, faces)


def wheel(rubber, iron, shadow):
    # Axial sections from one bead to the other, including the pressed
    # wheel center. A single spindle through the forks closes the hubs.
    def ring(x, radius):
        return [(x, AXLE + radius * math.cos(i * math.pi / 6),
                 RADIUS + radius * math.sin(i * math.pi / 6)) for i in range(12)]

    rings = [ring(x, r) for x, r in [(-0.042, 0.084), (-0.05, 0.131), (-0.029, RADIUS),
                                     (0.029, RADIUS), (0.05, 0.131), (0.042, 0.084)]]
    _kit.paint(rubber, TIRE, _shapes.loft(rubber, rings, lambda i, j: (0, 0)))
    for sign in (-1, 1):
        dish = [ring(0.042 * sign, 0.084), ring(0.029 * sign, 0.027)]
        if sign < 0:
            dish.reverse()
        _kit.paint(iron, RIM, _shapes.loft(iron, dish, lambda i, j: (0, 0)))
    tube(iron, [(-0.099, AXLE, RADIUS), (0.099, AXLE, RADIUS)], 0.028, 8, BRIGHT, True)
    tube(shadow, [(-0.047, AXLE, RADIUS), (0.047, AXLE, RADIUS)], RADIUS, 10, TIRE, True)


def tray(shell, earth, shadow):
    # Broader at the handles. The nose kicks up to clear the tire.
    def rim(w, nose, heel, z, dent=0):
        return [(w * x, nose + (heel - nose) * y, z - dent * d) for x, y, d in
                [(-0.62, 0, 0), (0.62, 0, 0), (0.84, 0.088, 0), (0.95, 0.42, 0.6),
                 (1, 0.91, 0), (0.86, 1, 0), (-0.87, 1, 0), (-1, 0.91, 0),
                 (-0.93, 0.36, 1), (-0.84, 0.088, 0)]]

    rings = [rim(0.184, -0.206, 0.206, 0.216),
             rim(0.287, -0.442, 0.325, 0.529, 0.012),
             rim(0.3, -0.454, 0.337, 0.534, 0.012),
             rim(0.296, -0.45, 0.333, 0.55, 0.012),
             rim(0.28, -0.433, 0.318, 0.547, 0.012),
             rim(0.21, -0.282, 0.237, 0.337)]
    faces = _shapes.loft(shell, rings, lambda i, j: (0, 0), cap_start=True)
    for i, f in enumerate(faces):
        tone = [STEEL, FRAME, STEEL, BRIGHT, BRIGHT, FRAME][i // 10]
        _kit.paint(shell, tone, [f])
    _shapes.loft(shadow, [rings[0], rings[3]], lambda i, j: (0, 0), cap_start=True, cap_end=True)

    # A partial load pushed up toward the nose. The soil meets the
    # last ring of steel, hiding the inner floor of the bowl.
    edge = rings[-1]
    mound = rim(0.163, -0.253, 0.124, 0.409)
    ridge = [(x, y, z + 0.021 * math.sin(8 * i) - 0.12 * y) for i, (x, y, z) in enumerate(mound)]
    faces = _shapes.loft(earth, [edge, ridge], lambda i, j: (j * 0.11, i * 0.1), cap_end=True)
    for i, f in enumerate(faces):
        _kit.paint(earth, _kit.mul(LOAM, 0.87 + 0.16 * math.cos(i * 7)), [f])


def chassis(iron, grips, shadow):
    for sign in (-1, 1):
        def path(points):
            return [(sign * x, y, z) for x, y, z in points]

        shaft = path([(0.078, AXLE, RADIUS), (0.123, -0.192, 0.202),
                      (0.179, 0.204, 0.202), (0.244, 0.495, 0.354)])
        tube(iron, shaft, 0.019, 6, FRAME)
        tube(shadow, [shaft[0], shaft[2], (0.254 * sign, 0.627, 0.386)], 0.023, 3, FRAME)
        tube(grips, path([(0.24, 0.469, 0.341), (0.248, 0.51, 0.36),
                          (0.264, 0.643, 0.384)]), [0.022, 0.026, 0.024], 6, _kit.weathered(0.28, 1.28), True)
        # A broad bent foot at the rear and the stay back to the fork.
        leg = path([(0.144, -0.04, 0.204), (0.258, 0.287, 0.0175),
                    (0.281, 0.616, 0.009), (0.224, 0.413, 0.311)])
        tube(iron, leg, 0.018, 5, FRAME)
        tube(shadow, leg, 0.018, 3, FRAME)
        tube(iron, path([(0.081, AXLE, RADIUS), (0.18, -0.344, 0.437)]), 0.013, 4, STEEL)
    tube(iron, [(-0.272, 0.573, 0.073), (0.272, 0.573, 0.073)], 0.014, 5, STEEL)


def build():
    shell, earth, rubber, iron, grips, shadow = (_kit.new_bmesh() for _ in range(6))
    wheel(rubber, iron, shadow)
    tray(shell, earth, shadow)
    chassis(iron, grips, shadow)
    for bm in (shell, earth):
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
    parts = [part(shell, "Scoured steel", _kit.coat(0.58), 43),
             part(earth, "Soil", _kit.concrete()), part(rubber, "Tire", _kit.coat(0.14), 66),
             part(iron, "Fork and stays", _kit.coat(0.33), 62), part(grips, "Ash", _kit.timber(), 68)]
    return _kit.Model("wheelbarrow", SIZE, 550, parts, shadow, 0.075)
