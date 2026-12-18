"""A coopered rain butt. The cottage wall and pipe are to the west."""

from math import pi, tau

from mathutils import Vector

from . import _kit
from ._crates import face
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import loft, tube

SIZE = (.74, 1.05, .74)
OAK = linear("#b5a68e")
IRON = linear("#626f77")
BLOOM = linear("#849f83")
TIN = linear("#b1c2c6")
BRASS = linear("#d2bc86")
BRICK = linear("#be958a")


def stand(brick, ring):
    # The four brick faces follow the foot, with the bed joints picked
    # out on the ends. Match the facets so the lawn never shows through.
    for i, (a, b) in enumerate([(0, 2), (2, 5), (5, 7), (7, 10)]):
        color = mul(BRICK, (.64, 1.1, .71, .99)[i])
        for j in range(a, b):
            p, q = ring[j], ring[(j + 1) % 10]
            left = p.lerp(q, .038) if j == a else p
            for u, v, tone in [(left, q, color), (p, left, mul(color, .39))]:
                if u != v:
                    face(brick, [u - UP * .074, v - UP * .074, v, u],
                         [(0, 0), (.2, 0), (.2, .074), (0, .074)], tone, u + v)


def cask(wood, metal, brick, shadow):
    # Inset iron bands separate the lengths of the same stave. The first
    # face lies across +X, giving the tap a flat seat.
    section = [radial((i - .5) * tau / 10) for i in range(10)]
    levels = [(.349, .074), (.352, .124), (.355, .174), (.364, .438),
              (.364, .496), (.353, .776), (.349, .827), (.341, .9)]
    rings = [[p * r + UP * h for p in section] for r, h in levels]
    stand(brick, rings[0])
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        bm = metal if i % 2 else wood
        faces = loft(bm, [a, b], lambda k, j: (levels[i + k][1], j * .22))
        _, tint = _kit.layers(bm)
        for j, f in enumerate(faces):
            tone = mul(OAK, (.95, .82, 1.13, .76, 1.01, .89)[j % 6])
            for loop in f.loops:
                p = loop.vert.co
                moss = max(0, p.y * 2.7) ** 3
                stain = min(1, .23 + 1.8 * p.z)
                color = mix(mul(tone, stain), BLOOM, moss * (.82 if i < 5 else .27))
                loop[tint] = (*(IRON if i % 2 else color), 1)
    # A rectangular bite in the head against the wall for the pipe shoe.
    rim = rings[-1]
    outline = rim[:6] + [Vector((-.216, .088, .9)), Vector((-.216, -.088, .9))] + rim[6:]
    for indices, tone in [((0, 1, 2, 11), .89), ((11, 2, 3, 10), 1.13),
                          ((10, 3, 4, 9), .97), ((9, 4, 5, 6, 7, 8), 1.19)]:
        points = [outline[i] for i in indices]
        face(wood, points, [(p.y, p.x) for p in points], mul(OAK, tone), UP)
    face(wood, [p - UP * .023 for p in outline[5:9]], [(0, 0)] * 4, IRON, UP)
    loft(shadow, [rings[0], rings[3], rings[-1]], lambda i, j: (0, 0), cap_end=True)
    for v in shadow.verts:
        if v.co.z < .1:
            v.co.z = 0


def hardware(metal):
    def pipe(points, r, sides, color, cap=False):
        faces = tube(metal, [Vector(p) for p in points], r, sides, cap_end=cap,
                     hint=Vector((0, 1, 0)))
        _kit.paint(metal, color, faces)
        return faces

    shoe = pipe([(-.261, 0, .875), (-.314, 0, .985), (-.314, 0, 1.05)],
                [.045, .048, .048], 6, mul(TIN, .72), True)
    _kit.paint(metal, mul(IRON, .36), shoe[-1:])
    pipe([(.326, 0, .268), (.356, 0, .268), (.356, 0, .218)], .013, 5, BRASS, True)
    pipe([(.351, 0, .265), (.351, 0, .311)], .009, 4, BRASS)
    pipe([(.351, -.033, .309), (.351, .033, .309)], .01, 4, BRASS, True)


def jug(tin):
    # Hang the little measure by its bail on a diagonal stave, clear of
    # the spigot. Draw the lip out to form the pour.
    out = radial(-pi / 4)
    center = out * .425
    rings = [[center + UP * z + radial(j * tau / 6 - pi / 4) *
              (r + (.019 if j == 0 and z > .62 else 0)) for j in range(6)]
             for r, z in [(.052, .503), (.069, .65), (.056, .632)]]
    faces = loft(tin, rings, lambda i, j: (0, 0), True, True)
    _kit.paint(tin, TIN, faces)
    _kit.paint(tin, IRON, faces[-1:])
    path = [center + UP * .633 + UP.cross(out) * (.057 * sign) for sign in (-1, 1)]
    nail = out * .379 + UP * .734
    _kit.paint(tin, IRON, tube(tin, [path[0], nail, path[1]], .006, 3, hint=out))
    _kit.paint(tin, IRON, tube(tin, [nail - out * .04, nail + out * .012], .009, 3, cap_end=True))


def build():
    oak, brick, metal, tin, shadow = (_kit.new_bmesh() for _ in range(5))
    cask(oak, metal, brick, shadow)
    hardware(metal)
    jug(tin)
    parts = [part(oak, "Staves and head", _kit.timber(.185)),
             part(brick, "Stand", _kit.concrete()),
             part(metal, "Hoops, shoe and tap", _kit.coat(.43), 58),
             part(tin, "Dipping jug", _kit.coat(.56), 74)]
    return _kit.Model("water-butt", SIZE, 300, parts, shadow, .012, ground=True, cull=False)
