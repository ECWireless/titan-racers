"""The hall flight, paneled stair closet and return balustrade. Rises east (+X).

Blender Y runs from the passage (-0.43) to the party wall (+0.45).
The nine collision boxes end at X = 1.20, below the overhanging last step.
"""

from math import pi
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import UP, part
from ._kitchen import IVORY, FRONT, field, satin
from ._kit import linear, mix, mul
from ._shapes import loft, tube
from ._square import turned

SIZE = (3.04, 3.5, 0.90)
GOING, RISE = 0.30, 0.24
FOOT, BACK, LANDING = -1.50, 1.20, 1.50
CENTER = 0.01
EAST = Vector((1, 0, 0))
OAK = linear("#a39179")
WORN = linear("#cbb99b")
POST = linear("#bcb09e")
POLISHED = linear("#d0c3ac")
# The lamp grazes the passage side. Lift the same ivory used on the risers.
PANEL = mul(IVORY, 1.16)
BRASS = linear("#c4aa7c")
IRON = linear("#34383b")
BLUE = linear("#46627a")
WOOL = linear("#e1d3b8")
BRICK = linear("#b58a89")
SAGE = linear("#95a289")


def rake(x):
    return (x - FOOT) * RISE / GOING


def step(wood, paint, wool, brass, i):
    x = FOOT + GOING * i
    bottom = RISE * i
    top = bottom + RISE if i < 10 else 2.60
    end = x + GOING - 0.005 if i < 10 else 1.52
    oak = mul(OAK, (1, 0.92, 1.09, 0.96)[i % 4])

    # The exposed ends of the boards. The runner takes the place of the
    # hidden middle, falling from the rolled edge to the rod in the angle.
    for a, b in ((-0.33, CENTER - 0.28), (CENTER + 0.28, 0.415)):
        profile = [(x - 0.005, bottom), (x, top - 0.048), (x - 0.005, top - 0.036),
                   (x - 0.014, top - 0.031), (x - 0.018, top - 0.024),
                   (x - 0.020, top - 0.009), (x - 0.009, top), (end, top)]
        tones = [IVORY, mul(IVORY, 0.73), mul(oak, 0.56), oak, oak, WORN, oak]
        for j, (p, q) in enumerate(zip(profile, profile[1:])):
            points = [(u, y, h) for y, (u, h) in ((a, p), (b, p), (b, q), (a, q))]
            f = face(paint if not j else wood, points, [(y, u if j == 6 else h) for u, y, h in points],
                     tones[j], Vector((p[1] - q[1], 0, q[0] - p[0])))
            if j in (4, 6):
                _, tint = _kit.layers(wood)
                for loop in f.loops:
                    u, y, h = loop.vert.co
                    if abs(y - CENTER) < 0.281 and u < x + 0.01:
                        loop[tint] = (*WORN, 1)
        y = b if a < 0 else a
        seam = profile[:6]
        face(wood, [(u, y, h) for u, h in seam], seam, mul(oak, 0.55),
             FRONT if a < 0 else -FRONT)
        if i == 0:
            # End grain visible beyond the post and the wall string.
            lip = [*profile[1:7], (x, top)]
            end_y = a if a < 0 else b
            face(wood, [(u, end_y, h) for u, h in lip], lip, mul(oak, 0.72),
                 FRONT if a < 0 else -FRONT)

    # A narrow sage thread and madder band either side of a slate field.
    # Carry the weave continuously around the fold. Footfall cups the lip.
    stripes = [-0.28, -0.255, -0.24, -0.191, -0.176, 0.176, 0.191, 0.24, 0.255, 0.28]
    colors = [BLUE, WOOL, BRICK, SAGE, BLUE, SAGE, BRICK, WOOL, BLUE]
    fold = [(x - 0.005, bottom), (x - 0.020, top - 0.009), (x - 0.009, top), (end, top)]
    for a, b, color in zip(stripes, stripes[1:], colors):
        for j in range(3):
            path = [(a, fold[j]), (b, fold[j]), (b, fold[j + 1]), (a, fold[j + 1])]
            if a < 0 < b and j:
                path.insert(3 if j == 1 else 1, (0, (x - 0.004, top)))
            f = face(wool, [(u, v + CENTER, h) for v, (u, h) in path],
                     [(u + h, v) for v, (u, h) in path], color, UP - EAST)
            _, tint = _kit.layers(wool)
            for loop in f.loops:
                u, y, h = loop.vert.co
                if u < x and h > top - 0.02:
                    loop[tint] = (*mix(color, WOOL, 0.105 if abs(y - CENTER) < 0.01 else 0.038), 1)

    z = bottom + 0.011
    path = [Vector((x - 0.013, CENTER + side * 0.304, z)) for side in (-1, 1)]
    _kit.paint(brass, BRASS, tube(brass, path, 0.006, 4))
    for p in path:
        foot = Vector((x - 0.009, p.y, bottom))
        _kit.paint(brass, BRASS, tube(brass, [foot, foot + UP * 0.022], [0.013, 0.008], 3,
                                      cap_end=True, phase=pi / 4))


def paneling(paint, skirting):
    """Stiles, splayed panel edges, bottom rail and a thumb-molded skirting."""
    rng = Random(884)

    def ceiling(x):
        return rake(x) + 0.057

    def stile(a, b, color):
        f = field(paint, [(a, -0.43, 0.185), (b, -0.43, 0.185),
                          (b, -0.43, ceiling(b)), (a, -0.43, ceiling(a))], color, True)
        # A lighter pass of the brush along the left edge.
        _, tint = _kit.layers(paint)
        for loop in f.loops:
            if loop.vert.co.x < (a + b) / 2:
                loop[tint] = (*mul(color, 1.06), 1)

    field(paint, [(-1.40, -0.43, 0.10), (BACK, -0.43, 0.10), (BACK, -0.43, 0.185),
                  (-1.34, -0.43, 0.185), (-1.40, -0.43, ceiling(-1.40))], PANEL)
    left = -1.40
    for i, right in enumerate((-1.07, -0.65, -0.23, 0.19, 0.61, 1.03, BACK)):
        a, b = left + 0.039, right - 0.039
        tone = mul(PANEL, rng.uniform(0.98, 1.02))
        if i == 0:
            field(paint, [(-1.34, -0.43, 0.185), (right, -0.43, 0.185),
                          (right, -0.43, ceiling(right))], tone, True)
        elif i == 6:
            stile(left, right, tone)
        else:
            for u, v in ((left, a), (b, right)):
                stile(u, v, tone)

            def rim(d, depth):
                lo, hi = a + d, b - d
                return [(lo, depth, 0.185 + d), (hi, depth, 0.185 + d),
                        (hi, depth, ceiling(hi) - 1.28 * d), (lo, depth, ceiling(lo) - 1.28 * d)]

            last = rim(0, -0.43)
            for d, depth, shades in [(0.009, -0.417, (0.65, 1.08, 0.76, 0.5)),
                                     (0.02, -0.417, (0.68,) * 4),
                                     (0.039, -0.424, (0.92, 0.77, 0.84, 1.05))]:
                inner = rim(d, depth)
                for j, k in enumerate(shades):
                    field(paint, [last[j - 1], last[j], inner[j], inner[j - 1]], mul(tone, k), j % 2 == 0)
                last = inner
            field(paint, last, mul(tone, 0.98), True)
        left = right
    for a, b, k in [((0.44, 0), (0.44, 0.079), 1), ((0.44, 0.079), (0.436, 0.084), 1.45),
                    ((0.436, 0.084), (0.436, 0.097), 0.93), ((0.436, 0.097), (0.43, 0.10), 1.6)]:
        field(skirting, [(x, -d, z) for x, (d, z) in ((-1.40, a), (BACK, a), (BACK, b), (-1.40, b))],
              mul(_kit.STEEL, k))
    for x, normal in [(-1.40, -EAST), (BACK, EAST)]:
        corners = [(x, -y, z) for y, z in [(0.43, 0), (0.44, 0), (0.44, 0.079),
                                          (0.436, 0.084), (0.436, 0.097), (0.43, 0.10)]]
        face(skirting, corners, [(y, z) for _, y, z in corners], _kit.STEEL, normal)
    for i in range(22):
        x = rng.uniform(-1.39, 1.06)
        h = rng.uniform(0.013, 0.071) if i < 8 else rng.uniform(0.107, 0.178)
        y = -0.4408 if i < 8 else -0.4308
        color = mul(_kit.STEEL, 1.66) if i < 8 else mul(PANEL, rng.uniform(0.78, 0.95))
        field(skirting if i < 8 else paint,
              [(x, y, h), (x + rng.uniform(0.018, 0.131), y, h + 0.001),
               (x + 0.011, y, h + rng.uniform(0.0015, 0.004))], color)


def strings(paint, panels):
    # The outer string closes the paneling. Its inner cheek houses the
    # treads, the opposite cheek is scribed to the plaster.
    for y, out, start in [(-0.33, -0.43, -1.40), (0.415, 0.45, FOOT)]:
        cheek, color = (panels, PANEL) if y < 0 else (paint, IVORY)
        a, b = start, 1.425
        for side, normal in [(y, -FRONT if y < 0 else FRONT), (out, FRONT)]:
            if side == 0.45:
                continue
            # Stop the cheeks at the soffit over the alcove.
            low = 0.057 if side == out else -0.046
            edge = [(a, max(0, rake(a) + low)), (BACK, rake(BACK) + low),
                    (BACK, 2.38), (b, 2.38), (b, 2.62), (a, rake(a) + 0.28)]
            points = [(x, side, z) for x, z in edge]
            face(cheek, points, [(x * 1.28, z - rake(x)) for x, _, z in points], color, normal)
        for side in (out, y):
            points = [(x, side, rake(x) + d) for x, d in [(a, 0.25), (b, 0.25), (b, 0.28), (a, 0.28)]]
            offset = 0.004 if side == y and y < 0 else -0.004
            if side == 0.45:
                continue
            lip = [(x, v + offset, z) for x, v, z in points]
            face(cheek, lip, [(x, z) for x, v, z in lip], mul(color, 1.06), FRONT * -offset)
            face(cheek, [points[0], points[1], lip[1], lip[0]], [(0, 0)] * 4, mul(color, 0.58), -UP)
        inside = y + (0.004 if y < 0 else -0.004)
        outside = out if y > 0 else out - 0.004
        points = [(x, v, rake(x) + 0.28) for x, v in
                  [(a, inside), (b, inside), (b, outside), (a, outside)]]
        face(cheek, points, [(x, v) for x, v, z in points], color, UP)
        if y > 0:
            board(paint, (b, inside, 2.38), (LANDING, out, 2.62), 0, IVORY, skip="-x +x +y -z")
            board(paint, (FOOT, y, 0), (FOOT + 0.001, out, 0.28), 2, IVORY, skip="+x -y +y +z -z")
    board(paint, (-1.10, -0.45, 2.38), (LANDING, -0.43, 2.62), 0, IVORY, skip="+x")
    board(paint, (-1.10, -0.43, 2.592), (LANDING, -0.369, 2.62), 0, IVORY, skip="+x -y")
    board(paint, (BACK, -0.43, 2.38), (LANDING, 0.45, 2.40), 1, IVORY, skip="-x +x +y +z")


def railing(paint, wood, level):
    # The flight runs just inside the returning landing rail.
    y = -0.401 if level else -0.343
    a, b = (-1.02 if level else -1.40), 1.40

    def height(x):
        return 3.5 if level else rake(x) + 1.14

    count = 14 if level else 20
    for i in range(count):
        if level:
            x = a + (b - a) * (i + 0.5) / count
        else:
            # Ease the end pairs in to clear the two newels.
            x = FOOT + GOING * (i // 2) + (0.077 if i % 2 == 0 else 0.223)
            if i < 2:
                x += 0.05
            if i >= 18:
                x -= 0.05
        rings = [[(u, v, height(u) - drop) for u, v in
                  [(x - 0.015, y - 0.015), (x + 0.015, y - 0.015),
                   (x + 0.015, y + 0.015), (x - 0.015, y + 0.015)]]
                 for drop in (0.88 if level else 0.86, 0.067)]
        _kit.paint(paint, IVORY, loft(paint, rings, lambda k, j: (k * 0.8, j * 0.03)))
    profile = [(-0.021, -0.067), (0.021, -0.067), (0.029, -0.036), (0.026, -0.014),
               (0.013, 0), (-0.013, 0), (-0.026, -0.014), (-0.029, -0.036)]
    rings = [[(x, y + v, height(x) + d) for v, d in profile] for x in (a, b)]
    faces = loft(wood, rings, lambda i, j: ((a, b)[i], j * 0.026))
    for f, tone in zip(faces, (mul(OAK, 0.69), OAK, OAK, WORN, WORN, WORN, OAK, OAK)):
        _kit.paint(wood, tone, [f])


def newels(wood, post, turning):
    board(post, (-1.50, -0.43, 0), (-1.40, -0.33, 0.48), 2, POST, skip="-z")
    board(post, (-1.50, -0.43, 1.035), (-1.40, -0.33, 1.235), 2, POST)
    center = Vector((-1.45, -0.38, 0))
    turned(turning, [(0.047, 0.48), (0.047, 0.504), (0.031, 0.534), (0.046, 0.62),
                     (0.021, 0.88), (0.041, 0.937), (0.028, 0.996), (0.045, 1.035)],
           6, [POLISHED, POST, POLISHED, POST, POLISHED, POST, POLISHED], center)
    ball = turned(turning, [(0.045, 1.235), (0.024, 1.26), (0.05, 1.299), (0.043, 1.33),
                            (0.017, 1.35)], 8, [POST, POST, POLISHED, POLISHED], center, True)
    _kit.paint(turning, POLISHED, ball[-2:])
    for x, low in ((-1.06, 2.62), (1.45, 2.40)):
        r = 0.04 if x < 0 else 0.05
        board(wood, (x - r, -0.43, low), (x + r, -0.43 + 2 * r, 3.46), 2, OAK, skip="-z +z")
        board(wood, (x - r - 0.005, -0.435, 3.46), (x + r + 0.005, -0.425 + 2 * r, 3.50),
              0, WORN)


def cupboard(paint, iron):
    """The alcove end, with a ledged plank door on forged straps."""
    def plank(bm, x, a, b, low, high, color):
        points = [(x, a, low), (x, b, low), (x, b, high), (x, a, high)]
        face(bm, points, [(z, y) for _, y, z in points], color, EAST)

    plank(paint, BACK, -0.43, 0.45, 0, 2.38, mul(IVORY, 0.32))
    for i in range(8):
        a = -0.43 + i * 0.11
        plank(paint, 1.202, a + 0.002, a + 0.108, 0 if i in (0, 7) else 1.78, 2.38,
              mul(IVORY, 0.91 + 0.025 * (i % 3)))
    for a in (-0.32, 0.32):
        board(paint, (BACK, a, 0), (1.212, a + 0.02, 1.78), 2, IVORY, skip="-x -z +z")
    for i in range(5):
        a = -0.30 + i * 0.124
        plank(paint, 1.205, a + 0.003, a + 0.121, 0.017, 1.763, mul(IVORY, (1, 0.9, 0.96, 1, 0.94)[i]))
    for h in (0.285, 1.495):
        board(paint, (1.205, -0.297, h - 0.055), (1.216, 0.317, h + 0.055), 1, IVORY, skip="-x")
        points = [(1.218, v, h + d) for v, d in [(-0.323, -0.025), (0.014, -0.012),
                  (0.042, -0.025), (0.076, 0), (0.042, 0.025), (0.014, 0.012), (-0.323, 0.025)]]
        face(iron, points, [(0, 0)] * len(points), IRON, EAST)
        pin = [Vector((1.209, -0.304, h + dz)) for dz in (-0.043, 0.043)]
        _kit.paint(iron, IRON, tube(iron, pin, 0.011, 5, True, True))
        for v in (-0.255, -0.114, 0.042):
            plank(iron, 1.219, v - 0.006, v + 0.006, h - 0.006, h + 0.006, mul(IRON, 2.7))
    plank(iron, 1.207, 0.228, 0.273, 0.847, 1.029, IRON)
    path = [Vector((x, 0.25, z)) for x, z in [(1.207, 0.87), (1.252, 0.9),
                                            (1.252, 0.975), (1.207, 0.994)]]
    _kit.paint(iron, IRON, tube(iron, path, 0.012, 5, hint=FRONT))
    board(iron, (1.207, 0.234, 1.003), (1.266, 0.266, 1.014), 0, IRON, skip="-x")


def build():
    wood, paint, turning, wool, brass, iron, shadow = (_kit.new_bmesh() for _ in range(7))
    panels, post = _kit.new_bmesh(), _kit.new_bmesh()
    for i in range(11):
        step(wood, paint, wool, brass, i)
        if i < 9:
            x = FOOT + GOING * i
            board(shadow, (x, -0.43, 0), (x + GOING, 0.45, RISE * (i + 1)), 1, IVORY, skip="-z")
    strings(paint, panels)
    paneling(panels, paint)
    for level in (False, True):
        railing(paint, wood, level)
    newels(wood, post, turning)
    cupboard(paint, iron)
    oak = part(wood, "Oiled oak")
    brushed = part(paint, "Brushed paint", _kit.timber(10))
    ivory = satin(panels, "Painted paneling and outer string")
    oil = _kit.coat(0.38)
    block = _kit.Part(_kit.to_object(post, "Newel blocks", False), oil, shadow_floor=0.7)
    runner = part(wool, "Flatweave", _kit.cloth(_kit.CLOTH_BURLAP))
    parts = [oak, block, part(turning, "Turned newel", oil, 65), ivory, brushed, runner,
             part(brass, "Stair rods", _kit.coat(0.8), True), part(iron, "Ironwork", _kit.coat(0.41))]
    # Mating faces meet at three-way corners. Shadowing from all three
    # would blacken entire boards. Keep the ground and hardware bake.
    for p in (oak, block, ivory, brushed, runner):
        p.object.visible_shadow = False
    # The bottom fold sits in the shadow of the rod across its full width.
    shade = [0.78 if abs(v.co.z - rake(v.co.x + 0.005)) < 0.001 else 1
             for v in runner.object.data.vertices]
    _kit.set_shade(runner.object, shade)
    return _kit.Model("hall-stairs", SIZE, 2200, parts, shadow, 0.006, ground=True, cull=False)
