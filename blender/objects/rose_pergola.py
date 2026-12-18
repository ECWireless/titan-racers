"""Silvered oak and the bare stems of four roses. The park grows the canopy."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mix, mul
from ._play import beam
from ._scaffold import section
from ._shapes import loft

SIZE = (4.8, 2.85, 2.1)
OAK = linear("#b8ae9e")
BARK = linear("#938975")
GREEN_BARK = linear("#8fa286")
TWINE = linear("#d7caac")

# Planted post (x, side) and the twine's pinch point on its rail, in Blender.
PLANTS = [
    (-2, -1, (-.98, -.808, 2.38)),
    (0, -1, (.94, -.808, 2.4)),
    (-2, 1, (-1.08, .778, 2.4)),
    (2, 1, (1.1, .798, 2.4)),
]


def frame_wood(oak, shadow):
    for x in (-2, 0, 2):
        for side in (-1, 1):
            y = side * .7
            beam(oak, (x, y, 0), (x, y, 2.2), .14, .14,
                 mul(OAK, .89 + .054 * x * side), bevel=.012, caps=False)
            board(shadow, (x - .07, y - .07, 0), (x + .07, y + .07, 2.2),
                  2, OAK, skip="-z +z")
            # Square through pegs driven from the sides of the path.
            for z in (2.141, 2.348):
                points = [(x + u, side * (.771 if z < 2.2 else .751), z + v)
                          for u, v in [(-.019, 0), (0, -.019), (.019, 0), (0, .019)]]
                face(oak, points, [(p, h) for p, _, h in points],
                     mul(BARK, .67), Vector((0, side, 0)))
        board(shadow, (x - .05, -.9, 2.2), (x + .05, .9, 2.3), 1, OAK)
        first = len(oak.verts)
        shaped(oak, .9, -.05, .05, 2.2)
        for v in list(oak.verts)[first:]:
            v.co.x, v.co.y = x - v.co.y, v.co.x
    for y in (-.7, .7):
        shaped(oak, 2.3, y - .05, y + .05, 2.3)
        board(shadow, (-2.3, y - .05, 2.3), (2.3, y + .05, 2.4), 0, OAK)


def shaped(oak, half, left, right, z):
    # A sawn step under each projecting end, with a sloping shoulder.
    profile = [(-half + .135, z), (half - .135, z), (half - .072, z + .052),
               (half, z + .052), (half, z + .1), (-half, z + .1),
               (-half, z + .052), (-half + .072, z + .052)]
    section(oak, profile, left, right, OAK)


def stem(canes, shadow, center, path):
    # A tapered cane turns the corners of the post under the binding.
    radii = (.012, .011, .009, .008, .006)
    rings = [[p + Vector((u * r, v * r, 0)) for u, v in [(0, 1), (-.866, -.5), (.866, -.5)]]
             for p, r in zip(path, radii, strict=True)]
    faces = loft(canes, rings, lambda i, j: (0, 0), cap_end=True)
    _, tint = _kit.layers(canes)
    for f in faces:
        for loop in f.loops:
            loop[tint] = (*mix(BARK, GREEN_BARK, loop.vert.co.z / 2.3), 1)

    # One narrow strip on each climbed face, omitting the bend at the foot.
    corners = [path[0], *path[2:]]
    for a, b in zip(corners, corners[1:]):
        edge = Vector((b.x - a.x, b.y - a.y, 0)).normalized() * .009
        face(shadow, [a - edge, a + edge, b + edge, b - edge], [(0, 0)] * 4,
             BARK, a - center - UP * a.z)


def plant(canes, ties, shadow, x, side, pinch):
    center = Vector((x, side * .7, 0))
    turns = [Vector((u, v * side, 0)) for u, v in [(1, 1), (-1, 1), (-1, -1), (1, -1)]]
    for i, corner in enumerate(turns):
        other = turns[(i + 1) % 4]
        out = (corner + other).normalized()
        a = center + corner * .084 + UP * .81
        b = center + other * .084 + UP * .81
        face(ties, [a, b, b + UP * .016, a + UP * .016],
             [(0, 0), (.168, 0), (.168, .016), (0, .016)], TWINE, out)

    for sign in (1, -1):
        path = [center + corner * (.075 * sign) + UP * h
                for corner, h in zip(turns, (0, .818, 1.52 + .12 * sign, 2.3))]
        path.insert(1, center + Vector((.046 * sign, side * sign * .078, .34)))
        stem(canes, shadow, center, path)

    knee = Vector(pinch)
    edge = Vector((.009, 0, 0))
    for z in (2.3, 2.4):
        anchor = Vector((knee.x, side * .74, z))
        face(ties, [anchor - edge, anchor + edge, knee + edge, knee - edge],
             [(0, 0), (.018, 0), (.018, .1), (0, .1)], TWINE, UP * (z - 2.35))


def build():
    oak, canes, ties, shadow = (_kit.new_bmesh() for _ in range(4))
    frame_wood(oak, shadow)
    for spec in PLANTS:
        plant(canes, ties, shadow, *spec)
    parts = [part(oak, "Posts and shaped rails"), part(canes, "Rose canes", _kit.coat(.09), True),
             part(ties, "Twine", _kit.cloth())]
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("rose-pergola", SIZE, 700, parts, shadow, .012, ground=True, cull=False)
