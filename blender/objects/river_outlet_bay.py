"""One segmental arch of the park outfall. Game +Z faces the river."""
from math import sqrt

from mathutils import Vector

from . import _kit
from ._back_road_gate import IRON, RUST, panel, rod, stud
from ._crates import board, face
from ._hall import part

SIZE = (9.2, 2.7, 4.0)
END, TOP, LIP = SIZE[0] / 2, SIZE[1], SIZE[2] / 2
NOSE = LIP - 0.003  # Leave room for the moss.
WALL = NOSE - 0.04
DARK = WALL - 1.5
SPAN = 3.6  # Half the clear opening.
SPRING, CROWN = 1.6, 2.45
RISE = CROWN - SPRING
RADIUS = (SPAN ** 2 + RISE ** 2) / (2 * RISE)
SCREEN = WALL - 0.25
BED = TOP - 0.30

STONE = _kit.linear("#a49e90")
SAND = _kit.linear("#b8ac99")
MORTAR = _kit.linear("#716e65")
CAP = _kit.linear("#b8b1a0")
MOSS = _kit.linear("#788367")
WEED = _kit.linear("#454e48")
VOID = _kit.linear("#191c20")


def height(x):
    return CROWN - RADIUS + sqrt(RADIUS ** 2 - x ** 2)


def return_face(bm, a, b, front, back, color, normal):
    points = [(x, -d, h) for (x, h), d in ((a, front), (b, front), (b, back), (a, back))]
    return face(bm, points, [(x + h, -y) for x, y, h in points], color, Vector(normal))


def reveal(bm, a, b, color, normal):
    # Leave some warm stone in front of the screen. Behind it the reflected
    # light from the water dies away to the same tone as the blind end.
    return_face(bm, a, b, WALL, SCREEN, color, normal)
    f = return_face(bm, a, b, SCREEN, DARK, color, normal)
    _, tint = _kit.layers(bm)
    for loop in f.loops:
        if -loop.vert.co.y < SCREEN - 0.01:
            loop[tint] = (*VOID, 1)


def piers(stone):
    for side in (-1, 1):
        x, end = side * SPAN, side * END
        for bottom, top, tone in ((0, 1.17, WEED), (1.17, 1.25, _kit.linear("#323b37")),
                                  (1.25, 1.29, _kit.linear("#747569")), (1.29, 1.58, STONE),
                                  (1.58, SPRING, MORTAR)):
            panel(stone, [(x, bottom), (end, bottom), (end, top), (x, top)], WALL, tone)
            reveal(stone, (x, bottom), (x, top), tone, (-side, 0, 0))
        # Running bond. The upper course continues across the bay boundary.
        corner = side * (SPAN + 0.36 * SPAN / RADIUS)
        shoulder = SPRING + 0.36 * (SPRING - CROWN + RADIUS) / RADIUS
        panel(stone, [(x, SPRING), (end, SPRING), (end, shoulder), (corner, shoulder)],
              WALL, _kit.mul(SAND, 0.82))
        panel(stone, [(corner, shoulder), (end, shoulder), (end, shoulder + 0.018),
                      (corner, shoulder + 0.018)], WALL, MORTAR)
        panel(stone, [(corner, shoulder + 0.018), (end, shoulder + 0.018),
                      (end, BED), (corner, BED)], WALL, STONE)
        for a, b, lo, hi in ((3.89, 3.91, 1.29, 1.58), (4.59, 4.6, SPRING, shoulder),
                              (4.14, 4.16, shoulder + 0.018, BED)):
            panel(stone, [(side * a, lo), (side * b, lo), (side * b, hi), (side * a, hi)],
                  WALL + 0.002, MORTAR)
        fringe = [(3.6, 1.245), (3.6, 1.33), (3.71, 1.297), (3.83, 1.31), (3.88, 1.27), (4.1, 1.245)]
        panel(stone, [(side * u, h) for u, h in fringe], WALL + 0.003, WEED)


def arch(stone, shadow):
    # Trim the coping bed over the crown to leave room for a full keystone.
    xs = [-3.6, -3.16, -2.74, -2.32, -1.91, -1.5, -1.08, -0.66, -0.23, 0]
    xs += [-x for x in reversed(xs[:-1])]
    inner = [(x, height(x)) for x in xs]
    outer = [(x * (1 + 0.36 / RADIUS), min(2.59, h + 0.36 * (h - CROWN + RADIUS) / RADIUS))
             for x, h in inner]
    path = [(-END, BED)] + [(x, max(BED, h)) for x, h in outer] + [(END, BED)]
    tones = (0.86, 1.01, 0.92, 1.08, 0.88, 1, 0.93, 0.87, 1.22,
             1.22, 0.95, 1.07, 0.90, 0.96, 0.87, 1.02, 0.94, 0.86)
    for i, tone in enumerate(tones):
        p, q = inner[i:i + 2]
        u, v = outer[i:i + 2]
        a, b = path[i + 1:i + 3]
        # The radial joints stop at the intrados. Both central facets
        # belong to a single projecting stone.
        key = i in (8, 9)
        depth = WALL + 0.024 if key else WALL
        color = _kit.mul(SAND, tone)
        panel(stone, [p, q, v, u], depth, color)
        if i not in (0, 9):
            panel(stone, [p, _kit.mix(p, q, 0.044), _kit.mix(u, v, 0.044), u],
                  depth + 0.002, MORTAR)
        if i in (0, 17):
            c, d = (p, u) if i == 0 else (q, v)
            step = 0.019 if i == 0 else -0.019
            panel(stone, [c, d, (d[0] + step, d[1]), (c[0] + step, c[1])],
                  WALL + 0.003, MORTAR)
        if key:
            return_face(stone, p, q, depth, WALL, color, (0, 0, -1))
            c, d, sign = (p, u, -1) if i == 8 else (q, v, 1)
            return_face(stone, c, d, depth, WALL, color, (sign, 0, 0))
        if u != a or b != v:
            panel(stone, [u, v] + ([b] if v != b else []) + ([a] if u != a else []),
                  WALL, _kit.mul(STONE, 1.0 if i % 2 else 0.91))
        reveal(stone, p, q, _kit.mul(color, 0.57), (0, 0, -1))
        for bm in (stone, shadow):
            panel(bm, [(p[0], 0), (q[0], 0), q, p], DARK, VOID)
        panel(shadow, [p, q, (q[0], TOP), (p[0], TOP)], WALL, STONE)
    for side in (-1, 1):
        x, end = side * SPAN, side * END
        panel(shadow, [(x, 0), (end, 0), (end, TOP), (x, TOP)], WALL, STONE)

    for a, b in zip(path, path[1:]):
        panel(stone, [a, b, (b[0], TOP), (a[0], TOP)], NOSE, CAP)
        rear = WALL + 0.024 if max(abs(a[0]), abs(b[0])) < 0.25 else WALL
        return_face(stone, a, b, NOSE, rear, MORTAR, (0, 0, -1))
    return_face(shadow, (-END, TOP), (END, TOP), NOSE, -LIP, CAP, (0, 0, 1))
    # Carry the joints of the capstones back across their exposed tops.
    start = -END
    for x in (-3.88, -2.78, -0.84, 0.84, 2.78, 3.88):
        bottom = BED if abs(x) > 2 else 2.59
        panel(stone, [(x, bottom), (x + 0.016, bottom), (x + 0.016, TOP), (x, TOP)],
              NOSE + 0.0015, MORTAR)
        return_face(stone, (start, TOP), (x, TOP), NOSE, -LIP, CAP, (0, 0, 1))
        return_face(stone, (x, TOP), (x + 0.016, TOP), NOSE, -LIP, MORTAR, (0, 0, 1))
        start = x + 0.016
    return_face(stone, (start, TOP), (END, TOP), NOSE, -LIP, CAP, (0, 0, 1))


def growth(bm):
    for x, length, drop in ((-4.51, 0.85, 0.12), (-3.34, 0.31, 0.059),
                            (-2.47, 1.34, 0.086), (0.91, 0.56, 0.07), (3.1, 1.37, 0.11)):
        edge = [(0, 0.29), (0.12, 0.45), (0.19, 1), (0.36, 0.42), (0.42, 0.59),
                (0.64, 0.29), (0.75, 0.41), (1, 0)]
        panel(bm, [(x, TOP)] + [(x + u * length, TOP - v * drop) for u, v in edge],
              LIP, MOSS)


def grille(bars, iron):
    for i in range(-7, 8):
        x = i * 0.45
        rod(bars, x, SCREEN, 0, height(x) + 0.016, 0.025, IRON, 6, False)
        stud(iron, x, SPRING, SCREEN + 0.042, 0.016, RUST, 5)
    _, tint = _kit.layers(bars)
    for f in bars.faces:
        for loop in f.loops:
            _, y, h = loop.vert.co
            if h == 0 and y < -SCREEN:
                loop[tint] = (*RUST, 1)
    board(iron, (-SPAN, -SCREEN - 0.04, SPRING - 0.03),
          (SPAN, -SCREEN - 0.018, SPRING + 0.03), 0, _kit.mix(IRON, RUST, 0.28), skip="-x +x")


def build():
    stone, bars, iron, shadow = (_kit.new_bmesh() for _ in range(4))
    piers(stone)
    arch(stone, shadow)
    growth(stone)
    grille(bars, iron)
    parts = [part(stone, "Cut sandstone", _kit.concrete()),
             part(bars, "Grille", _kit.coat(0.23), True),
             part(iron, "Riveted strap", _kit.coat(0.3))]
    # The joints are flush with the blocks. Keep them from blackening
    # their shared corners and shade the recess beneath the coping.
    for piece in parts:
        piece.object.visible_shadow = False
    wall = parts[0].object
    _kit.set_shade(wall, [0.68 if v.co.y > -WALL - 0.001 and v.co.z >= BED - 0.001
                          else 1.0 for v in wall.data.vertices])
    return _kit.Model("river-outlet-bay", SIZE, 700, parts, shadow, 0.07, ground=False)
