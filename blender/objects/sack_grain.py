"""A sack of grain with a worn wooden scoop buried in one side."""

import math

from mathutils import Vector

from . import _kit
from ._shapes import loft, rolled_sack, sack_shadow, tube

SIZE = (0.42, 0.42, 0.40)
PROFILE = [
    (0, 0.161, 0), (0.012, 0.186, 0), (0.042, 0.193, 0),
    (0.074, 0.193, 0), (0.103, 0.185, 0), (0.136, 0.188, 0.12),
    (0.165, 0.185, 0.2), (0.215, 0.167, 0.5), (0.257, 0.148, 1),
    (0.241, 0.17, 1), (0.25, 0.184, 1), (0.276, 0.183, 1),
    (0.294, 0.162, 1), (0.285, 0.143, 1), (0.22, 0.108, 0),
]


def patch(body):
    """Fit the repair to the simplified belly, with a little ease in the middle."""
    bm = _kit.new_bmesh()
    uv, _ = _kit.layers(bm)
    rows = []
    for i in range(4):
        row = []
        for j in range(4):
            x = -0.052 + 0.031 * j + 0.004 * i
            z = 0.126 + 0.026 * i - 0.005 * j
            hit, point, normal, _ = body.object.ray_cast((x, -0.25, z), (0, 1, 0))
            if not hit:
                raise ValueError("repair outside sack")
            edge = i in (0, 3) or j in (0, 3)
            row.append(bm.verts.new(point + normal * (0.003 if edge else 0.005)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(3):
            face = bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
            for loop in face.loops:
                loop[uv].uv = (loop.vert.co.x, loop.vert.co.z)
    _kit.paint(bm, _kit.SACKING_DARK)
    return _kit.Part(_kit.to_object(bm, "patch"), body.finish)


def build():
    body = rolled_sack(PROFILE, 0.045, 2.6, 276, _kit.mix(_kit.SACKING, _kit.HARDWOOD, 0.21))
    grain = _kit.new_bmesh()
    rings = []
    for r, z in [(0.135, 0.246), (0.114, 0.295), (0.084, 0.319), (0.042, 0.338)]:
        ring = []
        for j in range(12):
            a = math.tau * j / 12
            x, y = 0.012 + r * math.cos(a), 0.95 * r * math.sin(a)
            hollow = 0.019 * math.exp(-((x - 0.074) ** 2 + (y + 0.025) ** 2) / 0.0027)
            ring.append((x, y, z - hollow + 0.005 * math.sin(3 * a + r * 20)))
        rings.append(ring)
    loft(grain, rings, lambda i, j: rings[i][j % 12][:2], cap_end=True)
    _kit.paint(grain, _kit.linear("#cdb98a"))
    scoop = _kit.new_bmesh()
    tube(scoop, [Vector(p) for p in [(0.05, -0.031, 0.251), (0.086, -0.025, 0.322),
                                     (0.146, -0.015, 0.391), (0.157, -0.013, 0.402)]],
         [0.035, 0.013, 0.018, 0.014], 7, cap_end=True)
    _kit.paint(scoop, _kit.mul(_kit.HARDWOOD, 0.75))
    parts = [body, patch(body), _kit.Part(_kit.to_object(grain, "grain"), _kit.cloth(_kit.CLOTH_GRAIN)),
             _kit.Part(_kit.to_object(scoop, "scoop", smooth=45), _kit.timber())]
    shadow = sack_shadow([(0, 0.18, 0), (0.115, 0.19, 0), (0.28, 0.18, 0.012), (0.336, 0.06, 0.012)])
    return _kit.Model("sack-grain", SIZE, 420, parts, shadow, 0.11)
