"""Seven turned pegs, two left free. The clothes hang above a kart's eye."""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kitchen import FRONT, OIL, SLATE, field
from ._kit import linear, mul
from ._shapes import loft, tube

SIZE = (2.6, 0.75, 0.2)
PEGS = (-1.059, -0.714, -0.34, 0.106, 0.504, 0.798, 1.093)
LEATHER = linear("#784b32")
STRAW = linear("#d4b777")


def folds(bm, rings, color):
    n = len(rings[0])
    faces = loft(bm, rings, lambda i, j: (j * 0.042, rings[i][j % n][2]), True, True)
    _kit.paint(bm, color, faces)
    _kit.paint(bm, mul(color, 0.28), faces[-2:-1])
    return faces


def coat(bm, x, low, scale, color, lean):
    # Folds radiate from the hanging loop, the back lying against the wall.
    profile = [(-1, 0.024), (-0.86, -0.023), (-0.48, -0.035), (-0.36, -0.011),
               (-0.046, -0.055), (0.046, -0.048), (0.3, -0.019), (0.49, -0.041),
               (0.87, -0.013), (1, 0.024), (0.73, 0.073), (-0.79, 0.071)]
    rings = []
    for width, z, shift, sag in ((0.199, low, lean, 0.027), (0.169, low + 0.188, lean * 0.73, 0.009),
                                 (0.193, 0.548, 0, 0.036), (0.054, 0.67, 0, 0)):
        rings.append([(x + shift + u * width * scale, y * scale + (0.012 if z > 0.6 else 0),
                       z + sag * (0.53 + 0.42 * sin(i * 2.4 + x))) for i, (u, y) in enumerate(profile)])
    faces = folds(bm, rings, color)
    for j in range(3):
        _kit.paint(bm, mul(color, 0.47), [faces[j * 12 + 4]])
    for j in range(4):
        z = low + (0.57 - low) * (0.22 + j * 0.2)
        cx = x + lean * max(0, 1 - (z - low) / (0.55 - low))
        field(bm, [(cx + u, -0.056 * scale, z + v) for u, v in
                   ((-0.009, 0), (0, 0.009), (0.009, 0), (0, -0.009))], OIL)
    for side in (-1, 1):
        sleeve = []
        for u, y, h, r in ((0.138, -0.057, low + 0.067 + 0.018 * side, 0.044),
                           (0.174, -0.046, low + 0.205, 0.051),
                           (0.169, -0.029, 0.521, 0.062), (0.108, -0.014, 0.59, 0.049)):
            sleeve.append([(x + side * u * scale + r * scale * cos(a) + lean * (0.6 - h),
                            y + r * 0.83 * sin(a), h + 0.015 * cos(a + side))
                           for a in (tau * i / 6 for i in range(6))])
        folds(bm, sleeve, mul(color, 1.09 if side > 0 else 0.94))
        field(bm, [(x + side * u * scale, y, z) for u, y, z in
                   ((0.004, -0.065, 0.608), (0.068, -0.072, 0.54),
                    (0.113, -0.059, 0.599), (0.041, -0.039, 0.683))], mul(color, 1.48))


def satchel(bm, x):
    for side in (-1, 1):
        points = [(x + side * u, y, z) for u, y, z in
                  ((0.125, -0.074, 0.376), (0.15, -0.073, 0.37),
                   (0.018, -0.023, 0.696), (0.002, -0.023, 0.69))]
        field(bm, points, LEATHER)
        back = [(u, y + 0.004, z) for u, y, z in points]
        face(bm, back, [(u, z) for u, y, z in back], LEATHER, -FRONT)
    rings = [[(x + u * w, y, z + 0.023 * u) for u, y in
              ((-1, 0), (-0.84, -0.063), (0.84, -0.063), (1, 0), (0.84, 0.07), (-0.84, 0.07))]
             for w, z in ((0.165, 0.202), (0.191, 0.252), (0.169, 0.418))]
    folds(bm, rings, linear("#ad936a"))
    field(bm, [(x + u, -0.071, z + u * 0.14) for u, z in
               ((-0.146, 0.42), (0.146, 0.42), (0.13, 0.324), (0, 0.282), (-0.13, 0.324))], STRAW)
    board(bm, (x - 0.023, -0.083, 0.245), (x + 0.023, -0.072, 0.337), 2, LEATHER, skip="+y")


def hat(bm, x):
    rings = [[(x + r * cos(a), y, 0.544 + r * sin(a)) for a in (i * tau / 11 for i in range(11))]
             for r, y in ((0.194, 0.042), (0.194, 0.027), (0.12, 0.002),
                          (0.116, -0.038), (0.093, -0.094))]
    faces = loft(bm, rings, lambda i, j: (i * 0.05, j * 0.079), True, True)
    _kit.paint(bm, STRAW, faces)
    _kit.paint(bm, SLATE, faces[22:33])


def build():
    wood, cloth, shadow = (_kit.new_bmesh() for _ in range(3))
    for bm in (wood, shadow):
        board(bm, (-1.3, 0.078, 0.62), (1.3, 0.1, 0.72), 0, SLATE, skip="+y")
    for x in PEGS:
        path = [Vector((x, y, h)) for y, h in ((0.078, 0.653), (-0.021, 0.669), (-0.049, 0.681))]
        _kit.paint(wood, OIL, tube(wood, path, [0.019, 0.014, 0.033], 4, cap_end=True))
    for i, low, scale, color, lean in ((0, 0.074, 0.98, "#385646", 0.009),
                                       (2, 0, 1, "#b38a35", -0.023), (3, 0.214, 0.76, "#456584", 0.011)):
        x = PEGS[i]
        coat(cloth, x, low, scale, linear(color), lean)
        board(shadow, (x - scale * 0.18, -0.06, low), (x + scale * 0.18, 0.07, 0.612), 2, SLATE)
    satchel(cloth, PEGS[4])
    hat(cloth, PEGS[6])
    for i in (4, 6):
        x = PEGS[i]
        board(shadow, (x - 0.164, -0.071, 0.206 if i == 4 else 0.37),
              (x + 0.164, 0.064, 0.435 if i == 4 else 0.702), 0, STRAW)
    parts = [part(wood, "Slate rail and pegs"), part(cloth, "Coats, bag and hat", _kit.cloth(), 59)]
    return _kit.Model("coat-rail", SIZE, 900, parts, shadow, 0.0012, ground=False)
