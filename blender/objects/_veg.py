"""Kitchen plots. The +X end faces the path, +Y is north."""

from math import exp
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP, radial
from ._hall import elevation, part
from ._kit import linear, mix, mul
from ._square import facet

END, SIDE, RIM = 2.65, 0.6, 0.3
THICK = 0.055
SOIL = 0.267
EARTH = linear("#524940")
AGED = linear("#b6aa97")
FRESH = linear("#e1caa7")
STEEL = linear("#586364")


def box(wood, detail, repair, rng):
    a, b = END - THICK, SIDE - THICK
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * a, sy * b
            u, v = sx * END, sy * SIDE
            board(wood, (min(x, u), min(y, v), 0), (max(x, u), max(y, v), rng.uniform(.311, .32)),
                  2, mul(AGED, rng.uniform(.78, .97)), skip="-z")

    for i, (end, sign) in enumerate([(True, 1), (False, -1), (False, 1), (True, -1)]):
        reach, half = (END, b) if end else (SIDE, a)
        normal = Vector((sign, 0, 0) if end else (0, sign, 0))
        along = Vector((0, 1, 0) if end else (1, 0, 0))
        # The narrow dark joint between the two courses, and a planed arris.
        tones = [FRESH if (i, j) == repair else mul(AGED, rng.uniform(.72, 1.08))
                 for j in range(2)]
        for lo, hi, color in [(0, .147, tones[0]), (.147, .153, mul(AGED, .24)),
                              (.153, .295, tones[1])]:
            elevation(wood, sign, reach, [(-half, lo, 0), (half, lo, 0),
                      (half, hi, 0), (-half, hi, 0)], color, end=end)
        for d, h, depth, top, color in [(0, .295, .005, RIM, mul(tones[1], 1.4)),
                                       (.005, RIM, THICK, RIM, mul(tones[1], 1.15))]:
            points = [normal * (reach - r) + along * t + UP * z
                      for r, z, t in [(d, h, -half), (d, h, half), (depth, top, half), (depth, top, -half)]]
            face(wood, points, [(p.dot(along), p.dot(normal)) for p in points], color, UP)
        # Only the inside return above the hoed edge is exposed.
        elevation(detail, -sign, THICK - reach, [(-half, .24, 0), (half, .24, 0),
                  (half, RIM, 0), (-half, RIM, 0)], mul(tones[1], .65), end=end)
        if end and sign < 0:
            continue
        for s in ((-1, 1) if end else (1,)):
            for z in (.078, .224):
                x = (half - rng.uniform(.027, .043)) * s
                elevation(detail, sign, reach, [(x + u, z + v, -.0015) for u, v in
                          [(-.012, 0), (0, .012), (.012, 0), (0, -.012)]], STEEL, end=end)
        # A tapered knot in the grain of one of the boards.
        j = i % 2
        x = half - rng.uniform(.23, .74)
        z = (.08 if j == 0 else .212) + rng.uniform(-.037, .038)
        elevation(wood, sign, reach, [(x - .18, z - .003, -.0009), (x, z - .011, -.0009),
                  (x + .047, z + .003, -.0009), (x, z + .009, -.0009)],
                  mul(tones[j], .63), end=end)


def tilth(bm, detail, crop, rng):
    # Cross sections through the rake marks, closer together at the path.
    # The last handful along either board stands up or slumps into the cut.
    # Sample the slopes too. Smoothing across only peaks and troughs
    # would leave their normals all pointing straight up.
    if crop == "roots":
        lines = [(-.435, .28), (-.328, .248), (-.25, .27), (-.17, .284), (-.11, .271),
                 (-.052, .25), (.064, .283), (.157, .25), (.23, .283), (.297, .302),
                 (.363, .28), (.424, .254)]
    elif crop == "beans":
        lines = [(-.44, .248), (-.36, .285), (-.29, .273), (-.226, .25), (-.159, .264),
                 (-.09, .296), (0, .307), (.099, .295), (.149, .269), (.197, .249),
                 (.32, .282), (.418, .25)]
    else:
        lines = [(-.46, .251), (-.36, .286), (-.279, .273), (-.18, .249), (-.093, .271),
                 (0, .286), (.087, .273), (.18, .249), (.275, .27), (.36, .286), (.46, .251)]
    lines = [(-.545, .26), (-.51, .282), *lines, (.51, .282), (.545, .26)]
    _, tint = _kit.layers(bm)
    previous = []
    colors = {}
    # Place the samples between rosettes so the buried root doesn't
    # darken a whole strip of exposed earth in the vertex bake.
    east = 2.04 if crop in ("leaves", "cabbages") else 2.16
    shoulder = 2.41 if crop == "roots" else 2.465
    for x in (-2.595, -2.35, -.94, .33, 1.44, east, shoulder, 2.53, 2.595):
        section = []
        for y, level in lines:
            end = abs(x) == 2.595
            edge = abs(y) == .545
            px = x if end else x + rng.uniform(-.025, .025)
            py = y if edge else y + rng.uniform(-.015, .015)
            if end or edge:
                z = .3 if end and edge else rng.uniform(.292, .299)
                if (edge and (x == 2.53 or x < 0)) or x == -2.595:
                    z = .3
            elif abs(y) == .51 or x == 2.53:
                z = rng.uniform(.254, .308)
            else:
                z = level + rng.uniform(-.006, .006)
            v = bm.verts.new((px, py, z))
            section.append(v)
            color = mix(EARTH, linear("#706961"), max(0, z - .265) * 10)
            tone = min(1, .72 + (z - .25) * 9) * rng.uniform(.84, 1.13)
            if crop == "roots":
                # The last watering can emptied over the onions.
                tone *= 1 - .58 * exp(-((x - 2.18) / .38) ** 2 - ((y + .2) / .21) ** 2)
            colors[v] = mul(color, tone)
        if previous:
            for j in range(1, len(section)):
                f = bm.faces.new([previous[j - 1], section[j - 1], section[j], previous[j]])
                for loop in f.loops:
                    loop[tint] = (*colors[loop.vert], 1)
        previous = section

    if crop == "leaves":
        # Short broken straws resting on the two lettuce ridges.
        for _ in range(24):
            center = Vector((rng.uniform(.64, 2.49), rng.choice((-.36, 0)) + rng.uniform(-.065, .065), .285))
            along = radial(rng.uniform(-1.3, 1.3)) * rng.uniform(.034, .081)
            width = UP.cross(along).normalized() * .004
            a, b = center - along + UP * .005, center + along - UP * .018
            straw = mul(linear("#d4c699"), rng.uniform(.66, 1.14))
            facet(detail, [a - width, b - width, b + width, a + width], [straw] * 4)


def bed(crop, height, repair, plants, shadow, extras=(), *, cap=2000):
    wood, detail = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(822 + repair[0] * 2 + repair[1])
    box(wood, detail, repair, rng)
    earth = _kit.new_bmesh()
    tilth(earth, detail, crop, rng)
    board(shadow, (-END, -SIDE, 0), (END, SIDE, RIM), 0, AGED, skip="-z")
    parts = [part(wood, "Silvered boards"), part(detail, "Inside returns and fixings", _kit.coat(.09)),
             part(earth, "Raked soil", _kit.soil(), True),
             _kit.Part(_kit.to_object(plants, crop, 78), _kit.coat(.17), .68)]
    return _kit.Model("veg-bed-" + crop, (5.34, height, 1.24), cap, parts + list(extras),
                      shadow, .018, ground=True, cull=False)


def blade(bm, base, tip, wings, colors, *, crease=None, rib=None, back=False, fold=False):
    """A folded blade. Each wing runs from the base toward the tip.
    Wind the wings to face out from the rosette or trellis.
    Give a blade clear of its neighbors a second skin where needed.
    """
    _, tint = _kit.layers(bm)
    for reverse in (False, True) if back else (False,):
        b, t = bm.verts.new(base), bm.verts.new(tip)
        spine = bm.verts.new(crease) if crease is not None else None
        for i, wing in enumerate(wings):
            if fold and i:
                # Split the midrib normals while keeping each half smooth.
                b, t = bm.verts.new(base), bm.verts.new(tip)
            rim = [bm.verts.new(p) for p in wing]
            # Fan from the crease, or directly from the base on small leaves.
            chain = [b, *rim, t] if spine else [*rim, t]
            paint = colors if spine else colors[1:]
            for j in range(len(chain) - 1):
                corners = [spine or b, chain[j], chain[j + 1]]
                shades = [rib or colors[0], paint[j], paint[j + 1]]
                if bool(i) != reverse:
                    corners.reverse()
                    shades.reverse()
                f = bm.faces.new(corners)
                for loop, color in zip(f.loops, shades):
                    loop[tint] = (*color, 1)
