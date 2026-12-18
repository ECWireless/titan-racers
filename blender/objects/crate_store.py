"""The crate shop's lean-to. The tar slab and all the framing stay put."""

import math
from random import Random

from mathutils import Vector

from . import _kit, _play, _shapes
from ._crates import board, face
from ._hall import part
from ._orchard import IRON, PINE, cask
from ._scaffold import section
from ._store import crosspiece

SIZE = (6.4, 2.7, 5.0)
WALL, EAVE = -3.2, 3.0
FALL = 1.6 / (EAVE - WALL)
SOFFIT = 0.1 * math.hypot(1, FALL) + 0.003
POST = 0.16
HALF_SPAN = 2.3
STACKS = [(-2.8, 1.5), (-1.3, 1.1), (0.3, 0.9), (1.6, 0.55)]
LINING = _kit.linear("#d0ad7c")
PLATE = _kit.linear("#525a5d")
SHADE = _kit.linear("#493c30")


def roof(x):
    return 1 + (EAVE - x) * FALL


def framing(wood, pads, iron, shadow, rng):
    def stock():
        return _kit.weathered(rng.uniform(0.43, 0.83), rng.uniform(0.74, 1.03))

    # The course supplies the entire tar slab, including its shadow. The
    # ledger sits below the workshop capping and the rafters clear its lip.
    board(wood, (WALL, -2.39, 2.165), (-3.064, 2.39, 2.348), 1, stock(), skip="-x")
    for i in range(9):
        y = (i - 4) * HALF_SPAN / 4
        a, b = -3.16, 2.949
        half = POST / 2 if i in (0, 8) else 0.04
        section(wood, [(a, roof(a) - 0.23), (b, roof(b) - 0.23),
                       (b, roof(b) - SOFFIT), (a, roof(a) - SOFFIT)],
                y - half, y + half, stock(), skip=(2,))
        if i % 2 == 0:
            _play.bolt(iron, -3.064, y, 2.225, 1, 0.016)

    # Pale underside across the grain of the rafters.
    lining = _kit.new_bmesh()
    for i in range(32):
        a = -3.16 + i * 0.191
        b = a + 0.190
        points = [(x, y, roof(x) - SOFFIT) for x, y in
                  [(a, -2.4), (a, 2.4), (b, 2.4), (b, -2.4)]]
        face(lining, points, [(y, x) for x, y, h in points],
             _kit.mul(LINING, rng.uniform(0.89, 1.18)), Vector((0, 0, -1)))

    # The verge is spliced above the middle post. The eaves board leans
    # with the slab's square cut, clear of the borrowed boards at the join.
    for side in (-1, 1):
        lo, hi = sorted((side * 2.401, side * 2.433))
        for a, b in [(-3.16, -0.103), (-0.097, EAVE)]:
            foot = b - 0.037 if b == EAVE else b
            profile = [(a, roof(a) - 0.204), (foot, roof(foot) - 0.204),
                       (b, roof(b) - 0.004), (a, roof(a) - 0.004)]
            section(wood, profile, lo, hi, stock())
            section(shadow, profile, lo, hi, PLATE)
        for x in (-3.09, -1.63, -0.15, -0.05, 1.38, 2.90):
            for depth in (0.048, 0.163):
                points = [(x + u, side * 2.435, roof(x) - depth + v) for u, v in
                          [(-0.013, 0), (0, -0.013), (0.013, 0), (0, 0.013)]]
                face(iron, points, [(0, 0)] * 4, PLATE, Vector((0, side, 0)))
    # Leave the butting faces of the two slopes to the course and ramp.
    # Only the horns of the eave are exposed beyond the running boards.
    for lo, hi in [(-2.4, -2.202), (2.202, 2.4)]:
        crosspiece(wood, [(2.931, 0.833), (2.965, 0.833), (3.004, 0.994), (2.969, 0.994)],
                   lo, hi, stock())
    crosspiece(wood, [(2.941, 0.814), (2.972, 0.814), (2.975, 0.896), (2.953, 0.896)],
               -2.2, 2.2, stock())

    for x in (-0.1, 2.9):
        # The post and the beam together fill the post solid to the roof.
        shoulder = roof(x) - 0.377
        head = roof(x) - 0.185
        color = stock()
        for bm in (wood, shadow):
            board(bm, (x - 0.08, -2.397, shoulder), (x + 0.08, 2.397, head), 1, color)
        for side in (-1, 1):
            y = side * HALF_SPAN
            foot = rng.uniform(0.102, 0.138)
            board(pads, (x - 0.097, y - 0.097, 0), (x + 0.097, y + 0.097, foot),
                  2, _kit.CONCRETE_GREY, skip="-z")
            _play.beam(wood, (x, y, foot), (x, y, shoulder), POST, POST,
                       stock(), bevel=0.007, caps=False)
            board(shadow, (x - 0.08, y - 0.08, 0), (x + 0.08, y + 0.08, shoulder),
                  2, PLATE, skip="-z +z")
            reach = 0.50 if x < 0 else 0.235
            _play.beam(wood, (x, y - side * 0.04, shoulder - reach + 0.04),
                       (x, y - side * (reach + 0.04), shoulder + 0.04), 0.10, 0.093, stock(), caps=False)
            # Knees in the other direction stiffen the tall pair.
            if x < 0:
                for sign in (-1, 1):
                    u = x + sign * 0.47
                    _play.beam(wood, (x + sign * 0.045, y, shoulder - 0.44),
                               (u, y, roof(u) - 0.19), 0.074, 0.089, stock(), caps=False)
            for dx in (-1, 1):
                _play.bolt(iron, x + dx * 0.08, y, shoulder - reach + 0.095, dx, 0.015)
            # A flat fishplate bridges the joint on the outside face.
            front = side * 2.379
            near, far = sorted((front, front + side * 0.011))
            board(iron, (x - 0.038, near, shoulder - 0.106),
                  (x + 0.038, far, shoulder + 0.082), 2, PLATE)
            for h in (shoulder - 0.078, shoulder + 0.055):
                path = [Vector((x, side * v, h)) for v in (2.391, 2.405)]
                _kit.paint(iron, _kit.SILVER, _shapes.tube(iron, path, 0.016, 6, cap_end=True))
    return part(lining, "Roof boarding")


def picking_boxes(wood, rng):
    # Ten tight ranks of standard 80 cm cases between two rack rails.
    # Only the ends, the outside slats and the open top course show.
    for j in range(10):
        y = (j - 4.5) * 0.36
        used = j in (2, 8)

        def stock():
            if used and rng.random() < 0.84:
                return _kit.weathered(0.83, rng.uniform(0.72, 1.04))
            return _kit.mul(PINE, rng.uniform(0.7, 1.14))

        for i in range(5):
            base = i * 0.3
            x = -2.3 + rng.uniform(-0.006, 0.006)
            for side in (-1, 1):
                end = x + 0.4 * side
                out = Vector((side, 0, 0))

                def panel(a, b, lo, hi, inset, tone):
                    uv = [(a, lo), (b, lo), (b, hi), (a, hi)]
                    face(wood, [(end - side * inset, y + u, base + h) for u, h in uv],
                         uv, tone, out)

                # A recessed shadow behind each hand slot.
                panel(-0.179, 0.179, 0, 0.297, 0.011, SHADE)
                panel(-0.176, 0.176, 0.004, 0.19, 0, stock())
                panel(-0.176, 0.176, 0.244, 0.296, 0, stock())
                for a in (-0.176, 0.11):
                    panel(a, a + 0.066, 0.19, 0.244, 0, stock())
            if j in (0, 9):
                sign = -1 if j == 0 else 1
                for lo, hi, inset in [(0, 0.3, 0.014), (0.004, 0.093, 0),
                                      (0.11, 0.19, 0), (0.213, 0.298, 0)]:
                    uv = [(a, b) for a, b in [(-0.4, lo), (0.4, lo), (0.4, hi), (-0.4, hi)]]
                    face(wood, [(x + u, sign * (1.798 - inset), base + h) for u, h in uv],
                         uv, SHADE if inset else stock(), Vector((0, sign, 0)))
                for u in (-0.398, 0.363):
                    uv = [(u, 0.002), (u + 0.035, 0.002), (u + 0.035, 0.298), (u, 0.298)]
                    face(wood, [(x + a, sign * 1.8, base + b) for a, b in uv],
                         uv, _play.NEW, Vector((0, sign, 0)))
            if i == 4:
                # An open mouth, with a shaded floor and the inner returns.
                rings = [[(x + u * a, y + v * b, h) for u, v in
                          [(1, 1), (-1, 1), (-1, -1), (1, -1)]]
                         for a, b, h in [(0.4, 0.18, 1.5), (0.38, 0.16, 1.5), (0.38, 0.16, 1.22)]]
                faces = _shapes.loft(wood, rings, lambda k, t: (t * 0.6, k * 0.2), cap_end=True)
                _kit.paint(wood, PINE, faces[:4])
                _kit.paint(wood, _kit.mul(stock(), 0.54), faces[4:])

    for x in (-2.8, -1.88):
        for y in (-1.8, -0.739, 0.33, 1.731):
            board(wood, (x, y, 0), (x + 0.08, y + 0.069, 1.5), 2, _play.OLD, skip="-z")
        for h in (0, 0.316, 1.24):
            board(wood, (x + 0.004, -1.794, h), (x + 0.077, 1.794, h + 0.103), 1,
                  _kit.weathered(0.6, rng.uniform(0.89, 1.17)), skip="-z" if h == 0 else "")


def cooperage(wood, iron, rng):
    for x in (-1.3, -0.514):
        board(wood, (x, -1.8, 0), (x + 0.214, 1.8, 0.182), 1, _play.OLD, skip="-z")
    for y in (-1.796, 1.726):
        board(wood, (-1.086, y, 0), (-0.514, y + 0.07, 0.182), 0, _play.NEW, skip="-z -x +x")
    for j, age in enumerate([0.21, 0.73, 0.41, 0.07]):
        cask(wood, iron, rng, -0.8, (j - 1.5) * 0.9, 0.182, age, stored=True)
    for y in (-1.8, 1.771):
        for z in (0.225, 0.74):
            board(wood, (-1.244, y, z), (-0.356, y + 0.029, z + 0.082), 0, _play.OLD, skip="-x +x")
    # Side fences through the uprights keep the casks in their bay.
    for x in (-1.3, -0.355):
        for y in (-1.8, -0.492, 0.403, 1.719):
            board(wood, (x, y, 0.182), (x + 0.055, y + 0.081, 0.872), 2, _play.OLD, skip="-z")
        for z in (0.205, 0.758):
            board(wood, (x + 0.003, -1.797, z), (x + 0.05, 1.797, z + 0.084), 1, _play.NEW)


def boards(wood, rng):
    # Dry in small packets of boards. At the cut ends the thicknesses
    # vary a little, with a stick separating every packet from the next.
    for j in range(12):
        low = 0.042 + 0.073 * j
        for y in (-1.744, -0.532, 0.532, 1.744):
            board(wood, (0.307, y - 0.04, low - (0.018 if j else 0.042)),
                  (1.293, y + 0.04, low), 0, _play.OLD, skip="+z -z -y +y" if abs(y) < 1 else "+z -z")
        for k in range(5):
            a, b = 0.3 + k * 0.2, 0.5 + k * 0.2
            skip = ("-x " if k else "") + ("+x" if k < 4 else "")
            if k in (1, 2, 3) and j < 11:
                skip += " +z -z"
            board(wood, (a + 0.002, -rng.uniform(1.782, 1.8), low),
                  (b - 0.002, rng.uniform(1.782, 1.8), low + 0.055), 1,
                  _kit.mul(PINE, rng.uniform(0.63, 1.09)), skip=skip)


def parts_rack(wood, twine, rng):
    # Pairs of 80 cm slat bundles and flat crate ends. Hide the mating
    # faces. On the last course the battens show across the made-up ends.
    for j in range(4):
        a = -1.8 + j * 0.9
        for k in range(2):
            x = 1.6 + k * 0.5
            ends = (j + k) % 3 == 1
            rows = 6 if ends else 4
            step = (0.524 if ends else 0.544) / rows
            for i in range(rows):
                left = x + rng.uniform(0.003, 0.013)
                skip = ("-x " if k else "+x ") + ("-y " if j else "") + ("+y " if j < 3 else "")
                skip += "-z " + ("+z" if i < rows - 1 else "")
                board(wood, (left, a + 0.01, i * step), (x + 0.491, a + 0.891, (i + 1) * step),
                      0 if ends else 1, _kit.mul(PINE, rng.uniform(0.56, 1.12)), skip=skip)
            if not ends and j in (0, 3):
                # The binder passes over the end cuts as well.
                y = -1.795 if j == 0 else 1.796
                for u in (x + 0.085, x + 0.399):
                    uv = [(u, 0), (u + 0.015, 0), (u + 0.015, 0.544), (u, 0.544)]
                    face(twine, [(v, y, h) for v, h in uv], uv, SHADE, Vector((0, y, 0)))
            for y in (a + 0.162, a + 0.686):
                if ends:
                    board(wood, (x + 0.02, y, 0.524), (x + 0.485, y + 0.058, 0.55),
                          0, _play.NEW, skip="-z")
                else:
                    board(twine, (x + 0.001, y, 0), (x + 0.496, y + 0.018, 0.55),
                          0, SHADE, skip="-z -y +y " + ("-x" if k else "+x"))


def hanging(wood, iron, cord):
    # A bow saw hanging by its top rail from two short pegs.
    for x in (-1.452, -0.844):
        _play.beam(wood, (x, -2.339, 1.271), (x, -2.339, 1.622), 0.035, 0.043, _play.NEW)
        _play.beam(iron, (x, -2.337, 1.541), (x, -2.337, roof(x) - 0.21), 0.013, 0.013, IRON, caps=False)
    board(wood, (-1.46, -2.355, 1.438), (-0.838, -2.323, 1.489), 0, _play.OLD)
    board(iron, (-1.46, -2.342, 1.286), (-0.838, -2.336, 1.32), 0, _kit.SILVER, skip="-x +x")
    board(cord, (-1.46, -2.345, 1.594), (-0.84, -2.333, 1.603), 0, PINE)
    # The two samples hang mouth out, held by their top hand slots.
    for x, h in [(-2.709, 2.102), (-2.267, 2.008)]:
        board(iron, (x - 0.015, -2.325, h - 0.073), (x + 0.015, -2.292, roof(x) - 0.21), 2, IRON, skip="+z -z")
        board(iron, (x - 0.015, -2.325, h - 0.075), (x + 0.015, -2.191, h - 0.013), 1, IRON)
        board(wood, (x - 0.18, -2.015, h - 0.8), (x + 0.18, -1.997, h), 2, _play.OLD)
        for u in (x - 0.18, x + 0.16):
            board(wood, (u, -2.297, h - 0.8), (u + 0.02, -2.015, h), 2, PINE, skip="+y")
        for z in (h - 0.8, h - 0.016):
            for y, d in [(-2.297, 0.066), (-2.174, 0.159)]:
                board(wood, (x - 0.16, y, z), (x + 0.16, y + d, z + 0.016), 0, _play.NEW, skip="-x +x")
    for k in range(2):
        path = []
        for i in range(13):
            a = math.tau * i / 12
            path.append(Vector((-0.1 + (0.103 + k * 0.022) * math.sin(a),
                                -2.405 - k * 0.029, 1.146 - (0.216 + 0.017 * k) * (1 - math.cos(a)))))
        _kit.paint(cord, PINE, _shapes.tube(cord, path, 0.016, 3, hint=Vector((0, 1, 0))))
    board(wood, (-0.12, -2.467, 1.085), (-0.08, -2.37, 1.131), 1, _play.NEW, skip="+y")


def build():
    wood, pads, iron, cord, shadow, lugs, casks, planks, bundles = (_kit.new_bmesh() for _ in range(9))
    rng = Random(8846)
    lining = framing(wood, pads, iron, shadow, rng)
    for x, h in STACKS:
        board(shadow, (x, -1.8, 0), (x + 1, 1.8, h), 1, PINE, skip="-z")
    picking_boxes(lugs, rng)
    cooperage(casks, iron, rng)
    boards(planks, rng)
    parts_rack(bundles, cord, rng)
    hanging(wood, iron, cord)
    parts = [part(wood, "Joinery"), part(lugs, "Picking boxes"), part(casks, "Cask rack"),
             part(planks, "Drying boards", _kit.timber(0.0275)),
             part(bundles, "Cut stock", _kit.timber(0.034)),
             part(cord, "Cord", _kit.cloth(), True), lining, part(pads, "Pad stones", _kit.concrete()),
             part(iron, "Fittings", _kit.coat(0.43))]
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("crate-store", SIZE, 4500, parts, shadow, 0.06, cull=False)
