"""The supper tables and the exposed elevations of the fruit boxes below."""

import math
import random

from mathutils import Vector

from . import _crates, _kit

SIZE = (7.2, 0.76, 2.7)
LENGTH = 3.6
WIDTH = 0.9
EDGE = 1.35
THICKNESS = 0.04
JOINT = 0.0028
PALE = _kit.linear("#dbc49b")
SHADOW = _kit.linear("#392c21")
UP = Vector((0, 0, 1))


def part(bm, name, finish=None, smooth=False):
    return _kit.Part(_kit.to_object(bm, name, smooth), finish or _kit.timber())


def elevation(bm, side, reach, points, color, vertical=False, end=False):
    """(run, height, inset) seen from either aisle or from an end."""
    normal = Vector((side, 0, 0) if end else (0, side, 0))
    xyz = [(side * (reach - d), u, h) if end else (u, side * (reach - d), h)
           for u, h, d in points]
    uv = [(h, u) if vertical else (u, h) for u, h, d in points]
    return _crates.face(bm, xyz, uv, color, normal)


def cases(wood, fruit, rng, side, reach, start, stop, count, low, high, end=False, full_share=0.52):
    """Only the outer course shows. The market's recessed rails and posts
    stand in front of a dark interior or the kit's packed apple finish.
    """
    width = (stop - start) / count
    cuts = [start] + [start + (i + rng.uniform(-0.09, 0.09)) * width
                      for i in range(1, count)] + [stop]
    for index, (left, right) in enumerate(zip(cuts, cuts[1:])):
        inset = rng.uniform(0.001, 0.004)
        post = rng.uniform(0.029, 0.041)
        # The boards stop clear of the posts' returns: a corner tucked
        # behind one bakes black, and shades its whole board with it.
        a, b = left + post + 0.0015, right - post - 0.0015
        h = high - low
        grip = h > 0.205 and (right - left < 0.47 or rng.random() < 0.52)
        draw = rng.random() if h > 0.18 else 1
        wide_gap = draw < 0.52
        full = draw < full_share

        def rail(x, y, base, top, depth, color, vertical=False, bm=wood):
            elevation(bm, side, reach, [(x, base, depth), (y, base, depth),
                                        (y, top, depth), (x, top, depth)], color, vertical, end)

        def tone():
            return _kit.weathered(rng.uniform(0.18, 0.78), rng.uniform(0.74, 1.17))

        rail(left, right, low, high, 0.019, _kit.PRODUCE_RED if full else SHADOW,
             bm=fruit if full else wood)
        for x, y in [(left + 0.002, left + post), (right - post, right - 0.002)]:
            rail(x, y, low, high - 0.002, inset, _kit.mul(tone(), 0.86), True)
            for edge in (x, y):
                # Return the post to the recessed boards at grazing angles.
                sign = -1 if edge == x else 1
                elevation(wood, side, reach, [(edge, low, inset), (edge, high - 0.002, inset),
                          (edge + sign * 0.001, high - 0.002, 0.019),
                          (edge + sign * 0.001, low, 0.019)], SHADOW, True, end)
        split = low + h * rng.uniform(0.29, 0.38)
        gap = min(0.023 if wide_gap else 0.016, h * 0.09)
        rows = [(low, split), (split + gap, high - h * 0.36)]
        if h < 0.2 or (not grip and index % 3 == 1):
            rows = [(low, low + h * 0.45)]
        for bottom, top in rows:
            rail(a, b, bottom, top, inset + 0.005, tone())
            elevation(wood, side, reach, [(a, top, inset + 0.005), (b, top, inset + 0.005),
                      (b, top + 0.001, 0.019), (a, top + 0.001, 0.019)], _crates.RIM_WOOD, end=end)
        bottom = rows[-1][1] + gap
        color = tone()
        if grip:
            center = (a + b) / 2
            for x, y in [(a, center - 0.066), (center + 0.066, b)]:
                rail(x, y, bottom, high - 0.005, inset + 0.005, color)
            rail(center - 0.066, center + 0.066, bottom, bottom + 0.018,
                 inset + 0.005, color)
            rail(center - 0.066, center + 0.066, high - 0.035, high - 0.005,
                 inset + 0.005, color)
            # Keep the draws for emptied boxes so the next box stays put.
            if wide_gap or full:
                for u in [center - 0.036, center + 0.036]:
                    z = (bottom + high - 0.017) / 2
                    skin = rng.choice([_kit.PRODUCE_GREEN, _kit.PRODUCE_RED, _kit.linear("#b63622")])
                    if not full:
                        continue
                    radius = min(0.038, h * 0.105)
                    for j in range(7):
                        arc = [math.tau * k / 7 for k in (j, j + 1)]
                        points = [(u + radius * math.cos(t), z + radius * math.sin(t), 0.018) for t in arc]
                        points.append((u, z, 0.011))
                        elevation(wood, side, reach, points, _kit.mul(skin, 1.45 + 0.85 * math.sin(arc[0])), end=end)
        else:
            rail(a, b, bottom, high - 0.005, inset + 0.005, color)
        for x in (a + 0.018, b - 0.018):
            z = high - 0.031
            elevation(wood, side, reach, [(x + u, z + v, inset + 0.004)
                      for u, v in [(0, -0.006), (0.006, 0), (0, 0.006), (-0.006, 0)]],
                      _kit.STEEL, end=end)


def plane(x):
    return (LENGTH - x) * SIZE[1] / SIZE[0]


def tops(ramp):
    """Make the joints as two sloping shoulders meeting below the surface.
    The bevels of adjacent tables are wider than the board joints.
    """
    rng = random.Random(547 if ramp else 246)
    wood = _kit.new_bmesh()
    height = plane if ramp else lambda x: SIZE[1]

    def surface(points, color, offset=0, grain=False):
        uv = [(y, x) if grain else (x + offset, y) for x, y, d in points]
        return _crates.face(wood, [(x, y, height(x) - d) for x, y, d in points],
                            uv, color, UP)

    def plank(a, b, lo, hi, tone, left, right):
        offset = rng.uniform(0, 5)
        x0, x1 = a + left, b - right
        y0 = lo + (0.004 if abs(abs(lo) - 0.45) < 0.001 else 0.0016)
        y1 = hi - (0.004 if abs(abs(hi) - 0.45) < 0.001 else 0.0016)
        # A lighter stripe in the grain where the scrubbing brush passes.
        depth = 0.0008
        _, tint = _kit.layers(wood)
        mid = rng.uniform(0.34, 0.66) * (y1 - y0) + y0
        for u, v in [(y0, mid), (mid, y1)]:
            f = surface([(x0, u, depth), (x1, u, depth), (x1, v, depth), (x0, v, depth)],
                        tone, offset)
            for loop in f.loops:
                if abs(loop.vert.co.y - mid) < 0.0001:
                    loop[tint] = (*_kit.mul(tone, 1.13), 1)
        # Carry the joint where the two tops butt through the edge and back.
        start = a + 0.004 if not ramp and a == 0 else a
        stop = b - 0.004 if not ramp and b == 0 else b
        for y, edge in [(y0, lo), (y1, hi)]:
            outside = abs(edge) > EDGE - 0.001
            surface([(x0, y, depth), (x1, y, depth), (b, edge, JOINT), (a, edge, JOINT)],
                    _kit.mul(tone, 0.84) if outside else SHADOW, offset)
            if outside:
                for u, v, color in [(a, start, SHADOW), (start, stop, _kit.mul(tone, 0.78)), (stop, b, SHADOW)]:
                    if v > u:
                        elevation(wood, 1 if edge > 0 else -1, EDGE,
                                  [(u, height(u) - THICKNESS, 0), (v, height(v) - THICKNESS, 0),
                                   (v, height(v) - JOINT, 0), (u, height(u) - JOINT, 0)], color)
        for x, edge in [(x0, a), (x1, b)]:
            cut = not ramp and edge == -LENGTH
            surface([(x, y0, depth), (x, y1, depth), (edge, hi, JOINT), (edge, lo, JOINT)],
                    _kit.mul(tone, 0.8) if cut else SHADOW, offset)
            if cut:
                end_grain = _kit.mul(tone, _crates.END_GRAIN)
                for u, v, color in [(lo, y0, SHADOW), (y0, y1, end_grain), (y1, hi, SHADOW)]:
                    elevation(wood, -1, LENGTH, [(u, SIZE[1] - THICKNESS, 0), (v, SIZE[1] - THICKNESS, 0),
                              (v, SIZE[1] - JOINT, 0), (u, SIZE[1] - JOINT, 0)], color, end=True)
        if not ramp:
            # The unplaned backs meet at a narrow, recessed seam.
            bottom = SIZE[1] - THICKNESS
            if a == 0 or b == 0:
                joint = start if a == 0 else stop
                corners = [(0, lo, bottom + 0.002), (joint, lo, bottom),
                           (joint, hi, bottom), (0, hi, bottom + 0.002)]
                _crates.face(wood, corners, [(x, y) for x, y, z in corners], SHADOW, -UP)
            for u, v, color in [(lo, y0, SHADOW), (y0, y1, _kit.mul(tone, 0.64)), (y1, hi, SHADOW)]:
                corners = [(x, y, bottom + (0.001 if y in (lo, hi) else 0))
                           for x, y in [(start, u), (stop, u), (stop, v), (start, v)]]
                _crates.face(wood, corners, [(x + offset, y) for x, y, z in corners], color, -UP)
        # Flush square plugs over the two cleats. The patch shares
        # the outer fixing with the original board.
        for x in (a + 0.54, b - 0.54) if b - a > 1 else (a + 0.04,):
            surface([(x + dx, mid + dy, 0) for dx, dy in
                     [(-0.008, -0.008), (0.008, -0.008), (0.008, 0.008), (-0.008, 0.008)]],
                    _kit.mul(tone, 0.41), offset)
        if rng.random() < 0.72 and b - a > 1:
            # Tapered grain curling around a small, darker knot.
            x, y = rng.uniform(a + 0.24, b - 0.24), rng.uniform(lo + 0.04, hi - 0.04)
            r = rng.uniform(0.009, 0.023)
            for scale, width, d, k in [(6.5, 1.28, 0.0004, 0.75), (1.75, 0.79, 0, 0.39)]:
                surface([(x + scale * r * u, y + width * r * v, d) for u, v in
                         [(-1, -0.15), (-0.23, -0.95), (0.39, -0.73), (1, 0.24),
                          (0.22, 1), (-0.41, 0.76)]], _kit.mul(tone, k), offset)

    for half in range(2):
        a = (half - 1) * LENGTH
        b = 3.2 if half and ramp else half * LENGTH
        for row in range(3):
            count = 4 if (half + row + ramp) % 3 else 5
            base = row * WIDTH - EDGE
            cuts = [base] + [base + (i + rng.uniform(-0.12, 0.12)) * WIDTH / count
                             for i in range(1, count)] + [base + WIDTH]
            wood_tone = _kit.linear(rng.choice(["#bf9c74", "#b79b79", "#c8ab85", "#b99c73"]))
            for i, (lo, hi) in enumerate(zip(cuts, cuts[1:])):
                tone = PALE if (half, row, i) == (1, int(ramp) + 1, 1) else wood_tone
                tone = _kit.mul(tone, rng.uniform(0.89, 1.11))
                left = 0.004 if half else 0.002
                if not ramp and (half, row, i) == (0, 1, 2):
                    plank(a, -0.54, lo, hi, tone, left, 0.002)
                    plank(-0.54, b, lo, hi, PALE, 0.002, 0.004)
                else:
                    plank(a, b, lo, hi, tone, left, 0.004)
            if ramp and half:
                # Three old cross-grain boards planed down to nothing at the toe.
                lo, hi = base, base + WIDTH
                color = _kit.weathered(0.43 + row * 0.11, 1.14)
                surface([(b, lo, JOINT), (b + 0.004, lo, 0.001), (b + 0.004, hi, 0.001),
                         (b, hi, JOINT)], SHADOW)
                start = b + 0.004
                y0 = lo + (0.004 if row else 0)
                y1 = hi - (0.004 if row < 2 else 0)
                surface([(start, y0, 0.001), (LENGTH, y0, 0), (LENGTH, y1, 0),
                         (start, y1, 0.001)], color, grain=True)
                for edge, y in [(lo, y0), (hi, y1)]:
                    if edge != y:
                        surface([(start, edge, JOINT), (LENGTH, edge, 0),
                                 (LENGTH, y, 0), (start, y, 0.001)], SHADOW)
                for y in [lo + 0.045, lo + 0.42, hi - 0.045]:
                    surface([(b + 0.052 + 0.009 * math.cos(i * math.pi / 3),
                              y + 0.009 * math.sin(i * math.pi / 3), 0)
                             for i in range(6)], _kit.STEEL)
    return part(wood, "Scrubbed boards")
