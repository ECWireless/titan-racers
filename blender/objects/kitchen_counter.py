"""Fitted cream cupboards, with a washing-up end and a cooking end."""

from math import sin

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import stem
from ._hall import part
from ._kitchen import BRASS, FRONT, IVORY, OIL, SLATE, cabinet, jar, jug, plates, satin, vessel
from ._kit import linear, mul
from ._shapes import loft, tube

SIZE = (6.1, 2.25, 0.8)
TOP = 0.9
GLASS = linear("#283337")
WHITE = linear("#fff9e5")
ENDS = "-x +x +y"


def cupboards(paint, knobs, wood):
    # Recess the toe board 2 cm and leave a fine dark reveal between doors.
    board(paint, (-3.05, -0.38, 0), (3.05, 0.4, 0.096), 0, mul(IVORY, 0.54), skip=ENDS + " -z")
    board(paint, (-3.05, -0.369, 0.096), (3.05, 0.4, 0.839), 0, mul(IVORY, 0.28),
          skip=ENDS + " -z +z")
    for a, b in ((-3.05, -1.87), (-1.19, 0.16), (0.16, 1.18), (2.02, 3.05)):
        m = (a + b) / 2
        for left, right, hand in ((a, m, 1), (m, b, -1)):
            cabinet(paint, knobs, left, right, 0.096, 0.839, -0.385, IVORY, hand)
    for a, b, cuts in ((-1.87, -1.19, (0.096, 0.368, 0.557, 0.696, 0.839)),
                       (1.18, 2.02, (0.096, 0.507, 0.839))):
        for low, high in zip(cuts, cuts[1:]):
            cabinet(paint, knobs, a, b, low, high, -0.385, IVORY)

    board(wood, (-3.05, -0.4, 0.84), (3.05, 0.4, TOP), 0, OIL, skip=ENDS)
    board(paint, (-3.05, 0.388, TOP), (3.05, 0.4, 1.5), 0, IVORY, skip=ENDS + " +z -z")
    board(paint, (-3.05, 0.067, 1.5), (1.01, 0.4, 2.2), 0, mul(IVORY, 0.49), skip="-x +y")
    for j in range(7):
        a = -3.05 + j * 0.58
        cabinet(paint, knobs, a, a + 0.58, 1.5, 2.2, 0.05, IVORY, (-1) ** j)
    board(wood, (1.013, 0.086, 1.539), (3.05, 0.4, 1.58), 0, OIL, skip="+x +y")


def checked_towel(bm):
    colors = (WHITE, linear("#9cabb3"), SLATE)

    def corner(i, j):
        wave = sin(2.9 * i + j * 0.2)
        return (-1.098 + i * 0.057 + j * 0.001, -0.394 - 0.005 * wave,
                0.837 - j * 0.054 + 0.001 * j * wave)

    for i in range(5):
        for j in range(7):
            points = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)]
            face(bm, points, [(x, z) for x, _, z in points], colors[i % 2 + j % 2], FRONT)


def washing_up(glaze, brass):
    rings = [[(a, c, z), (b, c, z), (b, d, z), (a, d, z)] for a, b, c, d, z in (
        (-0.98, -0.067, -0.33, 0.22, TOP), (-0.98, -0.067, -0.33, 0.22, 0.927),
        (-0.923, -0.124, -0.278, 0.165, 0.927), (-0.911, -0.136, -0.266, 0.153, 0.902))]
    faces = loft(glaze, rings, lambda i, j: (0, 0), cap_end=True)
    _kit.paint(glaze, WHITE, faces[:-1])
    _kit.paint(glaze, SLATE, faces[-1:])
    path = [Vector((-0.54, y, z)) for y, z in
            ((0.261, TOP), (0.261, 1.211), (0.208, 1.275), (0.071, 1.275), (0.033, 1.211))]
    _kit.paint(brass, BRASS, tube(brass, path, 0.019, 4, cap_end=True, hint=Vector((1, 0, 0))))
    stem(brass, [Vector((-0.64, 0.261, 1.004)), Vector((-0.44, 0.261, 1.004))], 0.023, BRASS, 4, True)


def cooking(wood, glaze):
    board(glaze, (1.13, -0.323, TOP), (2.077, 0.275, 0.91), 0, GLASS, skip="-z")
    vessel(glaze, (1.47, -0.104, 0.91), [(0.122, 0), (0.151, 0.077), (0.101, 0.201),
                                       (0.073, 0.226)], [SLATE, SLATE, BRASS], 6)
    for coords, radii, color in [
        ([(1.36, 1.075), (1.365, 1.246), (1.553, 1.246), (1.584, 1.073)], 0.016, GLASS),
        ([(1.58, 0.994), (1.658, 1.053), (1.71, 1.138)], [0.058, 0.034, 0.021], SLATE),
    ]:
        path = [Vector((x, -0.104, z)) for x, z in coords]
        _kit.paint(glaze, color, tube(glaze, path, radii, 4, hint=Vector((0, 1, 0))))
    vessel(glaze, (0.84, 0.08, TOP), [(0.084, 0), (0.091, 0.165), (0.092, 0.19)], [WHITE, SLATE])
    for i in (-1, 0, 1):
        stem(wood, [Vector((0.84 + 0.039 * i, 0.08, 1.086)), Vector((0.84 + 0.097 * i, 0.08, 1.222)),
                    Vector((0.84 + 0.109 * i, 0.08, 1.263)), Vector((0.84 + 0.113 * i, 0.08, 1.284))],
             [0.009, 0.01, 0.034, 0.014], OIL, cap=True)
    board(wood, (-1.885, -0.275, TOP), (-1.282, 0.139, 0.928), 0, mul(OIL, 1.47), skip="-z")
    loaf = [Vector((x, -0.085, 1.025)) for x in (-1.819, -1.748, -1.437, -1.361)]
    _kit.paint(glaze, linear("#cfb78b"), tube(glaze, loaf, [0.063, 0.114, 0.119, 0.056], 5, True, True))


def apples(wood, fruit):
    board(wood, (-2.895, -0.211, TOP), (-2.325, 0.168, 1.066), 0, mul(OIL, 0.42), skip="-z")
    for z in (TOP + 0.003, 0.999):
        board(wood, (-2.9, -0.231, z), (-2.32, -0.214, z + 0.086), 0, mul(OIL, 1.3), skip="+y")
    for i in range(4):
        x = -2.812 + 0.134 * (i % 4)
        y = -0.107 + 0.034 * sin(i)
        skin = linear("#af2f31") if i % 3 else _kit.PRODUCE_GREEN
        vessel(fruit, (x, y, 1.051), [(0.067, 0), (0.032, 0.079 + 0.011 * sin(i))], [skin], 4)


def build():
    paint, wood, knobs, glaze, brass, towel, shadow = (_kit.new_bmesh() for _ in range(7))
    cupboards(paint, knobs, wood)
    checked_towel(towel)
    washing_up(glaze, brass)
    cooking(wood, glaze)
    apples(wood, glaze)
    for x in (1.222, 2.679):
        jug(glaze, x, 0.23, 1.58, WHITE)
    plates(glaze, [1.61, 1.934, 2.26], 0.211, 1.58)
    jar(glaze, 2.44, -0.03, TOP, linear("#743435"), 0.211)
    jar(glaze, 2.65, 0.043, TOP, linear("#808547"), 0.17)
    board(shadow, (-3.05, -0.4, 0), (3.05, 0.4, TOP), 0, OIL)
    board(shadow, (-3.05, 0.05, 1.5), (1.01, 0.4, 2.2), 0, IVORY)
    board(shadow, (1.01, 0.086, 1.54), (3.05, 0.4, 1.58), 0, OIL)
    parts = [satin(paint, "Ivory cupboards and splashback"), part(wood, "Oiled wood"),
             part(knobs, "Varnished knobs", _kit.coat(0.27), True),
             part(glaze, "Kitchenware", _kit.coat(0.53), 52), part(brass, "Tap", _kit.coat(0.85), True),
             part(towel, "Checks", _kit.cloth())]
    return _kit.Model("kitchen-counter", SIZE, 1400, parts, shadow, 0.005)
