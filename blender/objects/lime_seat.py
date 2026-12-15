"""The dressed ring around the lime. Every other arris is a mortar joint."""

from math import cos, sin, tau
from random import Random

from . import _kit
from ._garden import UP, radial, strip
from ._kit import linear, mul
from ._square import facet, turned
from .market_cross import box_uv

SIZE = (4.8, 0.45, 4.8)
SIDES = 32
WALL = 2.392  # At the middle of a flat the radius is still 2.38048.
SOIL = 0.422
BED = 2.08
JOINT = linear("#756e60")
STONE = linear("#b2aa99")


def masonry():
    rng = Random(211)
    bm = _kit.new_bmesh()
    # The two block courses, the bed joint and the shaded, slightly
    # projecting underside of the cap share their boundary polygons.
    profile = [(WALL, 0), (WALL, 0.157), (WALL, 0.168), (WALL, 0.331),
               (2.4, 0.346), (2.4, 0.436), (2.389, SIZE[1]), (BED, SIZE[1]), (BED, SOIL)]
    sections = []
    for j in range(SIDES):
        direction = radial(tau * j / SIDES)
        section = [direction * r + UP * z for r, z in profile]
        section[5].z += 0.004 * sin(j * 1.4)
        sections.append(section)

    for band, tone in enumerate((0.85, 0, 0.98, 0, 1.15, 1.4, 1.26, 0.91)):
        for j, left in enumerate(sections):
            right = sections[(j + 1) % SIDES]
            # Split just one end of the face to paint the joint in place.
            # Its ends lie on the edge, even across the eased coping.
            block = ((j + (band == 2)) % SIDES) // 2
            new = band >= 4 and block in (3, 12)
            wear = 0.09 * cos(block * 1.7) if band in (5, 6) else 0
            scale = 1.29 if new else 1 + 0.08 * sin(block * 4.5 + (band < 3) * band) + wear
            color = mul(STONE, tone * scale) if tone else JOINT
            a, b = left[band:band + 2]
            c, d = right[band:band + 2]
            if band in (0, 2, 4, 5, 6) and j % 2 == (band == 2):
                t = 0.027 if band < 4 else 0.019
                e, f = a.lerp(c, t), b.lerp(d, t)
                facet(bm, [a, e, f, b], [JOINT, mul(JOINT, 0.66)] * 2)
                a, b = e, f
            bottom = mul(color, rng.uniform(0.86, 0.96)) if band < 6 else color
            facet(bm, [a, c, d, b], [bottom, bottom, color, color])
    box_uv(bm)
    return _kit.Part(_kit.to_object(bm, "block and coping", False), _kit.concrete())


def tree_bed():
    bm = _kit.new_bmesh()
    rng = Random(82)
    earth, bark = linear("#81684e"), linear("#62503f")
    center = UP * SOIL
    edge = [center + radial(j * tau / SIDES) * BED for j in range(SIDES)]
    tones = [mul(earth, rng.uniform(0.66, 0.95)) for _ in edge]
    for j, p in enumerate(edge):
        facet(bm, [center, edge[j - 1], p], [mul(earth, 1.12), tones[j - 1], tones[j]])
    for i, angle in enumerate((0.4, 2.4, 3.5, 5.1)):
        # Two sloping flanks narrow to a point where the root dives.
        out, across = radial(angle), UP.cross(radial(angle))
        last = None
        for run, width, height in ((0.14, 0.105, 0.028), (0.57, 0.073, 0.025),
                                   (0.95 + i * 0.08, 0.042, 0.017)):
            base = center + out * run + across * rng.uniform(-0.08, 0.08)
            row = [base + across * width, base + UP * height, base - across * width]
            if last:
                for k in range(2):
                    facet(bm, [last[k], last[k + 1], row[k + 1], row[k]],
                          [bark, mul(bark, 1.65), mul(bark, 1.5), bark])
            last = row
        tip = center + out * (run + 0.39)
        for k in range(2):
            facet(bm, [last[k], last[k + 1], tip], [bark] * 3)

    for angle in (0.63, 0.69, 2.04, 3.1, 3.16, 3.22, 5.35):
        base = center + radial(angle) * rng.uniform(1.83, 1.97)
        for j in range(4):
            out = radial(angle + 1.9 * j)
            p = base + out * 0.024
            tip = p + out * rng.uniform(0.059, 0.112) + UP * rng.uniform(0.022, 0.028)
            strip(bm, [p, p + UP.cross(out) * 0.035, tip],
                  [linear("#505329"), linear("#687031"), linear("#afb359")])
    return _kit.Part(_kit.to_object(bm, "earth and roots", False), _kit.coat(0.08))


def build():
    shadow = _kit.new_bmesh()
    turned(shadow, [(2.39, 0), (2.39, 0.45)], SIDES, [], closed=True)
    return _kit.Model("lime-seat", SIZE, 800, [masonry(), tree_bed()], shadow,
                      ao_distance=0.18, ground=True, cull=False)
