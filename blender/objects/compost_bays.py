"""Two west-opening bays, with lift-out fronts and a common partition."""

from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP, radial, strip
from ._hall import part
from ._kit import linear, mix, mul
from ._plot import IRON, apple, handle
from ._shapes import tube
from ._square import facet

SIZE = (1.94, 1.25, 2.14)
PITCH = 0.202
POST = linear("#938a7b")
SILVER = linear("#bcb2a4")
SOIL = linear("#554845")
CHOP = linear("#918864")
STRAW = linear("#e1d199")
KALE = linear("#789361")


def frame(wood, rng):
    for side in (-1, 1):
        x = 0.916 * side
        for y in (-1.016, 0, 1.016):
            board(wood, (x - 0.054, y - 0.054, 0), (x + 0.054, y + 0.054, rng.uniform(1.052, 1.115)),
                  2, POST, skip="-z")
        # Cheeks on the posts guide the boards as they slide down.
        for y in (side * 0.065, side * 0.951):
            board(wood, (-0.969, y - 0.019, 0), (-0.957, y + 0.019, 1.014),
                  2, SILVER, skip="+x -z " + ("+y" if y > 0.5 or -0.5 < y < 0 else "-y"))
    # Iron pins hold the slot cheeks against the posts.
    for y in (-0.951, -0.065, 0.065, 0.951):
        h = 0.937
        pts = [(y - 0.012, h), (y, h - 0.012), (y + 0.012, h), (y, h + 0.012)]
        face(wood, [(-0.97, v, z) for v, z in pts], pts, IRON, Vector((-1, 0, 0)))
    for i in range(5):
        low = PITCH * i
        high = low + 0.17
        # Timber darkens toward the foot. The fill meets the backs of the
        # slats, so only the two lips and the outward face show.
        def slat(a, b, grain, skip):
            tone = mix(POST, SILVER, i / 4)
            color = mul(tone, rng.uniform(0.79, 1.15) * (0.47 + 0.153 * i))
            board(wood, (*a, low), (*b, high), grain, color, top=mul(color, 1.3),
                  skip=skip + (" -z" if i == 0 else ""))

        for side in (-1, 1):
            a, b = sorted([side * 1.032, side * 1.05])
            slat((-0.862, a), (0.862, b), 0, "-x +x " + ("-y" if side > 0 else "+y"))
            a, b = sorted([side * 0.054, side * 0.962])
            if i != 4 or side < 0:
                slat((-0.95, a), (-0.932, b), 1, "-y +y +x")
        slat((0.932, -0.962), (0.95, 0.962), 1, "-y +y -x")
    board(wood, (-0.862, -0.05, 0), (0.862, 0.05, 0.99), 0, POST, skip="-z -x +x")


def heap(bm, side, rng):
    # Uneven rim just behind the boards, rising to an offset crown.
    fresh = side > 0
    color = CHOP if fresh else SOIL
    rim = [(-0.931, 0.055), (0, 0.055), (0.931, 0.055), (0.931, 1.031),
           (0.04, 1.031), (-0.931, 1.031), (-0.931, 0.5)]
    points = []
    for x, y in rim:
        h = 0.79 if fresh and x < -0.8 else 0.973
        points.append(Vector((x, y * side, h + rng.uniform(-0.032, 0.008))))
    if side < 0:
        points.reverse()
    center = Vector((-0.19, side * 0.51, 1.105 if fresh else 1.128))
    crown = [p.lerp(center, rng.uniform(0.35, 0.73)) + UP * rng.uniform(-0.024, 0.078)
             for p in points]
    for i, q in enumerate(points):
        p = points[i - 1]
        a, b = (Vector((v.x, v.y, 0)) for v in (p, q))
        facet(bm, [a, b, q, p], [mul(SOIL, 0.43), mul(SOIL, 0.61), mul(color, 0.76), color])
        c, d = crown[i - 1], crown[i]
        facet(bm, [p, q, d], [mul(color, 0.7), color, mul(color, 1.47)])
        facet(bm, [p, d, c], [mul(color, 0.7), mul(color, 1.47), mul(color, 0.81)])
        facet(bm, [c, d, center], [color, mul(color, 0.78), mul(color, rng.uniform(1.05, 1.57))])


def cuttings(bm, fruit, rng):
    # Dry stalks caught across the openings, among clippings and cabbage
    # leaves. The fork enters from the low front of the unfinished heap.
    for row in range(4):
        for j in range(4):
            y = rng.uniform(0.18, 0.83)
            h = row * PITCH + 0.183
            run = rng.uniform(-0.107, 0.12)
            points = [(-0.9318, y - 0.006, h - 0.059), (-0.9318, y + 0.012, h - 0.045),
                      (-0.9318, y + run, h + 0.064)]
            face(bm, points, [(0, 0)] * 3, STRAW if j % 2 else KALE, Vector((-1, 0, 0)))
    for j in range(12):
        a = rng.uniform(0, 6.28)
        x = rng.uniform(-0.78, -0.24)
        base = Vector((x, rng.uniform(0.22, 0.86), 1.105 + 0.43 * (x + 0.19) - 0.04))
        tip = base + radial(a) * 0.177 + UP * rng.uniform(0.085, 0.163)
        edge = radial(a + 1.57) * 0.011
        strip(bm, [base - edge, base + edge, tip], [CHOP, STRAW, STRAW])
    for j in range(4):
        base = Vector((rng.uniform(0.08, 0.64), rng.uniform(0.22, 0.8), 0.994))
        tip = base + radial(2.39 * j) * 0.192 + UP * rng.uniform(0.125, 0.218)
        edge = radial(2.39 * j + 1.57) * 0.025
        strip(bm, [base - edge, base + edge, tip], [KALE, CHOP, STRAW])
    for j in range(5):
        a = 2.39 * j
        base = Vector((-0.596, 0.43, 0.892)) + radial(a) * 0.146
        mid = base + radial(a) * 0.063 + UP * 0.099
        edge = radial(a + 1.57) * 0.085
        tip = mid + radial(a) * 0.147 + UP * 0.041
        strip(bm, [mid - edge, base, tip, mid + edge], [KALE, CHOP, linear("#adc688"), KALE])
    for x, y, z in [(-0.81, 0.76, 0.86), (-0.745, 0.826, 0.882), (-0.23, 0.36, 1.062)]:
        apple(fruit, Vector((x, y, z)), y * 6, 0.043)


def fork(metal):
    root = Vector((-0.785, 0.184, 0.966))
    neck = Vector((-0.442, 0.875, 1.182))
    across = Vector((-0.081, 0.041, 0))
    handle(metal, root, neck, across=across)
    _kit.paint(metal, IRON, tube(metal, [root - across, root + across], 0.014, 3))
    for j in (-1, -0.33, 0.33, 1):
        p = root + across * j
        strip(metal, [p - across * 0.087, p + across * 0.087,
                      p + Vector((-0.081, -0.099, -0.214))], [IRON] * 3)


def build():
    wood, waste, metal, fruit, shadow = (_kit.new_bmesh() for _ in range(5))
    rng = Random(842)
    frame(wood, rng)
    for side in (-1, 1):
        heap(waste, side, rng)
    cuttings(waste, fruit, rng)
    fork(metal)
    parts = [part(wood, "Slats and posts"), part(waste, "Compost and trimmings", _kit.coat(0.06)),
             part(metal, "Fork", _kit.coat(0.29)), part(fruit, "Windfalls", _kit.coat(0.38), True)]
    # Slat ends sit in the grooves. Let the ground shade their feet
    # without spreading the grooves' occlusion across whole boards.
    for p in parts[:2]:
        p.object.visible_shadow = False
    board(shadow, (-0.95, -1.05, 0), (0.95, 1.05, 0.99), 0, POST)
    return _kit.Model("compost-bays", SIZE, 440, parts, shadow, 0.012)
