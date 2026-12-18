"""Six fielded panels and the brass furniture of the front door, hinged left."""

from math import cos, pi, sin

from mathutils import Vector

from . import _kit
from ._crates import board
from ._hall import part
from ._kitchen import IVORY, field, rectangle, satin
from ._kit import linear, mul
from ._shapes import tube

SIZE = (0.9, 2.1, 0.06)
FACE = 0.0106
BRASS = linear("#b7a476")
HAND = linear("#ebd49c")
PATINA = linear("#796e56")
WEAR = linear("#b5a589")


def panel(paint, a, b, low, high):
    # A sunken quirk between the narrow sticking and the broad bevel
    # of the raised field. Light catches the opposing shoulders.
    outer = rectangle(a, b, low, high, FACE)
    for inset, depth, tones in [(0.012, 0.016, (0.6, 1.12, 0.7, 0.48)),
                                (0.042, 0.006, (0.95, 0.64, 0.88, 1.09))]:
        inner = rectangle(a + inset, b - inset, low + inset, high - inset, FACE + depth)
        for i, k in enumerate(tones):
            field(paint, [outer[i - 1], outer[i], inner[i], inner[i - 1]], mul(IVORY, k))
        outer = inner
    field(paint, outer, mul(IVORY, 0.93), True)


def leaf(wood, paint):
    def member(a, b, low, high, vertical=False):
        # A paler pass of the brush along one edge of each board.
        f = field(wood, rectangle(a, b, low, high, FACE), IVORY, vertical)
        _, tint = _kit.layers(wood)
        for loop in f.loops:
            x, y, z = loop.vert.co
            if (x < (a + b) / 2 if vertical else z > (low + high) / 2):
                loop[tint] = (*mul(IVORY, 1.085), 1)

    # Leave room in the rebate for the low hinge. The weather strip
    # and toe marks stay flush with the 20 mm limit.
    field(paint, rectangle(-0.45, -0.434, 0, 2.1, 0.028), _kit.STEEL)
    board(paint, (-0.434, FACE, 0), (-0.317, 0.028, 2.1), 2, IVORY, skip="+x -y +y -z +z")
    for a, b in [(-0.434, -0.317), (-0.055, 0.055), (0.317, 0.45)]:
        member(a, b, 0.056, 2.1, True)
    for a, b in [(-0.317, -0.055), (0.055, 0.317)]:
        for low, high in [(0.056, 0.237), (0.866, 1.109), (1.711, 1.812), (1.977, 2.1)]:
            member(a, b, low, high)
        for low, high in [(0.237, 0.866), (1.109, 1.711), (1.812, 1.977)]:
            panel(paint, a, b, low, high)
    field(paint, rectangle(-0.434, 0.45, 0, 0.045, FACE), _kit.STEEL)
    field(paint, rectangle(-0.434, 0.45, 0.045, 0.056, FACE), linear("#627883"))
    for x in (-0.35, 0, 0.35):
        field(paint, [(x + u, 0.01, 0.025 + v) for u, v in
                      [(-0.006, 0), (0, -0.006), (0.006, 0), (0, 0.006)]], BRASS)
    for x, z, w, h in [(0.068, 0.111, 0.103, 0.019), (0.094, 0.125, 0.079, 0.014),
                       (0.205, 0.092, 0.055, -0.005), (-0.16, 0.086, 0.066, 0.012),
                       (0.446, 0.787, -0.015, 0.399), (0.341, 0.975, -0.014, 0.121),
                       (0.368, 1.086, 0.052, 0.013)]:
        y = 0.01 if z < 0.4 else FACE - 0.001
        spread = 0.061 if h > 0.1 else 0.008
        field(paint, [(x, y, z), (x + w, y, z + h),
                      (x + w * 0.38, y, z + h * 0.38 + spread)], WEAR)


def chain(metal):
    field(metal, rectangle(0.311, 0.419, 1.318, 1.35, 0.006), BRASS)
    field(metal, rectangle(0.32, 0.412, 1.329, 1.34, 0.004), _kit.STEEL)
    field(metal, rectangle(0.427, 0.449, 1.305, 1.356, 0.005), PATINA)
    # Alternate open and edge-on links on a hanging arc.
    for i in range(9):
        angle = pi * i / 8
        x, z = 0.392 + 0.046 * cos(angle), 1.334 - 0.049 * sin(angle)

        def link(length, width):
            return [(x - u * sin(angle) + v * cos(angle), -0.001 + i * 0.0003,
                     z - u * cos(angle) - v * sin(angle))
                    for u, v in [(-length, 0), (0, width), (length, 0), (0, -width)]]

        if i % 2 == 0:
            field(metal, link(0.015, 0.003), PATINA)
        else:
            outer, inner = link(0.014, 0.007), link(0.009, 0.003)
            for j in range(4):
                field(metal, [outer[j - 1], outer[j], inner[j], inner[j - 1]], BRASS if j % 2 else HAND)


def furniture(metal):
    def rod(start, end, radius, color, sides=5, cap=False, start_cap=False):
        faces = tube(metal, [Vector(start), Vector(end)], radius, sides, cap_start=start_cap, cap_end=cap)
        _kit.paint(metal, color, faces)

    for h in (0.225, 1.034, 1.875):
        rod((-0.442, 0.018, h), (-0.442, 0.018, h + 0.104), 0.008, BRASS, 4)

    # Backplate, sprung cover, polished lifting edge and hinge barrel.
    field(metal, rectangle(-0.158, 0.158, 0.939, 1.038, 0.007), PATINA)
    board(metal, (-0.143, -0.004, 0.951), (0.143, 0.008, 1.023), 0, BRASS, skip="+y")
    field(metal, rectangle(-0.143, 0.143, 0.951, 0.959, -0.005), HAND)
    rod((-0.148, -0.004, 1.024), (0.148, -0.004, 1.024), 0.007, HAND)

    # Latch case, keep and oval thumb turn.
    board(metal, (0.333, -0.011, 1.014), (0.419, FACE, 1.086), 0, PATINA, skip="+y")
    board(metal, (0.424, -0.009, 1.015), (0.45, FACE, 1.085), 0, BRASS, skip="+y +x")
    path = [Vector((0.374, y, 1.05)) for y in (-0.011, -0.024, -0.03)]
    faces = tube(metal, path, [0.01, 0.026, 0.021], 5, cap_end=True)
    for v in {v for f in faces for v in f.verts}:
        v.co.z = 1.05 + (v.co.z - 1.05) * 0.52
    _kit.paint(metal, BRASS, faces)
    _kit.paint(metal, HAND, faces[5:])
    field(metal, rectangle(0.341, 0.35, 1.068, 1.078, -0.012), HAND)
    chain(metal)

    for h in (0.45, 1.922):
        field(metal, rectangle(0.33, 0.449, h - 0.024, h + 0.024, 0.007), PATINA)
        rod((0.339, -0.004, h), (0.45, -0.004, h), 0.009, BRASS, 4, start_cap=True)
        for x in (0.344, 0.394, 0.432):
            field(metal, rectangle(x, x + 0.016, h - 0.016, h + 0.016, -0.014), HAND)
        rod((0.379, -0.005, h), (0.379, -0.022, h - 0.027), [0.005, 0.009], HAND, 4, cap=True)


def build():
    wood, paint, metal, shadow = (_kit.new_bmesh() for _ in range(4))
    board(shadow, (-0.45, FACE, 0), (0.45, 0.03, 2.1), 2, IVORY)
    leaf(wood, paint)
    furniture(metal)
    parts = [part(wood, "Painted stiles and rails", _kit.timber(10)),
             satin(paint, "Fielded panels and weather strip"),
             part(metal, "Old brass", _kit.coat(0.74), 76)]
    return _kit.Model("front-door-inside", SIZE, 340, parts, shadow, 0.008)
