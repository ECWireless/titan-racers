"""Scarlet runners on split poles and canes, with dwarf herbs underneath."""

from math import cos, pi, sin, tau
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board
from ._garden import TURN, UP, radial, stem, strip
from ._kit import linear, mix, mul
from ._square import facet
from ._veg import AGED, FRESH, SOIL, bed, blade

HEIGHT = 2
POLES = (-1.85, -.65, .55, 1.75)
LEAF, BUD = linear("#8fb596"), linear("#bfd6b4")
OLD, POD = linear("#6f957e"), linear("#d1e4b4")
SCARLET = linear("#de1936")
TWINE = linear("#e4d6b3")


def frame(bm, shadow):
    for x in POLES:
        for mesh in (bm, shadow):
            board(mesh, (x - .05, -.05, SOIL), (x + .05, .05, 1.9), 2, AGED, skip="-z")
        # Two light turns of cord over the ridge cane.
        for dx in (-.031, .02):
            center = Vector((x + dx, -.071, 1.829))
            for i in range(4):
                a = i * pi / 2 - pi / 2
                b = a + pi / 2
                points = [center + Vector((u, .042 * cos(t), .042 * sin(t)))
                          for u, t in [(-.01, a), (-.01, b), (.01, b), (.01, a)]]
                facet(bm, points, [TWINE] * 4)
    for x in (-1.25, -.05, 1.15):
        stem(bm, [Vector((x, 0, SOIL)), Vector((x, 0, 1.88))], [.026, .018], FRESH, 3, True)
    for mesh in (bm, shadow):
        stem(mesh, [Vector((x, -.071, 1.829)) for x in (-2.27, 2.21)], .033, FRESH, 4, True)


def leaflets(bm, node, out, rng, light):
    side = UP.cross(out)
    tilt = rng.uniform(-.33, .33)
    for k in (-1, 0, 1):
        length = rng.uniform(.11, .12) if k else .12
        angle = tilt + k * rng.uniform(1.09, 1.36)
        axis = (side * sin(angle) - UP * cos(angle)) * length
        edge = (side * cos(angle) + UP * sin(angle)) * rng.uniform(.081, .096)
        edge += out * rng.uniform(-.025, .025)
        # The central leaflet hangs in front of the pair at the joint.
        tip = node + axis * (1.08 if k else 1.19) + out * rng.uniform(.004, .043)
        if not k:
            tip += out * .02
        wings = [[node + edge * (.58 * sign) - axis * .21 - out * .008,
                  node + edge * sign + axis * .46 - out * .017] for sign in (-1, 1)]
        leaf = mix(OLD, LEAF, rng.uniform(.24, 1))
        color = mix(leaf, BUD, light + rng.uniform(0, .17))
        # Lifted leaves show the silvery underside to the low camera.
        if tip.z > node.z - .025:
            color = mix(color, POD, .37)
        blade(bm, node, tip, wings, [mix(color, BUD, .62), mul(color, .84),
              color, mix(color, BUD, .44)], fold=True)


def raceme(bm, node, out):
    side = UP.cross(out)
    axis = out * .119 + side * .089 + UP * .194
    edge = side * .006
    facet(bm, [node - edge, node + edge, node + axis + edge, node + axis - edge], [LEAF] * 4)
    for i in range(4):
        p = node + axis * (.35 + .212 * i)
        wing = side * (.042 if i % 2 else -.042)
        q = p + wing + out * .026 - UP * .018
        facet(bm, [p, q - UP * .024 - wing * .24, q + wing * .45, q + UP * .021],
              [mul(SCARLET, .59), SCARLET, linear("#ff5663"), SCARLET], reverse=i % 2 == 0)


def pods(bm, node, out):
    side = UP.cross(out)
    for k in ((-1, 0, 1) if node.x > 1 else (-1, 1)):
        shoulder = node + out * .081 + side * (.041 * k) - UP * .062
        end = shoulder + side * (.028 * k) - UP * (.194 + k * .032)
        edge = side * .013 + out * (.006 * k)
        strip(bm, [node, shoulder + edge, shoulder - edge, end + edge, end - edge,
                   end - UP * .049 - out * .027], [LEAF, POD, BUD, POD, BUD, POD])


def vine(bm, shadow, x, rng):
    radius = .096 if x in POLES else .051
    phase = rng.random() * tau
    flower = 5 + round(2 * abs(sin(3 * x)))
    last = Vector((x, 0, SOIL)) + radial(phase - pi * .5) * radius
    for j in range(10):
        h = .691 if j == 0 else .938 + .112 * (j - 1)
        center = Vector((x, 0, h + rng.uniform(-.022, .022)))
        twist = radial(phase + j * pi * .5)
        anchor = center + twist * radius
        edge = UP.cross(radial(phase + (j - .5) * pi * .5)) * .011
        facet(bm, [last - edge, last + edge, anchor + edge, anchor - edge],
              [LEAF, BUD, BUD, LEAF], reverse=edge.x < 0)
        last = anchor
        # Successive pairs pass in front of and behind their neighbors.
        # On the final pole a third spray faces down the path.
        for k in range(3 if x == POLES[-1] else 2):
            if j == 0 and (k == 1 or x < -1.5):
                continue
            near = (j + k) % 2
            if k == 2:
                node = center + Vector((.29, rng.uniform(-.145, .145), -.016))
                out = radial(rng.uniform(-.51, .41))
            else:
                dx = (.15 if k else -.15) + rng.uniform(-.029, .029)
                dx += .075 * sin(1.7 * j + x)
                depth = -rng.uniform(.14, .24) if near else rng.uniform(.018, .182)
                node = center + Vector((dx, depth, rng.uniform(-.026, .023)))
                out = radial(rng.uniform(-1.57, -1.23))
            width = UP * .007 + UP.cross(out) * .004
            normal = width.cross(node - anchor)
            facet(bm, [anchor - width, anchor + width, node], [LEAF, LEAF, BUD],
                  reverse=normal.x < normal.y if k == 2 else normal.y > 0)
            leaflets(bm, node, out, rng, .52 * (j / 9) ** 4)
            if (j == flower and near and k != 2) or (j == 4 and k == 2):
                raceme(bm, node, out)
            if (j == 2 and near and k != 2 and x in POLES) or (j == 1 and k == 2):
                pods(bm, node, out)
        if j % 3 == 0:
            rim = [shadow.verts.new(center + radial(a * tau / 3) * .351 - UP * .184) for a in range(3)]
            peak = shadow.verts.new(center + UP * .065)
            for i, p in enumerate(rim):
                shadow.faces.new([rim[i - 1], p, peak])


def build():
    plants, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(348)
    frame(plants, shadow)
    for x in (*POLES, -1.25, -.05, 1.15):
        vine(plants, shadow, x, rng)
    # Seed the low herbs independently of the growth on the poles.
    rng = Random(129)
    for i in range(12):
        root = Vector((2.39 - i * .435, -.36, SOIL - .014))
        for j in range(3):
            out = radial(.33 + i * .65 + j * TURN)
            top = root + out * .12 + UP * rng.uniform(.153, .208)
            edge = UP.cross(out) * .082
            tip = top + out * .066 + UP * .013
            wings = [[top - UP * .05 + edge * k, top + edge * (.61 * k)] for k in (-1, 1)]
            blade(plants, root, tip, wings, [LEAF, LEAF, mul(LEAF, 1.35), BUD])
    return bed("beans", HEIGHT, (2, 1), plants, shadow, cap=2800)
