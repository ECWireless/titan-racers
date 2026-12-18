"""A trained lemon standard by the sunroom doors."""

import math
from random import Random

from mathutils import Vector

from . import _kit
from ._garden import UP, radial, stem
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import frame, loft, tube
from ._square import facet, turned

SIZE = (0.8, 1.35, 0.8)
RIM, HEIGHT = 0.21, 0.46
CLAY = linear("#ba9893")
DAMP = linear("#937b7a")
LIME = linear("#dac4be")
BARK = linear("#898372")
TWIG = linear("#73904b")
LEAF = linear("#286541")
BACK = linear("#71a365")
SHOOT = linear("#a8c964")
GOLD = linear("#c5be6d")


def leaf(top, back, base, axis, roll, color, broad):
    # The blade cups up either side of a pale crease. Give the larger
    # leaves two shoulders on each side and let the tip turn down.
    side = UP.cross(axis).normalized()
    side = (side + axis.normalized().cross(side) * roll).normalized()
    normal = axis.cross(side)
    edge = side * axis.length * (0.305 if broad else 0.285)
    tip = base + axis
    for sign in (-1, 1):
        wing = edge * sign
        if broad:
            points = [base, tip, base + axis * 0.63 + wing * 0.86 + normal * 0.13,
                      base + axis * 0.31 + wing * 0.93 + normal * 0.055]
        else:
            points = [base, tip, base + axis * 0.42 + wing + normal * 0.124]
        underside = mix(color, BACK, 0.52)
        for bm, green, reverse in [(top, color, sign < 0), (back, underside, sign > 0)]:
            if bm is None:
                continue
            rim = mul(green, 0.72 + sign * 0.13)
            tones = [mix(green, SHOOT, 0.24), mul(green, 1.42), rim, mul(rim, 0.77)]
            # Keep the same first vertex on both skins so the exported
            # triangles split a cupped blade along the same diagonal.
            order = [0, *range(len(points) - 1, 0, -1)] if reverse else range(len(points))
            facet(bm, [points[i] for i in order], [tones[i] for i in order])


def lemon(tree, fruit, node, phase, unripe):
    # The stem pulls slightly off plumb. Four courses round the shoulders,
    # waist and neck, with the little point left beyond the last course.
    down = (radial(phase) * (0.19 + 0.14 * math.cos(phase * 5)) - UP).normalized()
    size = 0.72 if unripe else 0.96 + 0.075 * math.sin(phase * 4)
    top = node + down * 0.026
    stem(tree, [node, top + down * 0.003], 0.0024, TWIG)
    u, v = frame(down)
    directions = [u * math.cos(j * math.tau / 6) + v * math.sin(j * math.tau / 6)
                  for j in range(6)]
    profile = [(0.015, 0.027), (0.041, 0.037), (0.068, 0.031), (0.085, 0.009)]
    rings = [[fruit.verts.new(top + (down * h + d * r) * size) for d in directions]
             for h, r in profile]
    start = fruit.verts.new(top)
    end = fruit.verts.new(top + down * (0.097 * size))
    color = linear("#acbf63" if unripe else "#f4ee93")
    _, tint = _kit.layers(fruit)
    tones = [mix(color, SHOOT, 0.42), color, mul(color, 1.05), color, mul(color, 0.88),
             mul(color, 0.81)]
    for j, d in enumerate(directions):
        k = (j + 1) % 6
        fruit.faces.new([start, rings[0][k], rings[0][j]])
        for a, b in zip(rings, rings[1:]):
            fruit.faces.new([a[j], a[k], b[k], b[j]])
        fruit.faces.new([rings[-1][j], rings[-1][k], end])
        # Six small sepals spreading over the fruit's shoulder.
        facet(tree, [top - down * 0.004, top + (d * 0.014 + down * 0.008) * size,
                     top + (directions[j - 1] * 0.009 + down * 0.005) * size],
              [TWIG, BACK, LEAF])
    for row, color in zip([[start], *rings, [end]], tones):
        for vert in row:
            for loop in vert.link_loops:
                loop[tint] = (*color, 1)


def blossom(bm, node, angle):
    outward = (radial(angle) - UP * 0.15).normalized()
    u, v = frame(outward)
    for j in range(5):
        a = j * math.tau / 5
        petal = node + (u * math.cos(a) + v * math.sin(a)) * 0.021 + outward * 0.005
        side = (petal - node).cross(outward) * 0.54
        for reverse in (True, False):
            facet(bm, [node, petal - side, petal + side],
                  [linear("#f0db99"), linear("#fffdf3"), linear("#fffdf3")], reverse)


def standard(tree, shadow):
    trunk = [UP * 0.438, Vector((-0.009, 0.006, 0.511)), Vector((-0.026, 0.002, 0.681)),
             Vector((-0.011, 0.012, 0.741)), Vector((-0.019, 0.011, 0.798))]
    faces = tube(tree, trunk, [0.021, 0.0135, 0.012, 0.014, 0.010], 6,
                 cap_end=True, hint=radial(0))
    for i, face in enumerate(faces):
        _kit.paint(tree, mul(BARK, (0.82, 1.05, 0.88, 1.14, 0.95, 0.79)[i % 6]), [face])
    stem(shadow, trunk[::2], 0.016, BARK)

    # A bamboo cane and two bands of twine drawn tight around both stems.
    cane = Vector((0.012, 0.016, 0.439))
    stem(tree, [cane, cane + UP * 0.354], 0.006, linear("#c9bc8c"), 5, True)
    for t in (0.21, 0.87):
        center = trunk[1].lerp(trunk[2], t)
        along = Vector((cane.x, cane.y, center.z)) - center
        rings = []
        for dz in (-0.003, 0.003):
            rings.append([center + along * (i // 4) + UP * dz +
                          radial(math.atan2(along.y, along.x) + (i + 2.5) * math.pi / 4) *
                          (0.016 if i < 4 else 0.008) for i in range(8)])
        _kit.paint(tree, linear("#d7cca9"), loft(tree, rings, lambda i, j: (0, 0)))
    return trunk[-2], trunk[-1]


def twig(bm, path, radius, color):
    # stem() keeps (0, 1, 0) as its reference through a bend, which a shoot
    # running along y meets head-on: its last ring turns a quarter and the
    # twig's faces twist inside out. Such a shoot takes up as its reference.
    if not any(abs((b - a).normalized().y) > 0.98 for a, b in zip(path, path[1:])):
        stem(bm, path, radius, color)
        return
    _kit.paint(bm, color, tube(bm, path, radius, 3, hint=UP))


def spray(tree, top, back, fruit, shadow, base, end, crop, rng):
    angle = math.atan2(end.y - base.y, end.x - base.x)
    bearing = crop in ("ripe", "green")
    if bearing:
        bend = base.lerp(end, 0.56) + UP * 0.043
        twig(tree, [base, bend, end], [0.0044, 0.0034, 0.0017], TWIG)
        lemon(tree, fruit, bend.lerp(end, 0.6), angle, crop == "green")
    else:
        stem(tree, [base, end], [0.0038, 0.0013], TWIG)
        if crop == "flower":
            blossom(top, end, angle)
    stem(shadow, [base, end], [0.041, 0.061], LEAF, 3, True)

    # Alternate down the shoot, spreading at its base and closing at the bud.
    twist = rng.uniform(-1.15, 1.15)
    count = 8 if crop in ("flush", "bud") else 9
    for j in range(count):
        t = (j + 1) / count
        node = base.lerp(end, t)
        if bearing:
            node += UP * (0.043 * min(t / 0.56, (1 - t) / 0.44))
        side = 1 if j % 2 else -1
        a = angle + side * (1.84 - 1.14 * t) + twist * (1 - t) + rng.uniform(-0.49, 0.49)
        pitch = rng.uniform(-0.88, 0.75) + t * (0.19 if bearing else 0.58)
        axis = radial(a) * math.cos(pitch) + UP * math.sin(pitch)
        new = crop == "flush" and j >= 6
        broad = j in (1, 4, 6) or (j == 7 and not bearing and not new)
        length = rng.uniform(0.083, 0.090) if broad else rng.uniform(0.069, 0.088)
        green = mul(SHOOT if new else LEAF, rng.uniform(0.77, 1.48))
        if crop == "green" and j == 0:
            green = GOLD
        leaf(top, back, node, axis * (0.056 if new else length),
             rng.uniform(-1.15, 1.15), green, broad)


def build():
    clay, tree, top, back, fruit, shadow = (_kit.new_bmesh() for _ in range(6))
    # A low belly narrows to the neck. Only the crease under the roll is sharp.
    profile = [(0.19, 0), (0.205, 0.094), (0.188, 0.414), (RIM, 0.435),
               (0.193, HEIGHT), (0.18, 0.442)]
    faces = turned(clay, profile, 10, [])
    for f in faces[20:30]:
        f.edges[0].smooth = False
    # Water darkens the foot. Lime rises unevenly to the lip.
    _, tint = _kit.layers(clay)
    for i, f in enumerate(faces):
        for j, loop in enumerate(f.loops):
            ring = i // 10 + (j >= 2)
            x, y, _ = loop.vert.co
            bloom = (0, 0, 0.25, 0.52, 1, 0.14)[ring]
            color = _kit.mix(CLAY, LIME, bloom * (0.84 + 0.16 * math.sin(23 * x + 9 * y)))
            loop[tint] = (*(DAMP if ring == 0 else color), 1)
    # Keep the recessed soil separate from the rounded lip.
    soil = tree.faces.new([tree.verts.new(f.verts[3].co) for f in faces[-10:]])
    _kit.paint(tree, linear("#52443e"), [soil])
    turned(tree, [(0.108, 0.443), (0.15, 0.445)], 10, [linear("#91816e")])
    for i, a in enumerate((0.45, 2.92, 4.61)):
        leaf(tree, None, radial(a) * 0.075 + UP * 0.446, radial(a + 0.84) * 0.073,
             0, (GOLD, BACK, GOLD)[i], True)
    turned(shadow, [(0.19, 0), (RIM, HEIGHT)], 8, [], closed=True)
    low, high = standard(tree, shadow)
    rng = Random(374)

    # Trained out in four directions with one younger, upright leader.
    # Elbows, forks and tips below are in millimeters.
    # Each limb carries a side shoot below the fork and two shoots above.
    for root, elbow, fork, tips in [
        (low, (-101, -39, 837), (-174, -83, 916),
         [(-311, -31, 906, "ripe"), (-227, -241, 1017, "flower"), (-293, -74, 1093, "flush")]),
        (low.lerp(high, 0.3), (79, -51, 856), (152, -69, 962),
         [(71, -304, 934, "ripe"), (293, -92, 1009, "ripe"), (192, -201, 1135, "flush")]),
        (low.lerp(high, 0.6), (7, 106, 884), (-58, 175, 983),
         [(90, 317, 938, "ripe"), (-207, 211, 1021, "green"), (-69, 259, 1143, "flower")]),
        (high, (91, 64, 954), (144, 105, 1059),
         [(320, 42, 1033, "flush"), (167, 244, 1122, "ripe"), (144, 76, 1231, "bud")]),
        (high, (-73, -12, 966), (-33, 9, 1107),
         [(-85, -228, 1153, "ripe"), (-160, 120, 1210, "flower"), (59, -86, 1272, "flush")]),
    ]:
        elbow, fork = Vector(elbow) / 1000, Vector(fork) / 1000
        stem(tree, [root, elbow, fork], [0.009, 0.0064, 0.004], BARK, cap=True)
        for start, (x, y, z, crop) in zip((elbow, fork, fork), tips):
            spray(tree, top, back, fruit, shadow, start, Vector((x, y, z)) / 1000, crop, rng)

    parts = [part(clay, "Rolled earthenware", _kit.concrete(), True),
             part(tree, "Trained standard", _kit.coat(0.12), True),
             part(top, "Waxy leaves", _kit.coat(0.54)),
             part(back, "Leaf undersides", _kit.coat(0.18)),
             part(fruit, "Lemons", _kit.coat(0.31), True)]
    return _kit.Model("pot-lemon", SIZE, 1600, parts, shadow, 0.038, cull=False)
