"""Growers' loading halt. The apron opens south, toward Blender -Y."""

from math import cos, pi, sin
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear, mul
from ._play import beam
from ._shapes import loft, tube

SIZE = (7.4, 2.8, 3.8)
PINE = linear("#b6a999")
NEW = linear("#deccb0")
TAR = linear("#414751")
ZINC = linear("#75818a")
DARK = linear("#494447")
STONE = linear("#aba9a0")
UP = Vector((0, 0, 1))
FRONT = Vector((0, -1, 0))


def front(bm, y, shape, color):
    face(bm, [(x, y, z) for x, z in shape], shape, color, FRONT)


def frame(wood, stone, shadow, rng):
    for y, h in [(-1.45, 2.035), (1.45, 1.785)]:
        for x in (-3.3, 0, 3.3):
            board(stone, (x-0.085, y-0.085, 0), (x+0.085, y+0.105, 0.12), 2, STONE, skip="-z")
            for bm in (wood, shadow):
                board(bm, (x-0.07, y-0.071, 0.12 if bm is wood else 0), (x+0.07, y+0.077, h if bm is wood else max(h, 2.0)),
                      2, mul(PINE, rng.uniform(0.85, 1.12)), skip="-z +z")
            for sign in (-1, 1):
                if y < 0 and abs(x + sign) < 4:
                    beam(wood, (x+sign*0.04, y, h-0.45), (x+sign*0.52, y, h+0.04), 0.072, 0.074, PINE, caps=False)
            board(wood, (x-0.017, y-0.108, h-0.44), (x+0.017, y-0.071, h-0.406),
                  1, DARK, skip="+y")
        board(wood, (-3.55, y-0.076, h), (3.55, y+0.076, h+0.12 if y < 0 else 2), 0, PINE)
    # Recess the dark joint lining 40 mm behind each elevation.
    for start in (-3.23, 0.07):
        board(shadow, (start, 1.42, 0), (start+3.16, 1.52, 2), 2, DARK, skip="-x +x -z +z")
        board(wood, (start, 1.46, 0), (start+3.16, 1.48, 1.785), 2, DARK, skip="-x +x -z +z")
        for i in range(15):
            x = start + i * 3.16 / 15
            end = start + (i+1) * 3.16 / 15
            split = end - 0.006
            color = NEW if start < 0 and i == 8 else mul(PINE, rng.uniform(0.66, 1.02))
            board(wood, (x, 1.42, 0), (split, 1.52, 1.785), 2, color, skip="-x +x -z +z")
    # Keep the original random sequence for the loads.
    rng.random()
    rng.random()


def roof(wood, tar, shadow, metal):
    def height(y):
        return 2.125 - 0.086*y

    frame_faces = set(wood.faces)
    for i in range(9):
        x = (i-4)*0.85
        beam(wood, (x, -1.8, height(-1.8)-0.06), (x, 1.8, height(1.8)-0.06), 0.076, 0.12, PINE)
    # Omit the hidden upper faces where the rafters enter the rear beam.
    wood.normal_update()
    for f in list(wood.faces):
        if f not in frame_faces and f.normal.z > 0.9:
            wood.faces.remove(f)
    for y in (-1.71, -0.88, 0, 0.88, 1.71):
        board(wood, (-3.63, y-0.042, height(y)), (3.63, y+0.042, height(y)+0.042),
              0, NEW, skip="+z")
    for bm in (tar, shadow):
        beam(bm, (0, -1.82, height(-1.82)+0.069), (0, 1.81, height(1.81)+0.069),
             7.34, 0.063, TAR)
    # The courses themselves close the top of the roof.
    tar.normal_update()
    tar.faces.remove(next(f for f in tar.faces if f.normal.z > 0.9))
    # A raised lip at the low edge of each overlapping course.
    for i in range(12):
        a = -1.82 + i*0.3025
        b = a+0.3025
        za, zb = height(a)+0.103, height(b)+0.12
        face(tar, [(-3.67, a, za), (3.67, a, za), (3.67, b, zb), (-3.67, b, zb)],
             [(-3.67, a), (3.67, a), (3.67, b), (-3.67, b)], mul(TAR, 0.89 if i % 2 else 1.07), UP)
        face(tar, [(-3.67, b, zb), (3.67, b, zb), (3.67, b, zb-0.017), (-3.67, b, zb-0.017)],
             [(0, 0), (1, 0), (1, 1), (0, 1)], TAR, -FRONT)
    board(metal, (-3.63, 1.824, 1.982), (3.63, 1.9, 2.068), 0, ZINC)
    path = [Vector((3.23, y, h)) for y, h in [(1.85, 2.015), (1.59, 1.755),
                                                 (1.59, 0.6), (1.74, 0.48)]]
    _kit.paint(metal, ZINC, tube(metal, path, 0.04, 5, cap_end=True, hint=Vector((1, 0, 0))))


def loads(wood, fruit, apples, shadow, rng):
    stacks = [(0.6, 3, 0.48, 1.38, 2), (-0.7, 0.5, 0.78, 1.38, 1),
              (-3, -1.8, -1.4, -0.5, 1), (-2.7, -2.1, -1.2, -0.6, 1)]
    for index, (left, right, near, far, courses) in enumerate(stacks):
        angled = index == 3
        base = 0.45 if angled else 0
        board(shadow, (left, near, base), (right, far, base+0.45*courses), 0, PINE)
        count = round((right-left)/0.6)
        for row in range(courses):
            for col in range(count):
                x = left+0.3+0.6*col + (rng.uniform(-0.03, 0.03) if row else 0)
                y = (near+far)/2 + rng.uniform(-0.006, 0.006)
                z = base+0.45*row
                angle = 0.24 if angled else rng.uniform(-0.009, 0.009)
                w, d = 0.293, (far-near)/2-0.006

                def point(u, v, h):
                    return (x+u*cos(angle)-v*sin(angle), y+u*sin(angle)+v*cos(angle), z+h)

                def side(a, b, low, high, color):
                    points = [point(*a, low), point(*b, low), point(*b, high), point(*a, high)]
                    return face(wood, points, [(0, low), (0.6, low), (0.6, high), (0, high)],
                         color, Vector(points[0])+Vector(points[1])-Vector((2*x, 2*y, 2*(z+low))))

                corners = [(-w, -d), (w, -d), (w, d), (-w, d)]
                for j, (a, b) in enumerate(zip(corners, corners[1:]+corners[:1])):
                    if j == 2 and index < 2:
                        side(a, b, 0, 0.446, PINE)
                        continue
                    if (j == 1 and col < count-1) or (j == 3 and col > 0):
                        continue
                    # Slats, gaps, grips and stiles tile a single plane.
                    def run(t):
                        return tuple((1-t)*u+t*v for u, v in zip(a, b))

                    start, stop = a, b
                    if j == 0:
                        start, stop = run(0.085), run(0.915)
                        side(a, start, 0, 0.45, PINE)
                        side(stop, b, 0, 0.45, PINE)
                    for low, high in [(0, 0.13), (0.15, 0.281), (0.306, 0.45)]:
                        color = mul(NEW, rng.uniform(0.59, 1.05))
                        if j == 0 and low > 0.3 and row == courses-1:
                            side(start, stop, low, 0.345, color)
                            side(start, run(0.35), 0.345, 0.395, color)
                            side(run(0.35), run(0.65), 0.345, 0.395, DARK)
                            side(run(0.65), stop, 0.345, 0.395, color)
                            side(start, stop, 0.395, high, color)
                        else:
                            side(start, stop, low, high, color)
                    side(start, stop, 0.13, 0.15, DARK)
                    side(start, stop, 0.281, 0.306, DARK)
                if row == courses-1:
                    full = col % 2 == 0 and not angled
                    face(fruit if full else wood, [point(u, v, 0.423 if full else 0.035)
                         for u, v in corners], corners, linear("#c9969f") if full else DARK, UP)
                    if full:
                        # Fruit breaking the surface of the packed apple finish.
                        for i in range(3):
                            u, v = -0.119+0.12*i, -0.15+0.051*(i%2)
                            ring = [apples.verts.new(point(u+0.055*cos(j*2*pi/5),
                                                          v+0.055*sin(j*2*pi/5), 0.421)) for j in range(5)]
                            crown = apples.verts.new(point(u, v, 0.466))
                            color = linear("#bacc99" if i == 1 else "#ca939d")
                            for j in range(5):
                                _kit.paint(apples, color, [apples.faces.new((ring[j-1], ring[j], crown))])
                    if full:
                        continue
                    for a, b in zip(corners, corners[1:]+corners[:1]):
                        side(tuple(v*0.88 for v in a), tuple(v*0.88 for v in b), 0.02, 0.45, mul(PINE, 0.68)).normal_flip()
                        rim = [a, b, tuple(v*0.88 for v in b), tuple(v*0.88 for v in a)]
                        face(wood, [point(u, v, 0.45) for u, v in rim], rim, NEW, UP)


def broom(wood, metal, ash, shadow):
    # The stock sits level. Each tuft spreads out from its own socket.
    x, y = -2.91, 1.268
    board(wood, (x-0.15, y-0.03, 0.1), (x+0.15, y+0.03, 0.15), 0, NEW)
    for i, wear in enumerate([4, 0, 2, 0, 5, 1, 0, 3, 1]):
        u = i-4
        spread = 0.037 + wear*0.001
        rings = [[(x+offset*u+a*w, y+b*d, h) for a, b in [(1, 1), (-1, 1), (-1, -1), (1, -1)]]
                 for offset, w, d, h in [(0.036, 0.016, spread, wear*0.001),
                                          (0.0345, 0.012, 0.03, 0.1)]]
        tuft = loft(wood, rings, lambda k, j: (k*0.1, j*0.04))
        _kit.paint(wood, mul(PINE, [0.52, 0.69, 0.61][i % 3]), tuft)

    foot = Vector((x, y, 0.15))
    tip = Vector((-3.116, 1.4061, 1.55))
    # A flared zinc socket meets the shaft end to end.
    neck = foot.lerp(tip, 0.052)
    socket = tube(metal, [foot, neck], [0.029, 0.014], 8, hint=Vector((1, 0, 0)))
    for f in socket:
        for v in f.verts:
            if v.co.z < 0.16:
                v.co.z = foot.z
    _kit.paint(metal, ZINC, socket)
    shaft = tube(ash, [neck, foot.lerp(tip, 0.68), tip], 0.014, 8, cap_end=True, hint=Vector((1, 0, 0)))
    _kit.paint(ash, PINE, shaft[:8])
    _kit.paint(ash, NEW, shaft[8:])
    beam(shadow, foot, tip, 0.028, 0.028, PINE, caps=False)
    board(shadow, (x-0.15, y-0.03, 0), (x+0.15, y+0.03, 0.15), 0, PINE, skip="-z")


def tools(metal):
    board(metal, (-0.15, -1.56, 1.06), (0.15, -1.521, 1.47), 2, TAR, skip="-y")
    # Partition the slate at the diagonal fifth stroke of each tally.
    for bottom, h, top in [(1.06, 1.17, 1.285), (1.285, 1.32, 1.47)]:
        def strip(a, b, lo, hi, tint):
            front(metal, -1.56, [(a, lo(a)), (b, lo(b)), (b, hi(b)), (a, hi(a))], tint)

        def slash(x):
            return h+0.04+0.2*x

        strip(-0.15, 0.15, lambda x: bottom, lambda x: h, TAR)
        strip(-0.15, 0.15, lambda x: h+0.09, lambda x: top, TAR)
        cuts = [-0.15] + [i*0.05+d for i in range(4) for d in (-0.08, -0.07)] + [0.15]
        for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
            tint = NEW if i % 2 else TAR
            strip(a, b, lambda x: h, slash, tint)
            strip(a, b, lambda x: slash(x)+0.01, lambda x: h+0.09, tint)
        strip(-0.15, 0.15, slash, lambda x: slash(x)+0.01, NEW)

    def loop(j, r, y):
        a = j*pi/4
        return (3.3+r*cos(a), y, 1.32+1.46*r*sin(a))

    for i in range(8):
        for r, y, s, v in [(0.15, -1.521, 0.15, -1.561), (0.15, -1.561, 0.094, -1.561),
                            (0.094, -1.561, 0.094, -1.521), (0.094, -1.521, 0.15, -1.521)]:
            points = [loop(i, r, y), loop(i+1, r, y), loop(i+1, s, v), loop(i, s, v)]
            outward = Vector(loop(i+0.5, r, y))-Vector(loop(i+0.5, 0.122, -1.541))
            face(metal, points, [(0, 0), (1, 0), (1, 1), (0, 1)], DARK, outward)
    beam(metal, (3.3, -1.521, 1.438), (3.3, -1.6, 1.438), 0.022, 0.022, ZINC)
    path = [Vector((x, -1.57, z)) for x, z in [(3.3, 1), (3.3, 0.82), (3.36, 0.79), (3.4, 0.86)]]
    path.insert(0, Vector((3.3, -1.521, 1)))
    _kit.paint(metal, ZINC, tube(metal, path, 0.014, 4, hint=FRONT))


def build():
    wood, stone, tar, metal, fruit, apples, shadow = (_kit.new_bmesh() for _ in range(7))
    rng = Random(891)
    frame(wood, stone, shadow, rng)
    roof(wood, tar, shadow, metal)
    loads(wood, fruit, apples, shadow, rng)
    tools(metal)
    ash = _kit.new_bmesh()
    broom(wood, metal, ash, shadow)
    parts = [part(ash, "Ash", smooth=65), part(wood, "Pine"), part(stone, "Footings", _kit.concrete()),
             part(tar, "Tar courses", _kit.coat(0.09)), part(metal, "Fittings", _kit.coat(0.22)),
             part(fruit, "Packed fruit", _kit.cloth(_kit.CLOTH_APPLES + 78)),
             part(apples, "Top layer", _kit.coat(0.35), smooth=True)]
    # Keep ground contact without spreading a buried joint's occlusion
    # over a whole rafter or across the entire boarded wall.
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("halt-shelter", SIZE, 1500, parts, shadow, 0.012, cull=False)
