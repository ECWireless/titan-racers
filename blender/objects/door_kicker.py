"""Two salvaged paneled doors, wedged up over a row of apple boxes."""

import math
import random

from . import _crates, _hall, _kit
from ._hall import part
from ._scaffold import section, strip, surface

SIZE = (2.0, 0.5, 1.5)
SAGE = _kit.linear("#85977b")
BLUE = _kit.linear("#627d92")
EDGE = 0.75
LEAF = 0.04 * math.hypot(1, 0.25)


def line(x):
    return 0.25 * (x + 1)


def panel(bm, a, b, c, d, paint):
    # The bead catches the light on the approach. An eased field rises
    # again inside it, leaving only the narrow quirk at full depth.
    old = None
    for inset, depth, tone in [(0, 0, 1), (0.017, -0.012, 0.78),
                                (0.026, -0.012, 0.45), (0.052, -0.004, 1.14)]:
        rect = [(a + inset, c + inset), (b - inset, c + inset),
                (b - inset, d - inset), (a + inset, d - inset)]
        if old:
            for j in range(4):
                k = (j + 1) % 4
                uv = [old[j], old[k], rect[k], rect[j]]
                xyz = [(x, y, line(x) + z) for (x, y), z in zip(uv, (last, last, depth, depth))]
                _crates.face(bm, xyz, uv, _kit.mul(paint, tone), _hall.UP)
        old, last = rect, depth
    surface(bm, line, rect, paint, depth)


def door(leaf, metal, center, color, pair):
    c, d = center - 0.373, center + 0.373
    section(leaf, [(-1, 0), (-1 + LEAF / 0.25, 0), (1, 0.5 - LEAF), (1, 0.5)],
            c, d, _kit.mul(color, 0.71), skip=(0, 3))
    left, right = c + 0.109, d - 0.109
    strip(leaf, line, -1, 1, c, left, color)
    strip(leaf, line, -1, 1, right, d, _kit.mul(color, 0.94))
    mid = 0.06 if pair else -0.046
    for a, b in [(-1, -0.80), (mid - 0.076, mid + 0.076), (0.879, 1)]:
        f = strip(leaf, line, a, b, left, right, _kit.mul(color, 0.91))
        uv, _ = _kit.layers(leaf)
        for loop in f.loops:
            loop[uv].uv = tuple(reversed(loop[uv].uv))
    for a, b in [(-0.80, mid - 0.076), (mid + 0.076, 0.879)]:
        if pair:
            strip(leaf, line, a, b, center - 0.032, center + 0.032, color)
            panel(leaf, a, b, left, center - 0.032, color)
            panel(leaf, a, b, center + 0.032, right, _kit.mul(color, 1.18 if a < 0 else 0.96))
        else:
            panel(leaf, a, b, left, right, _kit.mul(color, 1.17 if a < 0 else 0.98))
    # The darker paint protected by the old backplate and the two bores.
    y = c + 0.054 if pair else d - 0.054
    strip(leaf, line, mid - 0.084, mid + 0.071, y - 0.021, y + 0.021, _kit.mul(color, 0.6), 0.001)
    for x, r in [(mid + 0.038, 0.015), (mid - 0.04, 0.011)]:
        surface(metal, line, [(x + r * math.cos(i * math.pi / 4), y + r * math.sin(i * math.pi / 4))
                              for i in range(8)], _hall.SHADOW, 0.002)
    if not pair:
        strip(metal, line, -0.974, -0.845, c + 0.015, d - 0.015, _kit.linear("#9ba4a3"), 0.0015)
        for x in (-0.96, -0.86):
            for y in (c + 0.04, center, d - 0.04):
                surface(metal, line, [(x + u, y + v) for u, v in
                        [(-0.006, 0), (0, -0.006), (0.006, 0), (0, 0.006)]], _kit.STEEL, 0.003)


def supports(wood, shadow):
    rng = random.Random(586)
    # Use the market's slats, recessed grips and proud posts on all four
    # elevations, in the local frame of the crate row.
    for side in (-1, 1):
        _hall.cases(wood, None, rng, side, 0.15, -EDGE, EDGE, 3, 0, 0.36, end=True, full_share=0)
        _hall.cases(wood, None, rng, side, EDGE, -0.15, 0.15, 1, 0, 0.36, full_share=0)
    for v in wood.verts:
        v.co.x += 0.77
    _crates.board(wood, (0.626, -0.745, 0.345), (0.914, 0.745, 0.36), 1, _hall.SHADOW, skip="+z")
    for bm in (wood, shadow):
        _crates.board(bm, (0.05, -EDGE, 0), (0.25, EDGE, 0.22), 1, _kit.weathered(0.46), skip="-z")
    _crates.board(shadow, (0.62, -EDGE, 0), (0.92, EDGE, 0.36), 1, _kit.SILVER, skip="-z")
    # Notch the packing around the central baulk and cut the offcut
    # over the crates to a wedge. Both doors bear on both supports.
    for a, b, base in [(0.05, 0.25, 0.22), (0.62, 0.92, 0.36)]:
        section(wood, [(a, base), (b, base), (b, line(b) - LEAF), (a, line(a) - LEAF)],
                -EDGE, EDGE, _hall.PALE, skip=(0, 2))
    for a, b in [(-1 + LEAF / 0.25, 0.05), (0.25, 0.62), (0.92, 1)]:
        profile = [(a, max(0, line(a) - 0.1))]
        if a < -0.6:
            profile.append((-0.6, 0))
        profile.extend([(b, line(b) - 0.1), (b, line(b) - LEAF)])
        if a > -0.6:
            profile.append((a, line(a) - LEAF))
        section(wood, profile, -0.746, 0.746, _kit.weathered(0.54, 0.8), skip=(len(profile) - 1,))


def build():
    leaf, wood, metal, shadow = (_kit.new_bmesh() for _ in range(4))
    door(leaf, metal, 0.375, SAGE, False)
    door(leaf, metal, -0.375, BLUE, True)
    supports(wood, shadow)
    strip(wood, line, -1, 1, -0.002, 0.002, _hall.SHADOW)
    section(shadow, [(-1, 0), (-0.6, 0), (1, 0.4), (1, 0.5)], -EDGE, EDGE, SAGE, skip=(0,))
    parts = [part(leaf, "Sage and steel blue", _kit.timber(10)),
             part(wood, "Apple crates and props"), part(metal, "Kick plate and bores", _kit.coat(0.3))]
    return _kit.Model("door-kicker", SIZE, 600, parts, shadow, 0.056, ground=True, cull=False)
