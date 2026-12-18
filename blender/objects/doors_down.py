"""Four discarded doors falling north from the pickets to the end lawn."""

import math

from . import _kit
from ._end_yard import ASH, PINE, SHADOW, case, rails, ramp, tire_marks, wedge
from ._kit import linear, mix, mul
from ._scaffold import section, strip, surface

SIZE = (1.60, 1, 3.45)
FOOT, HEAD = -1.725, 1.725
BLUE = linear("#7995a9")
SAGE = linear("#aabca1")
CREAM = linear("#e2d9c2")
BRASS = linear("#c6b17e")


def line(x):
    return (x - FOOT) / 3.45


def panel(wood, a, b, c, d, tone):
    # Shallow fielded panel. The darker quirk and the light bevel are
    # painted into the riding face, with only 3 mm of real relief.
    outer = [(a, c), (b, c), (b, d), (a, d)]
    inner = [(a + .032, c + .03), (b - .032, c + .03),
             (b - .032, d - .03), (a + .032, d - .03)]
    _, tint = _kit.layers(wood)
    for i, k in enumerate((.59, .92, 1.24, .66)):
        f = surface(wood, line, [outer[i - 1], outer[i], inner[i], inner[i - 1]],
                    mul(tone, k), -.003)
        for loop in f.loops:
            x, y, _ = loop.vert.co
            if a + .015 < x < b - .015 and c + .015 < y < d - .015:
                loop.vert.co.z -= .003
            else:
                loop[tint] = (*mul(tone, .42), 1)
    strip(wood, line, a + .032, b - .032, c + .03, d - .03, mul(tone, .92), -.006)


def paneled(wood, a, b, l, r, tone, six):
    pairs = [(a + .15, a + .73), (a + .88, b - .107)]
    if six:
        pairs = [(a + .143, a + .68), (a + .81, a + 1.26), (a + 1.35, b - .094)]
    start = a + .029 if a == FOOT else a
    for x, u in pairs:
        strip(wood, line, start, x, l, r, tone, -.003)
        for c, d in [(l, l + .108), (l + .358, r - .358), (r - .108, r)]:
            strip(wood, line, x, u, c, d, mul(tone, .97), -.003)
        start = u
        for c, d in [(l + .108, l + .358), (r - .358, r - .108)]:
            panel(wood, x, u, c, d, tone)
    strip(wood, line, start, b, l, r, tone, -.003)


def nail(metal, x, y):
    surface(metal, line, [(x + u, y + v) for u, v in
            [(-.009, 0), (0, -.009), (.009, 0), (0, .009)]], _kit.STEEL, -.001)


def kitchen(wood, metal):
    for y in (.112, .445):
        panel(wood, .146, .618, y, y + .24, BLUE)
    # A patch fitted in the glazing rebate. Lay the grain across the door.
    for i in range(4):
        a = .735 + i * .219
        f = strip(wood, line, a, a + .213, .092, .708,
                  mul(PINE, (.9, 1.12, .79, .98)[i]), -.004)
        uv, _ = _kit.layers(wood)
        for loop in f.loops:
            loop[uv].uv = tuple(reversed(loop[uv].uv))
        for y in (.119, .681):
            nail(metal, a + .092, y)


def plank(wood, metal):
    for i in range(6):
        y = -.796 + .132 * i
        strip(wood, line, FOOT + .029, -.012, y, y + .126,
              mul(ASH, (.88, .69, 1.11, .81, .99, .79)[i]), -.0057)
    # The ledges and the diagonal lie flush in the wheel path.
    for a in (-1.46, -.319):
        strip(wood, line, a, a + .134, -.771, -.032, PINE, -.003)
        for y in (-.71, -.088):
            nail(metal, a + .067, y)
    surface(wood, line, [(-1.326, -.768), (-.319, -.174), (-.319, -.034),
            (-1.326, -.628)], mul(PINE, .85), -.003)


def build():
    wood, metal, shadow = (_kit.new_bmesh() for _ in range(3))
    depth = rails(wood, FOOT, HEAD, .55)
    for a, b, l, r, tone in [(0, HEAD, -.8, 0, SAGE), (FOOT, 0, -.8, 0, SHADOW),
                             (FOOT, 0, 0, .8, CREAM), (0, HEAD, 0, .8, BLUE)]:
        start = a if a == 0 else a + .029
        if tone in (BLUE, SHADOW):
            strip(wood, line, start, b, l, r, tone, -.008)
        recess = .003 if tone in (SAGE, CREAM) else .008
        if a == FOOT:
            strip(wood, line, a, start, l, r, ASH, -recess)
            for v in list(wood.verts)[-4:]:
                v.co.z = max(0, v.co.z)
            profile = [(start, line(start) - recess), (a + 3.45 * (depth * .82 + .004), .004),
                       (b, line(b) - depth * .82), (b, line(b) - recess)]
        else:
            profile = [(a, line(a) - depth * .82), (b, 1 - depth / 2),
                       (b, 1 - recess), (a, .5 - recess)]
        section(wood, profile, l + .001, r - .001, mul(tone, .78),
                skip=(0, 3) if a == FOOT else (2,))
        edge = l if l < 0 else r
        sign = 1 if l < 0 else -1
        for x in (a + .225, b - .304):
            strip(wood, line, x, x + .098, edge, edge + sign * .039, SHADOW, -.002)
            for u in (x + .018, x + .077):
                nail(metal, u, edge + sign * .019)
        if tone != SHADOW:
            # Scalloped paint loss on the hinge stile and bottom rail.
            for x, y, length in [(a + .43, edge + sign * .016, .32),
                                 (b - .52, edge + sign * .039, .173),
                                 (a + .052, l + .34, .071)]:
                points = [(x + length * u, y + sign * v) for u, v in
                          [(0, 0), (.24, -.009), (.97, .002), (.56, .014),
                           (.63, .024), (.25, .031), (.32, .015)]]
                surface(wood, line, points, mix(ASH, PINE, .48), -.0014)
    paneled(wood, 0, HEAD, -.8, 0, SAGE, False)
    paneled(wood, FOOT, 0, 0, .8, CREAM, True)
    plank(wood, metal)
    kitchen(wood, metal)
    strip(wood, line, FOOT + .03, HEAD, -.005, .005, SHADOW, -.001)
    strip(wood, line, -.006, .006, -.8, .8, SHADOW, -.0017)
    strip(metal, line, -.984, -.774, .026, .087, BRASS, -.0018)
    surface(metal, line, [(-.846 + .022 * math.cos(i * math.pi / 4),
            .056 + .022 * math.sin(i * math.pi / 4)) for i in range(8)], SHADOW, -.001)
    for x in (-.963, -.796):
        nail(metal, x, .056)
    tire_marks(wood, line, FOOT, HEAD, linear("#96958d"))
    case(wood, shadow, 1.275, 1.675, .756, 2)
    wedge(wood, lambda x: line(x) - depth, 1.292, 1.61, .6, .756)
    section(shadow, [(FOOT, 0), (FOOT + depth * 3.45, 0), (HEAD, 1 - depth),
                     (HEAD, 1)], -.8, .8, ASH, skip=(0,))
    return ramp("doors-down", SIZE, 560, wood, metal, shadow, False)
