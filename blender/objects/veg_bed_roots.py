"""Two half rows each of alliums and roots. A third is still strung out."""

from math import tau
from random import Random

from mathutils import Vector

from . import _kit, _shapes
from ._crockery import turn
from ._garden import TURN, UP, radial, row_shadow, stem
from ._kit import linear, mix, mul
from ._square import facet
from ._veg import AGED, FRESH, SOIL, STEEL, bed, blade

HEIGHT = .8
WAX, FLAG = linear("#849f96"), linear("#c4d4b0")
STRAW, BEET = linear("#b19a78"), linear("#ae7391")
GREEN = linear("#90b795")


def bulb(bm, base, color, size, sides):
    # A smooth shoulder, with the lower half in the ground.
    ring = [bm.verts.new(base + radial(i * tau / sides) * size) for i in range(sides)]
    neck = bm.verts.new(base + UP * size * 1.15)
    _, tint = _kit.layers(bm)
    for i, v in enumerate(ring):
        f = bm.faces.new([ring[i - 1], v, neck])
        for loop, k in zip(f.loops, (.83, 1, 1.42)):
            loop[tint] = (*mul(color, k), 1)
    return neck.co.copy()


def strap(bm, neck, out, rise, reach, drop, width, color):
    # More samples through the turn than on the nearly upright first
    # stretch. Keep the two edges joined all the way over the arch.
    leek = width > .02
    narrow = not leek and neck.x < 2
    side = Vector((.81 * out.y, 1, -.18 * out.y)).normalized() * width
    points = [neck] if narrow else [neck - side * .56, neck + side * .56]
    tones = [FLAG] if narrow else [FLAG, mix(FLAG, color, .36)]
    if leek and neck.x > 1.6:
        arch = [(.125, .73), (.418, 1), (.76, 1 - .32 * drop / rise)]
    else:
        arch = [(.214, .83), (.637, 1 - .16 * drop / rise)]
    for t, h in arch:
        center = neck + UP * (rise * h) + out * (reach * t)
        # Twist the margins along with the bend so the drooping tip
        # keeps its width when seen from the end of the row.
        edge = Vector((.63 * out.y, 1 - 1.49 * t, -1.46 * t * out.y))
        edge = edge.normalized() * width * (1 - .35 * t)
        points.extend([center - edge, center + edge])
        tones.extend([mul(color, .77 + .28 * t), mix(color, FLAG, .16 + .35 * t)])
    tip = neck + UP * (rise - drop) + out * reach
    if leek and neck.x > 2.4:
        # The oldest plant at the end of the row has broad flag tips.
        edge = Vector((.24, -.7, -.64 * out.y)) * .01
        points.extend([tip - edge, tip + edge])
        tones.extend([mix(color, FLAG, .52), mix(color, FLAG, .68)])
    else:
        points.append(tip)
        tones.append(mix(color, FLAG, .63))
    _, tint = _kit.layers(bm)
    verts = [bm.verts.new(p) for p in points]
    for i in range(len(verts) - 2):
        order = (i, i + 1, i + 2)
        if bool(i % 2) != narrow:
            order = order[::-1]
        face = bm.faces.new([verts[j] for j in order])
        for loop, j in zip(face.loops, order):
            loop[tint] = (*tones[j], 1)


def onion(bm, base, rng):
    size = rng.uniform(.032, .035)
    if base.x > 1:
        # Roll the skin over the exposed shoulders nearest the path.
        r = size * 1000
        rings = turn(bm, [(0, r, 5, STRAW), (.89 * r, .59 * r, 3, STRAW)], STRAW)
        bm.faces.remove(next(f for f in rings[0][0].link_faces if len(f.verts) == 5))
        for ring in rings:
            for v in ring:
                v.co += base
        neck = base + UP * (.89 * size)
    else:
        neck = bulb(bm, base, STRAW, size, 5)
    for j in (-1, 0, 1):
        out = radial(rng.uniform(2.72, 3.56) + j * .89)
        height = rng.uniform(.093, .212)
        reach = rng.uniform(.146, .265)
        strap(bm, neck - UP * .007, out, height, reach, height * rng.uniform(.39, .98),
              .012, mul(WAX, rng.uniform(.76, 1.21)))


def leek(bm, base, rng):
    neck = base + UP * rng.uniform(.135, .174)
    stem(bm, [base, neck], [.028, .023], linear("#e8e6c7"), 6)
    angle = rng.uniform(1.14, 1.97) + (tau / 2 if int(base.x * 7) % 2 else 0)
    for j in range(5 if base.x > .8 else 4):
        age = j / 4
        out = radial(angle + (tau / 2 if j % 2 else 0) + rng.uniform(-.34, .34))
        height = rng.uniform(.278, .369) - age * .149
        strap(bm, neck - UP * .015, out, height, .076 + age * .197, .041 + age * .08,
              .029, mul(WAX, rng.uniform(.78, 1.16)))


def beet(bm, base, rng):
    neck = bulb(bm, base, BEET, .06, 5)
    for j in range(4):
        out = radial(j * TURN + base.x)
        start = neck + out * .058 + UP * .068
        mid = start + out * .054 + UP * rng.uniform(.069, .126)
        edge = UP.cross(out) * .087
        tip = mid + out * .066 + UP * .071
        facet(bm, [neck - edge * .14, neck + edge * .14, start], [BEET] * 3)
        if j >= 1:
            blade(bm, start, tip, [[mid + edge], [mid - edge]], [BEET, GREEN, FLAG])
            continue
        wings = [[mid + edge * k, mid.lerp(tip, .63) + edge * (.65 * k)] for k in (1, -1)]
        blade(bm, start, tip, wings, [BEET, mul(GREEN, .65), GREEN, mix(GREEN, FLAG, .4)])


def carrot(bm, base, rng):
    for j in range(3):
        out = radial(base.x * 17 + j * TURN)
        tip = base + out * rng.uniform(.072, .199) + UP * rng.uniform(.198, .356)
        side = UP.cross(out)
        if side.y < 0:
            side.negate()
        facet(bm, [base - side * .009, base + side * .009, tip], [WAX, GREEN, GREEN])
        for k in range(3):
            node = base.lerp(tip, .34 + .138 * k)
            wing = side * (.096 - .014 * k) * (-1 if k % 2 else 1)
            facet(bm, [node, node + UP * .028, node + wing + UP * .073],
                  [GREEN, GREEN, FLAG], reverse=k % 2 == 0)


def tools(bm):
    for x in (-2.46, 2.46):
        foot = Vector((x, -.438, .246))
        stem(bm, [foot, foot + UP * .264], .022, AGED, 4, True)
    stem(bm, [Vector((x, -.438, .45)) for x in (-2.46, 2.46)], .004, FRESH)
    # Three prongs, a narrow socket and a swelling turned grip.
    origin = Vector((2.407, .024, .25))
    up = Vector((-.24, 0, .97))
    cross = Vector((0, 1, 0))
    for j in (-1, 0, 1):
        toe = origin + cross * (j * .047)
        stem(bm, [toe, toe + up * .106], .009, STEEL)
    stem(bm, [origin + up * .104 + cross * y for y in (-.058, .058)], .013, STEEL)
    path = [origin + up * z for z in (.104, .173, .31, .34)]
    faces = _shapes.tube(bm, path, [.011, .018, .028, .019], 4, cap_end=True)
    _kit.paint(bm, STEEL, faces[:4])
    _kit.paint(bm, FRESH, faces[4:])


def build():
    plants, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(204)
    tools(plants)
    for i in range(21):
        onion(plants, Vector((2.47 - i * .116, -.173 + rng.uniform(-.024, .024), .281)), rng)
    for i in range(16):
        leek(plants, Vector((2.427 - i * .15, .299, SOIL - .018)), rng)
    for i in range(14):
        beet(plants, Vector((-.046 - i * .184, -.162, .278)), rng)
    for i in range(21):
        carrot(plants, Vector((-.02 - i * .122, .29, SOIL - .018)), rng)
    for i in range(5):
        x = 2.26 - i * .5
        row_shadow(shadow, x, .076, .196, .674, .684)
        row_shadow(shadow, x - 2.56, .074, .26, .636, .536)
    return bed("roots", HEIGHT, (0, 0), plants, shadow)
