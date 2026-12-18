"""The scaffold run to the workshop roof. Blender +Y is the open side."""

import math
import random

from mathutils import Vector

from . import _crates, _kit, _shapes
from ._hall import part
from ._scaffold import section, strip, surface

SIZE = (23.1, 3.8, 2.5)
RUN, RISE, BAY = 23, 2.6, 2.3
END = RUN / 2
SLOPE = RISE / RUN
SCALE = math.hypot(1, SLOPE)
WALL, EDGE = -1.25, 1.15
TUBE = 0.024
ZINC = _kit.linear("#9babb4")
CLAMP = _kit.linear("#65747c")
BAND = _kit.linear("#7d8382")
DARK = _kit.linear("#3b3733")


def line(x):
    return (x + END) * SLOPE


def deck(wood, metal, rng):
    # 38 mm running boards on a course of cross planks. Rip the last
    # board to fit by the wall. The butt joints fall half a length apart.
    cuts = [WALL] + [EDGE - 0.225 * i for i in range(10, -1, -1)]
    for i, (left, right) in enumerate(zip(cuts, cuts[1:])):
        if i:
            strip(wood, line, -END, END, left, left + 0.004, DARK)
            left += 0.004
        xs = [-END] + [-END + (j + 0.5 * (i % 2)) * RUN / 6 for j in range(1 - i % 2, 6)] + [END]
        for j, (a, b) in enumerate(zip(xs, xs[1:])):
            tone = _kit.weathered(rng.uniform(0.38, 0.87), rng.uniform(0.8, 1.1))
            if (i, j) in [(3, 1), (7, 4), (9, 0), (1, 5)]:
                tone = _kit.linear("#ccb391")
            strip(wood, line, a if a == -END else a + 0.032, b - 0.032, left, right, tone)
            # The two iron returns stop short of one another at the butt.
            for x, sign in [(a, 1), (b, -1)]:
                if x == -END:
                    continue
                p, q = sorted((x if x == END else x + sign * 0.002, x + sign * 0.032))
                strip(metal, line, p, q, left, right, _kit.mul(BAND, rng.uniform(0.73, 1.09)))
                if i in (4, 5, 6, 9, 10):
                    for y in (left + 0.032, right - 0.032):
                        surface(metal, line, [((p + q) / 2 + u, y + v) for u, v in
                                [(-0.006, 0), (0, -0.006), (0.006, 0), (0, 0.006)]], _kit.STEEL, 0.002)
            if b < END:
                strip(wood, line, b - 0.002, b + 0.002, left, right, DARK)
    depth = 0.038 * SCALE
    section(wood, [(-END, 0), (-END + depth / SLOPE, 0), (END, RISE - depth), (END, RISE)],
            WALL, EDGE, _kit.weathered(0.53), skip=(0, 1, 3))
    backing = _kit.new_bmesh()
    bottom = 0.1 * SCALE
    section(backing, [(-END + depth / SLOPE, 0), (-END + bottom / SLOPE, 0),
                      (END, RISE - bottom), (END, RISE - depth)], WALL, EDGE,
            _kit.weathered(0.68, 0.81), skip=(0, 3))
    # Rotate the grain and the shader's plank seams across the underside.
    uv, _ = _kit.layers(backing)
    for face in backing.faces:
        for loop in face.loops:
            loop[uv].uv = tuple(reversed(loop[uv].uv))
    return part(backing, "Cross planks", _kit.timber(0.195))


def toe(wood, metal, shadow, rng):
    def point(x, height):
        return x - height * SLOPE / SCALE, line(x) + height / SCALE

    for row in range(2):
        low, high = row * 0.151, row * 0.151 + 0.149
        for i in range(6):
            a = -END + i * RUN / 6
            b = a + RUN / 6 - (0.003 if i < 5 else 0)
            section(wood, [point(a, low), point(b, low), point(b, high), point(a, high)],
                    EDGE - 0.1, EDGE, _kit.weathered(rng.uniform(0.29, 0.77), rng.uniform(0.8, 1.08)),
                    skip=(0,) if not row else ())
    for i in range(1, 6):
        x = -END + i * RUN / 6
        for h in (0.075, 0.225):
            a = x - h * SLOPE / SCALE
            _crates.board(metal, (a - 0.032, 1.048, line(x) + h - 0.062),
                          (a + 0.032, 1.05, line(x) + h + 0.062), 2, BAND, skip="+y -z +z -x +x")
    for i in range(11):
        x = -END + i * BAY
        if i in (0, 10):
            x += 0.04 if not i else -0.06
        # Small galvanized straps tying both planks to each standard.
        _crates.board(metal, (x - 0.023, 1.044, line(x) + 0.031),
                      (x + 0.023, 1.05, line(x) + 0.271), 2, BAND, skip="+y")
        for z in (0.067, 0.235):
            points = [(x + u, 1.043, line(x) + z + v) for u, v in
                      [(-0.011, 0), (0, -0.011), (0.011, 0), (0, 0.011)]]
            _crates.face(metal, points, [(0, 0)] * 4, _kit.STEEL, Vector((0, -1, 0)))
    section(shadow, [point(-END, 0), point(END, 0), point(END, 0.3), point(-END, 0.3)],
            1.05, EDGE, DARK)


def packing(wood, shadow):
    start = -END + 0.1 * SCALE / SLOPE
    section(wood, [(start, 0), (-9.2, 0), (-9.2, line(-9.2) - 0.1 * SCALE)],
            EDGE - 0.042, EDGE, _kit.weathered(0.51), skip=(0,))
    for x, rows in [(-9.2, [0.14]), (-6.9, [0.136, 0.27, 0.40])]:
        low = 0
        for i, high in enumerate(rows):
            _crates.board(wood, (x, WALL, low), (x + BAY - 0.002, EDGE, high),
                          0, _kit.weathered(0.65 - 0.14 * i, 0.81 + 0.09 * i), skip="-z")
            low = high + 0.003
        # A thin tapered seat between the level packing and the deck.
        section(wood, [(x, high), (x + 0.21, high), (x + 0.21, line(x + 0.21) - 0.1 * SCALE),
                       (x, line(x) - 0.1 * SCALE)], WALL, EDGE, _kit.weathered(0.31), skip=(0, 2))
        _crates.board(shadow, (x, WALL, 0), (x + BAY, EDGE, rows[-1]), 0, DARK, skip="-z")


def frame(tubes, metal, shadow):
    def pipe(a, b, sides=6, caps=False, color=ZINC):
        faces = _shapes.tube(tubes, [Vector(a), Vector(b)], TUBE, sides, caps, caps)
        _kit.paint(tubes, color, faces)
        if caps:
            _kit.paint(tubes, _kit.STEEL, faces[-2:])

    def collar(x, y, z, detail=False):
        _crates.board(metal, (x - 0.036, y - 0.036, z - 0.033),
                      (x + 0.036, y + 0.036, z + 0.033), 2, CLAMP)
        if detail:
            path = [Vector((x, 1.153, z)) + Vector((d, 0, d * SLOPE)) for d in (-0.044, 0.044)]
            _kit.paint(metal, BAND, _shapes.tube(metal, path, 0.034, 7, True, True))
            bolt = [Vector((x, y0, z)) for y0 in (1.124, 1.107)]
            _kit.paint(metal, _kit.STEEL, _shapes.tube(metal, bolt, 0.016, 6, cap_end=True))

    for height in (0.55, 1.05):
        a, b = (-END - 0.046, 1.153, height - 0.005), (END + 0.046, 1.153, RISE + height + 0.005)
        pipe(a, b, 9, True)
        _shapes.tube(shadow, [Vector(a), Vector(b)], 0.027, 4)
    for i in range(11):
        x, h = -END + i * BAY, 0.26 * i
        for y in (1.20, -1.201):
            outer = y > 0
            if not outer and i < 3:
                continue  # The first two bearers sit on the solid packing.
            top = h + 1.15 if outer else h - 0.102
            _crates.board(metal, (x - 0.049, y - 0.049, 0), (x + 0.049, y + 0.049, 0.014),
                          2, CLAMP, skip="-z")
            pipe((x, y, 0.014), (x, y, top), 8 if outer else 5, outer)
            if outer:
                _shapes.tube(shadow, [Vector((x, y, 0)), Vector((x, y, top))], 0.03, 3)
                for dz in (0.55, 1.05):
                    collar(x, 1.188, h + dz, True)
                _crates.board(metal, (x - 0.031, 1.15, h + 0.18), (x + 0.031, 1.23, h + 0.235),
                              2, CLAMP, skip="-y")
            if i >= 3:
                collar(x, y, h - 0.125)
        if i >= 3:
            pipe((x, -1.232, h - 0.125), (x, 1.239, h - 0.125), 6, True)
    # Sloping ledgers at both ends of the bearers. The zigzag stays
    # start on a lower ledger, clear of every drive-through bay.
    def joint(k, y):
        return (-END + k * BAY, y, 0.26 * k - 0.16 if k % 2 == 0 else 0.464)

    for y in (1.158, -1.158):
        pipe((-4.63, y, 0.605), (11.53, y, 2.432))
        pipe((-4.63, y, 0.464), (11.53, y, 0.464))
        for i in range(3, 11):
            x = -END + i * BAY
            collar(x, math.copysign(1.183, y), 0.464)
            if i < 10:
                pipe(joint(i, y), joint(i + 1, y), color=BAND)


def build():
    wood, tubes, metal, shadow = (_kit.new_bmesh() for _ in range(4))
    rng = random.Random(523)
    backing = deck(wood, metal, rng)
    toe(wood, metal, shadow, rng)
    packing(wood, shadow)
    frame(tubes, metal, shadow)
    section(shadow, [(-END, 0), (-END + 0.1 * SCALE / SLOPE, 0),
                     (END, RISE - 0.1 * SCALE), (END, RISE)], WALL, EDGE, DARK, skip=(0,))
    parts = [backing, part(wood, "Running boards and packing"),
             part(tubes, "Galvanized tube", _kit.coat(0.56), 76),
             part(metal, "End bands and fittings", _kit.coat(0.39))]
    return _kit.Model("scaffold-ramp", SIZE, 4000, parts, shadow, 0.085, ground=True, cull=False)
