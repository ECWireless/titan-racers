"""A kept-up blue tool shed. The long wall with the door faces west (-X)."""

from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP, strip
from ._hall import part
from ._kit import linear, mul
from ._play import beam
from ._plot import ASH, EDGE, IRON, handle
from ._shapes import loft, tube
from ._square import turned

SIZE = (2.4, 2.5, 2.5)
WALL, END = 1.05, 1.10
BLUE = linear("#849da8")
TRIM = linear("#637f90")
CREAM = linear("#e9dfc8")
BARE = linear("#c6b29d")
FELT = linear("#515862")
BLACK = linear("#323b43")
WEST = Vector((-1, 0, 0))


def front(bm, x, points, color):
    return face(bm, [(x, y, h) for y, h in points], points, color, WEST)


def shell(wood, rng):
    # Deep joints show a narrow line of the underlying dark sheathing.
    board(wood, (-WALL, -END, 0), (WALL, END, 0.121), 1, mul(BARE, 0.68), skip="+z -z")
    board(wood, (-1.033, -1.091, 0.119), (WALL, 1.091, 1.925), 2, BLACK, skip="+z -z +x")
    for side in (-1, 1):
        end = Vector((0, side, 0))
        triangle = [(-WALL, 1.92), (WALL, 1.92), (0, 2.411)]
        face(wood, [(x, side * 1.091, h) for x, h in triangle], triangle, BLACK, end)
        for j in range(14):
            a = -WALL + j * 0.15
            b = a + 0.145
            shape = [(a, 0.12), (b, 0.12), (b, 2.407 - abs(b) * 0.46),
                     (a, 2.407 - abs(a) * 0.46)]
            face(wood, [(x, side * END, h) for x, h in shape], [(h, x) for x, h in shape],
                 mul(BLUE, rng.uniform(0.8, 1.12)), end)
        for x in (-1.059, 0.968):
            y = side * 1.062
            board(wood, (x, y - 0.047, 0.108), (x + 0.091, y + 0.047, 1.926), 2,
                  TRIM, skip="+z " + ("-x" if x > 0 else "+x"))
    board(wood, (1.01, -END, 0.12), (WALL, END, 1.928), 2, BLUE, skip='-x -y +y -z +z')
    for j in (*range(7), 13):
        a = -1.016 + j * 0.145
        b = a + 0.14
        pts = [(a, 0.12), (b, 0.12), (b, 1.929), (a, 1.929)]
        face(wood, [(-1.04, y, h) for y, h in pts], [(h, y) for y, h in pts],
             mul(BLUE, rng.uniform(0.82, 1.13)), WEST)
    for y in (-1.099, 1.029, -0.005):
        front(wood, -1.061, [(y, 0.13), (y + 0.025, 0.13), (y + 0.009, 0.63)], BARE)


def roof(wood, metal, shadow):
    # A roll of felt over each pitch and a narrow saddle over the joint.
    profile = [(-1.2, 1.845), (-1.2, 1.914), (0, 2.464), (1.2, 1.914),
               (1.2, 1.845), (0, 2.395)]
    for bm in (metal, shadow):
        rings = [[(x, y, z) for x, z in profile] for y in (-1.23, 1.23)]
        # The felt's ends are hollow in outline, and a single capping face over
        # them left the shadow's back gable facing inward: the shadow takes its
        # two gables as faces of their own.
        capped = bm is metal
        _kit.paint(bm, FELT, loft(bm, rings, lambda i, j: (0, 0), capped, capped))
    for y in (-1.23, 1.23):
        gable = [(-1.2, 1.845), (1.2, 1.845), (0, 2.395)]
        face(shadow, [(x, y, z) for x, z in gable], gable, FELT, Vector((0, y, 0)))
    for s in (-1, 1):
        for y in (-1.25, 1.25):
            shape = [(0, 2.477), (s * 1.20, 1.927), (s * 1.20, 1.821), (0, 2.371)]
            face(wood, [(x, y, z) for x, z in shape], shape, CREAM, Vector((0, y, 0)))
            edge = [(0, y), (s * 1.2, y), (s * 1.2, y * 0.98), (0, y * 0.98)]
            face(wood, [(x, v, 2.371 - abs(x) * 0.4583) for x, v in edge], edge, CREAM, -UP)
        shape = [(0, -1.25), (s * 0.133, -1.25), (s * 0.133, 1.25), (0, 1.25)]
        face(metal, [(x, y, 2.476 - abs(x) * 0.46) for x, y in shape], shape, BLACK, UP)
    # Half-round gutter and a short pipe clear of the tools.
    lip = [(-1.199, 1.886), (-1.181, 1.827), (-1.128, 1.816), (-1.093, 1.861)]
    rings = [[(x, y, z) for x, z in reversed(lip)] for y in (-1.192, 1.192)]
    _kit.paint(metal, IRON, loft(metal, rings, lambda i, j: (0, 0), True, True))
    path = [Vector((x, -1.053, z)) for x, z in
            [(-1.151, 1.842), (-1.116, 1.659), (-1.116, 0.586), (-1.165, 0.518)]]
    _kit.paint(metal, IRON, tube(metal, path, 0.033, 4, cap_end=True, hint=Vector((0, 1, 0))))


def door(wood, metal):
    for i in range(6):
        a = 0.145 * i
        board(wood, (-1.05, a, 0.109), (-1.033, a + 0.14, 1.814), 2,
              mul(TRIM, (1, 1.19, 1.02, 0.91, 1.16, 1.07)[i]), skip="+x +z -z +y -y")
    board(wood, (-1.056, -0.042, 1.815), (-1.035, 0.911, 1.885), 1, TRIM, skip="+x")
    for h in (0.289, 1.618):
        board(wood, (-1.065, 0, h - 0.064), (-1.05, 0.865, h + 0.064), 1,
              BLUE, skip="+x")
        front(metal, -1.069, [(0.427, h), (0.476, h - 0.021), (0.881, h - 0.036),
                              (0.881, h + 0.036), (0.476, h + 0.021)], BLACK)
        board(metal, (-1.07, 0.853, h - 0.057), (-1.051, 0.888, h + 0.057), 2, BLACK)
        for y in (0.491, 0.766):
            front(metal, -1.07, [(y - 0.009, h), (y, h - 0.009),
                                 (y + 0.009, h), (y, h + 0.009)], EDGE)
    beam(wood, (-1.058, 0.794, 0.325), (-1.058, 0.07, 1.582), 0.016, 0.106, BLUE, caps=False)
    front(wood, -1.052, [(0, 0.49), (0.026, 0.97), (0, 1.228)], BARE)
    board(metal, (-1.074, -0.073, 0.926), (-1.05, 0.131, 0.978), 1, BLACK, skip="+x")
    beam(wood, (-1.09, -0.074, 0.923), (-1.09, 0.007, 0.987), 0.036, 0.021, ASH)


def window(wood, glass, clay):
    left, mid, right = -0.568, -0.333, -0.098
    front(glass, -1.048, [(left, 1.14), (right, 1.14),
                          (right, 1.69), (left, 1.69)], linear("#324756"))
    for y in (left, mid, right):
        w = 0.013 if y == mid else 0.025
        board(wood, (-1.086, y - w, 1.14), (-1.041, y + w, 1.69), 2, CREAM, skip="+x +z -z")
    for h in (1.166, 1.43, 1.715):
        w = 0.014 if h == 1.43 else 0.026
        board(wood, (-1.087, left - 0.025, h - w), (-1.045, right + 0.025, h + w),
              1, CREAM, skip="+x")
    board(wood, (-1.199, -0.612, 1.108), (-1.04, -0.054, 1.141), 1, BARE, skip="+x")
    board(clay, (-1.185, -0.517, 1.141), (-1.091, -0.096, 1.211), 1,
          linear("#867e75"), top=linear("#554b49"), skip="-z")
    for j in range(4):
        y = -0.46 + 0.093 * j
        for s in (-1, 1):
            front(clay, -1.135, [(y, 1.209), (y + s * 0.015, 1.263),
                                 (y + s * 0.045, 1.247 + 0.014 * (j % 2))], linear("#91b567"))


def tools(wood, metal, clay):
    board(wood, (-1.199, -0.584, 0.864), (-1.04, -0.186, 0.9), 1, BARE, skip="+x")
    for y in (-0.552, -0.215):
        strip(metal, [Vector((x, y, z)) for x, z in
                      [(-1.04, 0.729), (-1.04, 0.864), (-1.178, 0.864)]], [BLACK] * 3)
    # Three nested pots, just the band showing beneath the one above.
    pots = turned(clay, [(0.04, 0), (0.064, 0.068), (0.072, 0.073), (0.072, 0.092),
                  (0.059, 0.095), (0.072, 0.121), (0.059, 0.124), (0.072, 0.151)],
           6, [mul(linear("#cda19d"), k) for k in (1, 0.65, 1.2, 0.32, 1, 0.29, 1.23)],
           Vector((-1.122, -0.361, 0.9)))
    _kit.paint(clay, BLACK, [clay.faces.new([f.verts[3] for f in pots[-6:]])])
    for y, lean, h, spade in [(-0.804, -0.084, 1.024, True), (-0.633, -0.064, 1.45, False)]:
        handle(metal, Vector((-1.047, y, 0.144 if spade else 0.06)),
               Vector((-1.061, y + lean, h)), spade)
    blade = [(-0.91, 0.241), (-0.89, 0.061), (-0.804, 0.238), (-0.804, 0),
             (-0.719, 0.243), (-0.724, 0.066)]
    strip(metal, [Vector((-1.069 if i in (2, 3) else -1.052, y, h))
                  for i, (y, h) in enumerate(blade)], [IRON, EDGE, BLACK, EDGE, IRON, EDGE])
    front(metal, -1.069, [(-0.7, 0), (-0.549, 0), (-0.594, 0.084), (-0.665, 0.084)], IRON)


def build():
    wood, metal, glass, clay, shadow = (_kit.new_bmesh() for _ in range(5))
    shell(wood, Random(892))
    roof(wood, metal, shadow)
    door(wood, metal)
    window(wood, glass, clay)
    tools(wood, metal, clay)
    board(shadow, (-WALL, -END, 0), (WALL, END, 1.93), 2, TRIM)
    parts = [part(wood, "Tongue and groove"), part(metal, "Felt and hardware", _kit.coat(0.24)),
             part(glass, "Glazing", _kit.coat(0.91)), part(clay, "Shelf", _kit.coat(0.12))]
    # As on the potting bench, avoid baking the hidden corners of the
    # overlapping trim into the entire length of a board. Keep ground AO.
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("garden-shed", SIZE, 540, parts, shadow, 0.009)
