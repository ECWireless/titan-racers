"""A parked supper cart, packed around with boxes from the market."""

import math
import random

from mathutils import Vector

from . import _crates, _hall, _kit, _play, _shapes

NAME = "handcart"
SIZE = (2.0, 0.9, 1.1)
CAP = 2000
AXLE = 0.25
RADIUS = 0.375
BED = 0.484
LINEN = _kit.linear("#e7dbc0")
ENAMEL = _kit.linear("#ece6d8")
BLUE = _kit.linear("#425a69")


def wheel(wood, iron, side):
    center = Vector((AXLE, side * 0.505, RADIUS))

    def radial(angle):
        return Vector((math.cos(angle), 0, -math.sin(angle)))

    # Two shoulders to the felloe. The dark iron tire laps over its face.
    profile = [(0.32, 0.033), (0.362, 0.033), (RADIUS, 0.033),
               (RADIUS, -0.033), (0.32, -0.033), (0.32, 0.033)]
    count = 16
    rings = [[center + radial(i * math.tau / count) * r + Vector((0, side * y, 0))
              for i in range(count)] for r, y in profile]
    for i in range(len(profile) - 1):
        metal = i in (1, 2)
        bm = iron if metal else wood
        pair = rings[i:i + 2]
        if side > 0:
            pair.reverse()
        faces = _shapes.loft(bm, pair, lambda k, j: (j * 0.134, k * 0.06))
        for j, f in enumerate(faces):
            _kit.paint(bm, _kit.STEEL if metal else _kit.weathered(0.32, 0.98 - 0.13 * (j // 3 % 2)), [f])
    for i in range(10):
        d = radial(i * math.tau / 10 + 0.16)
        _play.beam(wood, center + d * 0.042, center + d * 0.325, 0.029, 0.032,
                   _kit.weathered(0.34, 1.13), caps=False)
    for bm, r, a, b, color in [(wood, 0.066, 0.421, 0.539, _kit.weathered(0.39)),
                                (iron, 0.045, 0.539, 0.55, _kit.STEEL)]:
        path = [Vector((AXLE, side * y, RADIUS)) for y in (a, b)]
        _kit.paint(bm, color, _shapes.tube(bm, path, r, 8, cap_end=True))


def load(cloth, ware):
    def folded(x, y, z, length, width, thickness, color):
        # Folded hems turn back under the pile.
        rings = []
        for dz, extra in [(0, 0), (thickness * 0.65, 0.012), (thickness, -0.003)]:
            a, b = length / 2 + extra, width / 2 + extra
            rings.append([(x + u, y + v, z + dz) for u, v in
                          [(a, b - 0.025), (a - 0.025, b), (-a, b), (-a, -b + 0.024),
                           (-a + 0.02, -b), (a, -b)]])
        _kit.paint(cloth, color, _shapes.loft(cloth, rings, lambda i, j: (j * 0.25, i * 0.034),
                                             cap_end=True))

    for i, color in enumerate([LINEN, BLUE, LINEN, _kit.linear("#a14a3f"), LINEN]):
        folded(0.643 + 0.018 * math.sin(i * 5), 0, BED + i * 0.067,
               0.535, 0.69 - i * 0.012, 0.068, color)
    # Gingham over the top and hanging down the tail. Three yarn colors
    # where the undyed and madder warp and weft cross.
    colors = [LINEN, _kit.linear("#d58c7c"), _kit.linear("#94352e")]
    path = [(0.404 + i * 0.077, 0.826 + 0.003 * math.sin(i * 1.6)) for i in range(7)]
    path += [(0.946, 0.812), (0.978, 0.735), (0.978, 0.661)]
    path.insert(0, (0.393, 0.818))
    for i, ((x, z), (u, h)) in enumerate(zip(path, path[1:])):
        for j in range(9):
            points = []
            for a, b, k in [(x, z, j), (u, h, j), (u, h, j + 1), (x, z, j + 1)]:
                wave = (0.009 if a > 0.92 else 0.002) * math.sin(k * 2.3 + a * 3)
                points.append((a + (wave if a > 0.92 else 0), k * 0.069 - 0.298, b + wave))
            _crates.face(cloth, points, [(p[0] - p[2], p[1]) for p in points],
                         colors[i % 2 + j % 2], Vector((1, 0, 1)))

    def thrown(x, y, sections, tones, sides):
        rings = [[(x + r * math.cos(j * math.tau / sides), y + r * math.sin(j * math.tau / sides), h)
                  for j in range(sides)] for r, h in sections]
        faces = _shapes.loft(ware, rings, lambda i, j: (0, 0), cap_end=True)
        for i, f in enumerate(faces):
            _kit.paint(ware, tones[min(i // sides, len(tones) - 1)], [f])

    # The deep enamel basin sits on a folded tea towel, beside three plates.
    folded(-0.004, 0.157, BED, 0.529, 0.375, 0.093, LINEN)
    thrown(-0.04, 0.151, [(0.12, 0.577), (0.196, 0.76), (0.207, 0.765), (0.206, 0.782),
                          (0.192, 0.782), (0.114, 0.596)], [ENAMEL, BLUE, BLUE, BLUE, ENAMEL], 12)
    folded(0.045, -0.208, BED, 0.425, 0.287, 0.104, BLUE)
    sections, tones = [], []
    for i in range(3):
        z = 0.588 + i * 0.034
        sections.extend([(0.105, z), (0.144, z + 0.027), (0.144, z + 0.034)])
        tones.extend([ENAMEL, LINEN, _kit.mul(ENAMEL, 0.58)])
    sections.extend([(0.134, 0.69), (0.093, 0.674)])
    tones.extend([ENAMEL, ENAMEL])
    thrown(0.059, -0.214, sections, tones, 10)


def build():
    wood, iron, cloth, ware, fruit = (_kit.new_bmesh() for _ in range(5))
    rng = random.Random(218)
    # The wheels sit outside the side rails. Two shafts pass under the
    # bed, their ends kicked up so the handle clears the boxes.
    for side in (-1, 1):
        wheel(wood, iron, side)
        y = 0.346 * side
        _play.beam(wood, (-0.968, y, 0.687), (-0.349, y, 0.416), 0.058, 0.067, _play.OLD)
        _play.beam(wood, (-0.37, y, 0.416), (0.989, y, 0.416), 0.058, 0.067, _play.OLD)
        _play.beam(wood, (-0.521, y, 0), (-0.46, y, 0.462), 0.055, 0.062, _play.OLD, level=True)
        for i in (0, 1):
            y0, y1 = sorted((side * 0.396, side * 0.424))
            z = BED + 0.079 * i
            _crates.board(wood, (-0.355, y0, z), (1, y1, z + 0.074), 0, _kit.weathered(0.53 - 0.19 * i))
        for x in (-0.316, 0.93):
            y0, y1 = sorted((side * 0.424, side * 0.449))
            _crates.board(iron, (x - 0.021, y0, 0.45), (x + 0.021, y1, 0.63), 2, _kit.STEEL)
        for a, b in [(-1, -0.56), (-0.44, -0.13), (0.63, 1)]:
            _hall.cases(wood, fruit, rng, side, 0.55, a, b, 1, 0, 0.35)
        # Plainer boards across the crate lids, under the axle and at
        # the ends. The handle-end crate is covered so the linen stays clean.
        for a, b, reach, end in [(-0.13, 0.63, 0.41, False), (-0.55, 0.55, 1, True)]:
            for i in range(3):
                z = i * 0.117
                _hall.elevation(wood, side, reach, [(a, z, 0.008), (b, z, 0.008),
                                (b, z + 0.115, 0.008), (a, z + 0.115, 0.008)],
                                _kit.weathered(0.51, 0.79 + i * 0.115), end=end)
            if end:
                for y in [-0.523, -0.009, 0.523]:
                    _hall.elevation(wood, side, reach, [(y - 0.026, 0, 0), (y + 0.026, 0, 0),
                                    (y + 0.026, 0.35, 0), (y - 0.026, 0.35, 0)], _play.OLD, True, True)
        # A chock on each side of the tire keeps the loaded cart parked.
        y0, y1 = sorted((side * 0.45, side * 0.539))
        for direction in (-1, 1):
            x0, x1 = sorted((AXLE + direction * 0.206, AXLE + direction * 0.375))
            _crates.board(wood, (x0, y0, 0), (x1, y1, 0.075), 0, _play.OLD, skip="-z")
        # A batten nailed along both chocks keeps the pair together, so
        # even a low kart meets timber between the crates.
        y0, y1 = sorted((side * 0.539, side * 0.549))
        _crates.board(wood, (-0.127, y0, 0), (0.627, y1, 0.075), 0,
                      _kit.weathered(0.61, 0.81), skip="-z")
        for x in (-0.067, 0.567):
            _hall.elevation(iron, side, 0.55, [(x + u, 0.048 + v, 0) for u, v in
                            [(-0.008, 0), (0, -0.008), (0.008, 0), (0, 0.008)]], _kit.STEEL)
        y = side * 0.507
        _play.beam(wood, (-0.505, y, 0), (-0.495, y, 0.35), 0.08, 0.103,
                   _kit.weathered(0.6, 0.83), level=True)
        _play.beam(wood, (-0.477, y, 0.306), (-0.477, 0.346 * side, 0.306),
                   0.08, 0.052, _play.OLD, caps=False)
    _crates.board(wood, (-1, -0.426, 0.669), (-0.945, 0.426, 0.724), 1, _play.NEW)
    _crates.board(iron, (0.221, -0.425, 0.34), (0.279, 0.425, 0.41), 1, _kit.STEEL)
    for x in [-0.355, 0.966]:
        _crates.board(wood, (x, -0.396, BED), (x + 0.034, 0.396, 0.633), 1, _play.OLD)
    for i in range(5):
        y = -0.423 + i * 0.169
        _crates.board(wood, (-0.355, y, 0.447), (1, y + 0.166, BED), 0,
                      _kit.weathered(0.24 + 0.12 * i))
    for a, b, width in [(-0.981, -0.56, 0.531), (-0.44, -0.13, 0.531), (-0.13, 0.63, 0.378), (0.63, 0.981, 0.531)]:
        _crates.board(wood, (a, -width, 0.01), (b, width, 0.35), 1, _play.OLD, skip="-z")
    for y in (-0.272, 0, 0.272):
        _crates.board(wood, (-0.98, y - 0.008, 0.35), (-0.56, y + 0.008, 0.358),
                      0, _play.OLD, skip="-z -x +x")
    load(cloth, ware)
    parts = [_hall.part(wood, "Cart and packing"), _hall.part(iron, "Tires", _kit.coat(0.32)),
             _hall.part(cloth, "Table linen", _kit.cloth()), _hall.part(ware, "Enamel", _kit.coat(0.53), 46),
             _hall.part(fruit, "Apples", _kit.cloth(_kit.CLOTH_APPLES + 83))]
    shadow = _kit.new_bmesh()
    for lo, hi in [((-1, -0.55, 0), (1, 0.55, 0.35)), ((-0.355, -0.424, 0.35), (1, 0.424, 0.81)),
                   ((-0.965, -0.373, 0.412), (-0.355, 0.373, 0.68))]:
        _crates.board(shadow, lo, hi, 0, _play.OLD)
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.087)
