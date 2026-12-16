"""Four newly made picking lugs with through grips at either end."""

import math
from random import Random

from mathutils import Matrix, Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._orchard import IRON, PINE

SIZE = (0.80, 1.36, 0.36)
HEIGHT = SIZE[1] / 4
X, Y = 0.394, 0.171


def build():
    wood, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(446)

    def pine():
        return _kit.mul(_kit.mix(PINE, _kit.SILVER, rng.uniform(0, 0.34)), rng.uniform(0.79, 1.15))

    for index, (dx, dy, yaw) in enumerate([(0, -0.005, 0.4), (0.003, 0.001, -0.92),
                                           (-0.004, 0.004, 0.48), (0.001, -0.002, -0.83)]):
        start = len(wood.verts)
        board(wood, (-X, -Y, 0), (X, Y, 0.019), 0, pine(), skip="-z" if not index else "")
        covered = index < 3
        for side in (-1, 1):
            a, b = sorted((side * (X - 0.018), side * X))
            c, d = sorted((side * (Y - 0.016), side * Y))
            # The top board spans the grip. Slim vertical cleats close the
            # ends of the slot and carry the weight of the box above it.
            grip = rng.uniform(0.215, 0.229)
            back = ("+x" if side < 0 else "-x") if covered else ""
            for low, high in [(0.019, grip), (grip + 0.058, HEIGHT)]:
                board(wood, (a, -Y + 0.016, low), (b, Y - 0.016, high), 1,
                      pine() if side > 0 or index != 1 else _kit.weathered(0.79),
                      skip="-y +y " + back + (" -z" if low == 0.019 else ""))
            for end in (-1, 1):
                left, right = sorted((end * (Y - 0.016), end * (Y - 0.069)))
                board(wood, (a, left, grip), (b, right, grip + 0.058), 2, pine(),
                      skip="-z +z " + back + ("-y" if end < 0 else "+y"))
            split = rng.uniform(0.104, 0.117)
            for low, high in [(0.019, split), (split + 0.017, 0.207), (0.234, HEIGHT)]:
                board(wood, (-X, c, low), (X, d, high), 0, pine(),
                      skip="" if not covered else ("+y" if side < 0 else "-y") + " -z -x +x")
                if covered and low < 0.2:
                    continue
                for end in (-1, 1):
                    x = end * (X - 0.012)
                    z = 0.5 * (low + high)
                    uv = [(x + u, z + v) for u, v in
                          [(-0.005, 0), (0, -0.005), (0.005, 0), (0, 0.005)]]
                    face(wood, [(u, side * (Y + 0.0007), h) for u, h in uv], uv,
                         IRON, Vector((0, side, 0)))
            if covered:
                for end in (-1, 1):
                    edge = [(c, 0.019), (d, 0.019), (d, HEIGHT), (c, HEIGHT)]
                    face(wood, [(end * X, y, h) for y, h in edge], edge,
                         _kit.mul(pine(), 0.56), Vector((end, 0, 0)))
                # Where only a narrow slot shows, draw the far wall as a
                # single shadowed plane. It faces inward into the empty lug.
                for normal, u, distance in [(Vector((side, 0, 0)), Y, X),
                                            (Vector((0, side, 0)), X, Y)]:
                    along = normal.cross(Vector((0, 0, 1)))
                    uv = [(-u, 0.019), (u, 0.019), (u, HEIGHT), (-u, HEIGHT)]
                    face(wood, [normal * (distance - 0.018) + along * t + Vector((0, 0, h))
                                for t, h in uv], uv, _kit.mul(PINE, 0.19), -normal)
        turn = Matrix.Rotation(math.radians(yaw), 3, "Z")
        for v in list(wood.verts)[start:]:
            v.co = turn @ v.co + Vector((dx, dy, HEIGHT * index))

    board(shadow, (-X, -Y, 0), (X, Y, SIZE[1]), 0, PINE)
    stock = part(wood, "Pine lugs")
    stock.object.visible_shadow = False
    return _kit.Model("lug-stack", SIZE, 420, [stock], shadow, 0.035)
