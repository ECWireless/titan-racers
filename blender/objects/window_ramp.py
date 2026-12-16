"""Workshop door and four borrowed boards up to the front room window."""

import math
import random

from mathutils import Vector

from . import _crates, _hall, _kit, _play, _shapes
from ._crates import board, face
from ._hall import part
from ._scaffold import section, strip, surface
from ._store import crosspiece

SIZE = (7.0, 0.8, 2.6)
FOOT, JOINT, SILL = -3.5, -1.463, 3.5
SLOPE = SIZE[1] / SIZE[0]
SCALE = math.hypot(1, SLOPE)
LEAF = 0.045 * SCALE
STEEL_BLUE = _kit.linear("#455f78")
BARE = _kit.linear("#b5a589")
PALE = _kit.linear("#dab984")
DARK = _hall.SHADOW
# Blender Y runs from the driver's right to left. Cut the end of each
# tongue-and-groove board to the shoulder of the plank it meets.
PLANKS = [
    (-0.65, -0.36, JOINT, 0.045, "#896747"),
    (-0.36, 0.00, JOINT - 0.018, 0.032, "#e0bf8e"),
    (0.00, 0.27, JOINT + 0.021, 0.038, "#7e8b73"),
    (0.27, 0.65, JOINT, 0.042, "#a29c91"),
]


def top(x):
    return (x - FOOT) * SLOPE


def grain(bm, rng, a, b, lo, hi, base, worn, long=False, fleck=False):
    """Split the riding face itself. Scrubbed paint breaks up into several
    short streaks on the door. Longer grain curls around a knot on the run.
    """
    offset = rng.uniform(0, 8)
    width = hi - lo
    y = lo + width * rng.uniform(0.30, 0.70)
    if long:
        knot = rng.uniform(a + 0.48, b - 0.62)
        if lo == 0:
            knot = a + 0.72
        stops = [a, knot - 0.43, knot - 0.082, knot, knot + 0.062, knot + 0.52, b]
    else:
        stops = [a] + [a + (b - a) * (i + rng.uniform(-0.4, 0.4)) / 5 for i in range(1, 5)] + [b]
    uv, tint = _kit.layers(bm)
    for i, x in enumerate(stops):
        if long:
            center = y + width * [0.08, 0.014, 0, -0.012, 0.003, 0.016, -0.07][i]
            r = [0.003, 0.009, 0.015, 0.025, 0.019, 0.004, 0.009][i]
            strength = [0.25, 0.48, 0.6, 1, 0.78, 0.12, 0.24][i]
        else:
            center = y + width * rng.uniform(-0.061, 0.061)
            r = width * rng.uniform(0.02, 0.135) if i % 2 else 0.002
            strength = rng.uniform(0.38, 0.97) if i % 2 else rng.uniform(0.01, 0.42)
            if (i < 3) == (y < 0) and abs(y) > 0.32:
                strength *= 0.12
        row = [lo, center - r, center + r, hi]
        tones = [base, worn, _kit.mul(base, 0.91)]
        if fleck:
            row.insert(1, center - r - (0.002 if i % 2 else 0.008))
            tones.insert(1, worn)
        if i:
            for j, tone in enumerate(tones):
                points = [(last, prev[j]), (last, prev[j + 1]), (x, row[j + 1]), (x, row[j])]
                f = surface(bm, top, points, tone)
                for loop in f.loops:
                    u, v = loop[uv].uv
                    loop[uv].uv = (u * SCALE + offset, v)
                    k = fade if abs(u - last) < 0.0001 else strength
                    if fleck and j == 1:
                        loop[tint] = (*_kit.mix(base, worn, 0.2 * k), 1)
                    elif j == (2 if fleck else 1):
                        loop[tint] = (*_kit.mix(base, worn, k), 1)
                    elif abs(v - lo) > 0.0001 and abs(v - hi) > 0.0001:
                        loop[tint] = (*_kit.mix(tone, worn, k * 0.39), 1)
        last, prev, fade = x, row, strength


def latch(bm, lo, hi):
    # A protected rectangle of paint where the latch plate used to be,
    # then a worn lip and a blind, 28 mm bore. Nothing above the door.
    x, y = -2.32, -0.675
    a, b = x - 0.096, x + 0.096
    for c, d in [(lo, y - 0.034), (y + 0.034, hi)]:
        strip(bm, top, a, b, c, d, STEEL_BLUE)
    outer = [(x + 0.096 * i, y + 0.034 * j) for i, j in
             [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]]
    for radius, depth, color in [(0.020, 0, _kit.STEEL), (0.014, 0.002, BARE)]:
        inner = [(x + radius * math.cos(i * math.pi / 4), y + radius * math.sin(i * math.pi / 4))
                 for i in range(8)]
        for i in range(8):
            uv = [outer[i - 1], outer[i], inner[i], inner[i - 1]]
            face(bm, [(u, v, top(u) - d) for (u, v), d in zip(uv, (0, 0, depth, depth))],
                 uv, color, _hall.UP)
        outer = inner
    surface(bm, top, outer, _kit.linear("#201b17"), -0.002)
    return a, b


def door(wood, shadow, rng):
    heel = FOOT + LEAF / SLOPE
    edges = [-0.75, -0.55, -0.36, -0.18, 0, 0.135, 0.27, 0.43, 0.59, 0.75]
    for i, (lo, hi) in enumerate(zip(edges, edges[1:])):
        end = next((x for c, d, x, _, _ in PLANKS if c <= (lo + hi) / 2 <= d), JOINT)
        base = _kit.mul(STEEL_BLUE, rng.uniform(0.79, 1.16))
        worn = BARE
        if i == 7:
            base, worn = _kit.linear("#b8a686"), _hall.PALE
        elif i in (2, 5, 6):
            base = _kit.mix(base, _kit.SILVER, 0.19)
        edge = hi - 0.004 if hi < 0.75 else hi
        start = FOOT
        if i in (1, 3, 5, 6, 8):
            # The protected edge beside the tongue still holds blue paint.
            strip(wood, top, FOOT, end, lo, lo + 0.013, _kit.mul(STEEL_BLUE, 0.73))
            lo += 0.013
        if i == 0:
            a, start = latch(wood, lo, edge)
            strip(wood, top, FOOT, a, lo, edge, base)
        grain(wood, rng, start, end, lo, edge, base, worn, fleck=i in (1, 3, 6, 8))
        if edge < hi:
            strip(wood, top, FOOT, end, edge, hi, _kit.mul(_kit.STEEL, 0.48))
        section(wood, [(FOOT, 0), (heel, 0), (end, top(end) - LEAF), (end, top(end))],
                edges[i], hi, _kit.mul(base, 0.76), skip=(0, 3))
    # Two ledges and the diagonal between them are on the underside.
    for a, b in [(-2.80, -2.67), (-1.81, -1.68)]:
        crosspiece(wood, [(x, top(x) - LEAF - d) for x, d in
                   [(a, 0.033), (b, 0.033), (b, 0), (a, 0)]],
                   -0.738, 0.738, _kit.weathered(0.68, 0.86), skip=(2,))
    first = len(wood.verts)
    section(wood, [(-2.67, top(-2.67) - LEAF - 0.029), (-1.81, top(-1.81) - LEAF - 0.029),
                   (-1.81, top(-1.81) - LEAF), (-2.67, top(-2.67) - LEAF)],
            -0.089, 0.089, _kit.weathered(0.54), skip=(1, 2, 3))
    for v in list(wood.verts)[first:]:
        v.co.y += (v.co.x + 2.24) * 1.42
    section(shadow, [(FOOT, 0), (heel, 0), (JOINT, top(JOINT) - LEAF), (JOINT, top(JOINT))],
            -0.75, 0.75, DARK, skip=(0,))


def planks(wood, shadow, rng):
    for lo, hi, a, thickness, color in PLANKS:
        base = _kit.linear(color)
        worn = BARE if lo == 0 else _kit.mul(base, 0.48)
        depth = thickness * SCALE
        section(wood, [(a, top(a) - depth), (SILL, top(SILL) - depth),
                       (SILL, top(SILL)), (a, top(a))], lo, hi, _kit.mul(base, 0.78), skip=(2,))
        edge = hi - 0.005 if hi < 0.65 else hi
        strip(wood, top, a, a + 0.006, lo, hi, DARK)
        if edge < hi:
            strip(wood, top, a + 0.006, SILL, edge, hi, DARK)
        grain(wood, rng, a + 0.006, SILL, lo, edge, base, worn, long=True)
    section(shadow, [(JOINT, top(JOINT) - LEAF), (SILL, top(SILL) - LEAF),
                     (SILL, top(SILL)), (JOINT, top(JOINT))], -0.65, 0.65, DARK)


def packing(wood, a, b, reach, base, color):
    # A board planed to the slope, with thin slips under the lighter planks.
    crosspiece(wood, [(a, base), (b, base), (b, top(b) - LEAF), (a, top(a) - LEAF)],
               -reach, reach, color)
    for lo, hi, start, thickness, _ in PLANKS:
        if thickness == 0.045 or lo >= reach or hi <= -reach:
            continue
        x = max(a, start)
        depth = thickness * SCALE
        crosspiece(wood, [(x, top(x) - LEAF), (b, top(b) - LEAF),
                          (b, top(b) - depth), (x, top(x) - depth)],
                   max(lo, -reach), min(hi, reach), _kit.weathered(0.38), skip=(0, 2))


def crates(wood, shadow, rng, a, b, height, levels):
    # The short rails have a hand hole. The long ones sit just behind
    # the corner posts. Close the slots with the shadow of the empty box.
    def tone():
        return _kit.weathered(rng.uniform(0.21, 0.8), rng.uniform(0.72, 1.15))

    for level in range(levels):
        low, high = level * height, (level + 1) * height
        for side in (-1, 1):
            c, d = sorted((side * 0.004, side * 0.6))
            post = rng.uniform(0.032, 0.039)
            for x in (a, b - post):
                for y in (c, d - post):
                    board(wood, (x, y, low), (x + post, y + post, high), 2, tone(), skip="-z +z")
            board(wood, (a + 0.024, c + 0.024, low), (b - 0.024, d - 0.024, high),
                  1, DARK, skip="-z")
            split = low + height * rng.uniform(0.29, 0.34)
            rows = [(low, split), (split + 0.019, high - 0.132), (high - 0.108, high - 0.004)]
            if levels == 1:
                rows = [(low, low + 0.059), (low + 0.076, high - 0.003)]
            for i, (base, rim) in enumerate(rows):
                for x, skip in [(a + 0.006, "+x"), (b - 0.024, "-x")]:
                    board(wood, (x, c + post, base), (x + 0.018, d - post, rim), 1,
                          tone(), top=_crates.RIM_WOOD, skip="-y +y " + skip + (" -z" if base == 0 else ""))
                y, back = sorted((side * 0.593, side * 0.576))
                color = tone()
                spans = [(a + post, b - post, base, rim)]
                if i == len(rows) - 1:
                    mid = (a + b) / 2
                    spans = [(a + post, mid - 0.066, base, rim), (mid + 0.066, b - post, base, rim),
                             (mid - 0.066, mid + 0.066, base, base + 0.017),
                             (mid - 0.066, mid + 0.066, rim - 0.024, rim)]
                    for sign in (-1, 1):
                        x = mid + sign * 0.066
                        points = [(x, u, v) for u, v in [(y, base + 0.017), (back, base + 0.017),
                                                         (back, rim - 0.024), (y, rim - 0.024)]]
                        face(wood, points, [(u, v) for _, u, v in points], _kit.mul(color, 0.56),
                             Vector((-sign, 0, 0)))
                for left, right, bottom, upper in spans:
                    board(wood, (left, y, bottom), (right, back, upper), 0, color,
                          top=_crates.RIM_WOOD, skip="-x +x " + ("-y" if side > 0 else "+y")
                          + (" -z" if bottom == 0 else ""))
                for x in (a + post + 0.018, b - post - 0.018):
                    z = (base + rim) / 2
                    _hall.elevation(wood, side, 0.594, [(x + u, z + v, 0) for u, v in
                                    [(-0.006, 0), (0, -0.006), (0.006, 0), (0, 0.006)]], _kit.STEEL)
    packing(wood, a, b, 0.597, levels * height, PALE)
    board(shadow, (a, -0.6, 0), (b, 0.6, top(a) - LEAF), 1, DARK, skip="-z")


def blocks(concrete, wood, shadow):
    # Two dry courses laid across one another. Ease the arrises so the
    # joints still read where the stack is in shade.
    for a, b, c, d, z, k in [(0, 0.222, -0.25, 0.25, 0, 0.82), (0.228, 0.45, -0.25, 0.25, 0, 1.03),
                              (0.004, 0.446, -0.248, -0.003, 0.16, 1.12),
                              (0.004, 0.446, 0.003, 0.248, 0.16, 0.9)]:
        rings = [[(a + e, c + e, z + h), (b - e, c + e, z + h),
                  (b - e, d - e, z + h), (a + e, d - e, z + h)]
                 for e, h in [(0.006, 0), (0, 0.006), (0, 0.154), (0.006, 0.16)]]
        faces = _shapes.loft(concrete, rings, lambda i, j: (0, 0), cap_start=z > 0, cap_end=True)
        _kit.paint(concrete, _kit.mul(_kit.CONCRETE_GREY, k), faces)
        uv, _ = _kit.layers(concrete)
        for i, f in enumerate(faces[:12]):
            for loop in f.loops:
                x, y, h = loop.vert.co
                loop[uv].uv = (x if i % 2 == 0 else y, h)
    packing(wood, 0.01, 0.44, 0.246, 0.32, _kit.weathered(0.24, 1.16))
    board(shadow, (0, -0.25, 0), (0.45, 0.25, 0.37), 1, DARK, skip="-z")


def trestle(wood, metal, shadow):
    a, b, reach = 1.47, 1.72, 1.30
    shoulder = 0.422
    for bm in (wood, shadow):
        for side in (-1, 1):
            c, d = sorted((side * 1.155, side * 1.278))
            board(bm, (a + 0.026, c, 0), (b - 0.026, d, shoulder), 2,
                  _kit.weathered(0.45, 0.87), skip="-z +z")
        board(bm, (a + 0.026, -reach, shoulder), (b - 0.026, reach, 0.479), 1, _kit.weathered(0.62), skip="+z")
    packing(wood, a, b, reach, 0.479, _kit.weathered(0.31))
    for sign in (-1, 1):
        x = 1.595 + sign * 0.111
        board(wood, (x - 0.012, -1.284, 0.072), (x + 0.012, 1.284, 0.164), 1,
              _kit.weathered(0.72) if sign == 1 else PALE)
        for side in (-1, 1):
            _play.beam(wood, (x, side * 1.217, 0.212), (x, side * 0.696, 0.443),
                       0.024, 0.075, _kit.weathered(0.34, 0.86))
            for y, h in [(1.217, 0.118), (1.184, 0.227), (0.733, 0.431)]:
                points = [(x + sign * 0.013, side * y + 0.015 * math.cos(j * math.pi / 3),
                           h + 0.015 * math.sin(j * math.pi / 3)) for j in range(6)]
                face(metal, points, [(0, 0)] * 6, _kit.STEEL, Vector((sign, 0, 0)))
    board(shadow, (a, -reach, 0.479), (b, reach, 0.54), 1, DARK)
    board(shadow, (a, -1.284, 0.072), (b, 1.284, 0.164), 1, DARK)


def build():
    rng = random.Random(8847)
    wood, concrete, metal, shadow = (_kit.new_bmesh() for _ in range(4))
    door(wood, shadow, rng)
    planks(wood, shadow, rng)
    crates(wood, shadow, rng, -1.61, -1.21, 0.151, 1)
    blocks(concrete, wood, shadow)
    trestle(wood, metal, shadow)
    crates(wood, shadow, rng, 2.94, 3.39, 0.332, 2)
    parts = [part(wood, "Workshop door, odd planks and orchard boxes"),
             part(concrete, "Dry concrete blocks", _kit.concrete()),
             part(metal, "Trestle bolts", _kit.coat(0.36))]
    return _kit.Model("window-ramp", SIZE, 1800, parts, shadow, 0.048, ground=True, cull=False)
