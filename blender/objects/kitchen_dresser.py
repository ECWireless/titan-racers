"""Sage dresser with breakfast china, preserves, and a little kitchen garden."""

from math import sin

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import TURN, UP, leaflet, radial, strip
from ._hall import part
from ._kitchen import BRASS, CREAM, OIL, SLATE, cabinet, jar, jug, plates, satin, vessel
from ._kit import linear, mul
from ._shapes import tube

SIZE = (4, 2, 0.68)
SAGE = linear("#99ab94")
TOP = 0.9
SHELVES = (1.35, 1.7)


def base(paint, knobs, wood):
    board(paint, (-2, -0.32, 0), (2, 0.34, 0.101), 0, mul(SAGE, 0.67), skip="+y -z")
    board(paint, (-2, -0.31, 0.101), (2, 0.34, 0.845), 2, SAGE, skip="+y -y +z -z")
    board(paint, (-2, -0.31, 0.101), (2, 0.34, 0.645), 0, mul(SAGE, 0.26), skip="+y -x +x +z -z")
    board(paint, (-2, -0.282, 0.645), (2, 0.34, 0.845), 0, mul(SAGE, 0.23), skip="+y -x +x +z -z")
    board(wood, (-2, -0.34, 0.846), (2, 0.34, TOP), 0, OIL, skip="+y")
    for j in range(6):
        a = j * 2 / 3 - 2
        color = mul(SAGE, 1.11 if j == 4 else 1)
        cabinet(paint, knobs, a, a + 2 / 3, 0.101, 0.645, -0.326, color, (-1) ** j, china=True)
    for j in range(4):
        cabinet(paint, knobs, j - 2, j - 1, 0.645, 0.845, -0.301, SAGE,
                open_by=0.02 if j == 2 else 0, china=True)


def rack(paint, wood):
    # Each cheek sweeps out to support the shelves, narrowing above them.
    profile = [(0.332, TOP + 0.005), (0.153, TOP + 0.005), (0.15, 1.14),
               (0.088, 1.286), (0.088, 1.772), (0.156, 1.818), (0.332, 1.873)]
    for side in (-1, 1):
        x = side * 1.949
        for s in (-1, 1):
            face(paint, [(x + 0.021 * s, y, z) for y, z in profile], [(z, y) for y, z in profile],
                 SAGE, Vector((s, 0, 0)))
        for (y, z), (b, h) in zip(profile, profile[1:]):
            pts = [(x + dx, u, v) for dx, u, v in ((-0.021, y, z), (0.021, y, z),
                                                   (0.021, b, h), (-0.021, b, h))]
            face(paint, pts, [(v, a) for a, u, v in pts], SAGE, Vector((0, z-h, b-y)))
    for h in SHELVES:
        board(paint, (-0.017, 0.098, h + 0.003), (0.017, 0.115, h + 0.044),
              2, SAGE, skip="-z +z")
        board(wood, (-1.925, 0.09, h - 0.04), (1.925, 0.34, h), 0, OIL, skip="-x +x +y")
        board(paint, (-1.925, 0.098, h + 0.045), (1.925, 0.115, h + 0.064), 0, SAGE, skip="-x +x")


def herbs(glaze, leaves):
    for j, x in enumerate((-1.644, -1.26, -0.94)):
        pot = Vector((x, -0.091 + 0.067 * sin(j * 4), TOP))
        color = (linear("#607d90"), CREAM, SLATE)[j]
        vessel(glaze, pot, [(0.073, 0), (0.103, 0.139), (0.108, 0.17)], [color, _kit.mix(color, CREAM, 0.28)], 6)
        root = pot + UP * 0.17
        for i in range((12, 7, 21)[j]):
            out = radial(i * TURN)
            wave = sin(i * 5.4)
            if j == 0:
                # Broad basil leaves droop below a fresh upright crown.
                leaflet(leaves, root, i * TURN, 0.169 - 0.008 * i, 0.027 + 0.015 * i,
                        0.049, mul(linear("#598b38"), 1 + wave * 0.35))
            elif j == 1:
                # Small opposing leaves on sprawling thyme shoots.
                tip = root + out * (0.14 - 0.011 * i) + UP * (0.052 + i * 0.013)
                edge = UP.cross(out) * 0.006
                green = mul(linear("#759657"), 1 + wave * 0.34)
                strip(leaves, [root - edge, root + edge, tip], [green] * 3)
                for sign in (-1, 1):
                    leaflet(leaves, root.lerp(tip, 0.63), i * TURN + sign, 0.057, 0.039, 0.022, green)
            else:
                base = root + out * 0.046
                edge = radial(i * TURN + 1.2) * 0.008
                tip = base + out * (0.064 + wave * 0.041) + UP * (0.256 - 0.005 * i)
                green = linear("#508243")
                strip(leaves, [base - edge, base + edge, tip], [mul(green, 0.52), green, mul(green, 1.52)])


def cup(bm, x):
    vessel(bm, (x, 0.183, 1.138), [(0.043, 0), (0.064, 0.108)], [CREAM], 6, bottom=True)
    path = [Vector((x + dx, 0.183, z)) for dx, z in
            ((0.05, 1.193), (0.103, 1.208), (0.092, 1.264), (0.059, 1.236))]
    _kit.paint(bm, SLATE, tube(bm, path, 0.009, 3, hint=Vector((0, 1, 0))))
    # The hook bends in YZ. A perpendicular hint keeps its rings aligned through the turn.
    hook = [Vector((x + 0.081, y, z)) for y, z in ((0.207, 1.31), (0.19, 1.239), (0.149, 1.26))]
    _kit.paint(bm, BRASS, tube(bm, hook, 0.007, 3, hint=Vector((1, 0, 0))))


def build():
    paint, wood, glaze, leaves, shadow = (_kit.new_bmesh() for _ in range(5))
    base(paint, glaze, wood)
    rack(paint, wood)
    herbs(glaze, leaves)
    for x in (-0.329, -0.041):
        cup(glaze, x)
    for x, h in ((-1.52, 1.35), (1.427, 1.7)):
        jug(glaze, x, 0.227, h, CREAM)
    plates(glaze, [-1.303, -1.021, -0.729, -0.442, -0.158], 0.195, 1.7)
    plates(glaze, [0.964, 1.256, 1.549], 0.187, 1.35)
    for j, x in enumerate((-0.528, -0.338, -0.159)):
        jar(glaze, x, 0.222, 1.35, linear("#752934" if j % 2 else "#888739"), 0.173 + 0.028 * (j % 3))
    vessel(glaze, (1.336, -0.041, TOP), [(0.182, 0), (0.192, 0.226), (0.17, 0.255),
                                       (0.042, 0.292), (0.04, 0.32)], [CREAM, SLATE, CREAM, SLATE], 7)
    board(shadow, (-2, -0.34, 0), (2, 0.34, TOP), 0, SAGE)
    for h in SHELVES:
        board(shadow, (-1.97, 0.09, h - 0.04), (1.97, 0.34, h), 0, OIL)
    parts = [satin(paint, "Sage cupboards and rack"), part(wood, "Oiled top and shelves"),
             part(glaze, "Glazes", _kit.coat(0.59), 50), part(leaves, "Herbs", _kit.coat(0.09))]
    return _kit.Model("kitchen-dresser", SIZE, 1300, parts, shadow, 0.005)
