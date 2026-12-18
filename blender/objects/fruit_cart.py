"""The orchard handcart with two extra lugs centered over the axle."""

import math
from random import Random

from mathutils import Matrix, Vector

from . import _kit, _lugs, _play, _shapes, handcart
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._orchard import IRON, PINE

SIZE = (2.9, 1.2, 1.2)
AXLE, RADIUS = -0.7, 0.45
BED = 0.505
RED, GREEN, RUSSET = (_kit.linear(c) for c in ("#a63336", "#749942", "#977342"))


def wheel(wood, iron, shadow, side):
    # Same wheelwright as the hall cart. Fit a larger tire and pull the
    # inner end of the hub back against the outside of the sideboard.
    starts = [len(bm.verts) for bm in (wood, iron)]
    handcart.wheel(wood, iron, side)
    for bm, start in zip((wood, iron), starts):
        for v in list(bm.verts)[start:]:
            p = v.co
            p.x = AXLE + (p.x - handcart.AXLE) * 1.2
            p.z *= 1.2
            p.y = side * max(0.495, 0.54 + 1.2 * (abs(p.y) - 0.505))
    _shapes.tube(shadow, [Vector((AXLE, side * y, RADIUS)) for y in (0.5, 0.58)],
                 RADIUS, 10, True, True)


def cargo(wood, load, rng):
    parts = []
    for i, color in enumerate([GREEN, RED, GREEN, RUSSET, RED, GREEN]):
        x = -1.205 + (i if i < 4 else i - 3) * 0.37
        base = BED + (0.3 if i >= 4 else 0)
        covered = i in (1, 2)
        # Close-packed boxes crosswise. Only their short ends and the
        # two exposed long sides in each direction need slats.
        for side in (-1, 1):
            for end in (True, False):
                if not end and i != ((0 if side < 0 else 3) if i < 4 else (4 if side < 0 else 5)):
                    continue
                width, reach = (0.178, 0.4) if end else (0.4, 0.178)
                out = Vector((0, side, 0) if end else (side, 0, 0))
                along = Vector((1, 0, 0) if end else (0, 1, 0))

                def panel(a, b, low, high, tint, inset=0):
                    uv = [(a, low), (b, low), (b, high), (a, high)]
                    face(wood, [Vector((x, 0, base + h)) + along * u + out * (reach - inset)
                                for u, h in uv], uv, tint, out)

                panel(-width, width, 0, 0.297, _kit.mul(color, 0.31), 0.005)
                w = width - 0.038
                for u in (-width, w):
                    panel(u, u + 0.038, 0, 0.3, _kit.weathered(0.71, 0.76))
                rows = [(0, 0.199), (0.23, 0.3)] if end else [(0, 0.09), (0.105, 0.191), (0.213, 0.3)]
                for low, high in rows:
                    panel(-w, w, low, high, PINE if i == 4 and low == 0 else
                          _kit.weathered(rng.uniform(0.28, 0.82), rng.uniform(0.74, 1.17)))
        if covered:
            continue
        uv = [(u, v) for u, v in [(-0.178, -0.4), (0.178, -0.4), (0.178, 0.4), (-0.178, 0.4)]]
        face(load, [(x + u, v, base + 0.298) for u, v in uv], uv, _kit.mul(color, 0.53), UP)
        if i >= 4:
            crest = [rng.uniform(0.061, 0.079) for _ in range(10)]
            crowns = _lugs.harvest(rng, color, _kit.linear("#dac780"), crest, False)
            for p in crowns:
                p.object.data.transform(Matrix.Translation((x, 0, base + 0.009)) @
                                        Matrix.Rotation(math.pi / 2, 4, "Z"))
            parts.extend(crowns)
        else:
            # Just above the gunwales, the lower fruit is nearly level.
            for j in range(10):
                center = Vector((x + (-1 if j % 2 else 1) * 0.078, (j // 2 - 2) * 0.148, base + 0.297))
                angle = rng.random() * math.tau
                ring = [(center.x + 0.076 * math.cos(a + angle), center.y + 0.076 * math.sin(a + angle),
                         center.z) for a in [k * math.tau / 6 for k in range(6)]]
                peak = rng.uniform(0.046, 0.063)
                shoulder = [center.lerp(Vector(p), 0.66) + UP * peak for p in ring]
                faces = _shapes.loft(load, [ring, shoulder], lambda i, k: (0, 0), cap_end=True)
                _kit.paint(load, _kit.mul(color, rng.uniform(0.89, 1.3)), faces)
    return parts


def sack(cloth):
    # A flattened sack slipped over the rail ahead of the wheel.
    path = [(-0.37, 0.792), (-0.45, 0.822), (-0.494, 0.784),
            (-0.508, 0.63), (-0.525, 0.493), (-0.53, 0.47)]
    for i, ((y, z), (b, h)) in enumerate(zip(path, path[1:])):
        for j in range(7):
            points = []
            for k, v, a in [(j, y, z), (j + 1, y, z), (j + 1, b, h), (j, b, h)]:
                fold = math.sin(k * 2.44 + a) * (0.822 - a)
                points.append((-0.214 + k * 0.042 + (0.822 - a) * 0.09,
                               v + fold * 0.064, a + fold * 0.051 - 0.007 * k / 7))
            face(cloth, points, [(p[0], p[1] + p[2]) for p in points],
                 _kit.linear("#697c78" if i == 4 or j == 1 else "#c8b796"), Vector((0, -1, 1)))


def build():
    wood, iron, cloth, load, shadow = (_kit.new_bmesh() for _ in range(5))
    for side in (-1, 1):
        wheel(wood, iron, shadow, side)
        y = side * 0.36
        for bm in (wood, shadow):
            board(bm, (0.02, y - 0.03, 0), (0.08, y + 0.03, 0.45), 2, _play.OLD, skip="-z +z")
        board(iron, (0.011, y - 0.039, 0.402), (0.089, y + 0.039, 0.466), 2, IRON)
        y = side * 0.42
        _play.beam(wood, (0.084, y, 0.548), (1.424, y, 0.67), 0.057, 0.064, _kit.weathered(0.34))
        _play.beam(iron, (1.347, y, 0.663), (1.384, y, 0.667), 0.064, 0.071, IRON)
        _play.beam(shadow, (0.084, y, 0.548), (1.424, y, 0.67), 0.057, 0.064, PINE)
        a, b = sorted((side * 0.445, side * 0.475))
        for z in (BED, 0.661):
            board(wood, (-1.45, a, z), (0.15, b, z + 0.139), 0, _kit.weathered(0.41 if z == BED else 0.69))
        for x in (-1.414, 0.11):
            a, b = sorted((side * 0.475, side * 0.487))
            board(iron, (x - 0.023, a, 0.451), (x + 0.023, b, 0.8), 2, IRON)
    board(iron, (AXLE - 0.044, -0.5, 0.4), (AXLE + 0.044, 0.5, 0.469), 1, IRON)
    for x in (-1.45, 0.12):
        board(wood, (x, -0.445, BED), (x + 0.03, 0.445, 0.8), 1, _play.OLD)
    for i in range(5):
        a = -0.476 + i * 0.19
        board(wood, (-1.45, a, 0.45), (0.15, a + 0.188, BED), 0, _kit.weathered(0.34 + i * 0.12))
    handle = [Vector((1.414, y, 0.67)) for y in (-0.47, 0.47)]
    _kit.paint(wood, PINE, _shapes.tube(wood, handle, 0.035, 8, True, True))
    board(shadow, (-1.45, -0.48, 0.45), (0.15, 0.48, 0.8), 0, PINE)
    board(shadow, (-1.02, -0.4, 0.8), (-0.287, 0.4, 1.14), 0, PINE)
    sack(cloth)
    apples = cargo(wood, load, Random(151))
    parts = [part(wood, "Ash and pine"), part(iron, "Running gear", _kit.coat(0.39)),
             part(cloth, "Empty sack", _kit.cloth(_kit.CLOTH_BURLAP)),
             part(load, "Lower apples", _kit.coat(0.09), True)]
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("fruit-cart", SIZE, 2000, parts + apples, shadow, 0.045, cull=False)
