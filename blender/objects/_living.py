"""The cottage's wool, bindings and oiled wood. Dimensions in meters."""

from math import dist, sin
from random import Random

from mathutils import Vector

from . import _kit, _shapes
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mul
from ._square import turned

CREAM = linear("#e6d5b3")
SLATE = linear("#47637b")
BRICK = linear("#a04b40")
MADDER = linear("#835b61")
SAGE = linear("#859377")
MUSTARD = linear("#c59b43")
PINE = linear("#b98758")
DARK = linear("#68472f")
FRONT = Vector((0, -1, 0))


def weave(name, size, cap, fringe, field):
    wool, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(931)
    a, b, h = size[0] / 2 - 0.068, size[2] / 2, size[1]
    edge = mul(SLATE, 0.62)

    def patch(points, color):
        face(wool, points, [(x, y) for x, y, z in points], color, UP)

    def band(x, y, width, depth, color):
        patch([(x, y, h), (x + width, y, h), (x + width, y + depth, h),
               (x, y + depth, h)], color)

    def border(inset, color):
        nonlocal last

        def corners(d):
            return [(u * (a - d), v * (b - d), h)
                    for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

        outer, inner = corners(last), corners(inset)
        for j in range(4):
            patch([outer[j - 1], outer[j], inner[j], inner[j - 1]], color)
        last = inset

    last = 0
    board(wool, (-a, -b, 0), (a, b, h), 0, edge, skip="-z +z")
    field(a, b, band, border)
    for side in (-1, 1):
        step = (2 * b - 0.03) / fringe
        for j in range(fringe):
            y = -b + 0.015 + j * step
            tip = side * (a + rng.uniform(0.045, 0.068))
            patch([(side * a, y, h), (tip, y + step * rng.uniform(0.1, 0.5), 0.001),
                   (side * a, y + step * 0.56, h)], mul(CREAM, rng.uniform(0.73, 1.03)))
    board(shadow, (-a, -b, 0), (a, b, h), 0, edge, skip="-z")
    return _kit.Model(name, size, cap, [part(wool, "Wool", _kit.cloth(_kit.CLOTH_BURLAP))],
                      shadow, 0.006, cull=False)


def padding(bm, x, y, width, depth, profile, color, radius=0.03, lean=0, underside=False):
    """Rounded courses of upholstery (height, inset and dye strength).
    A slight rake moves the stuffing back toward the head rail.
    """
    rings = []
    for z, inset, _ in profile:
        a, b = width / 2 - inset, depth / 2 - inset
        r = min(radius, a * 0.82, b * 0.82)
        rings.append([(x + u, y + v + lean * (z - profile[0][0]), z) for u, v in
                      [(-a + r, -b), (a - r, -b), (a, -b + r), (a, b - r),
                       (a - r, b), (-a + r, b), (-a, b - r), (-a, -b + r)]])
    # Keep a meter of weave a meter wide on both long faces and corners.
    lengths = [0]
    ring = rings[0]
    for a, b in zip(ring, ring[1:] + ring[:1]):
        lengths.append(lengths[-1] + dist(a, b))
    faces = _shapes.loft(bm, rings, lambda i, j: (lengths[j], profile[i][0]),
                         cap_start=underside, cap_end=True)
    if underside:
        _kit.paint(bm, mul(DARK, 0.39), faces[-2:-1])
    _, tint = _kit.layers(bm)
    for i, (_, _, tone) in enumerate(profile[1:]):
        for f in faces[i * 8:i * 8 + 8]:
            for loop in f.loops:
                value = tone if loop.vert.co.z > profile[i][0] + 0.0001 else profile[i][2]
                loop[tint] = (*mul(color, value), 1)
    _kit.paint(bm, mul(color, profile[-1][2]), faces[-1:])


def pillow(bm, x, y, color, tilt):
    # A plump front and back pulling away from four pinched corners.
    rings = []
    for depth, scale in ((-0.067, 0.56), (-0.024, 0.96), (0, 1),
                         (0.023, 0.97), (0.079, 0.68), (0.093, 0.22)):
        ring = []
        for u, v in [(-1, -0.89), (0, -0.93), (0.92, -1), (0.94, 0),
                     (1, 1), (0, 0.91), (-0.96, 1), (-0.91, 0)]:
            a, b = u * scale * 0.195, v * scale * 0.177
            ring.append((x + a - tilt * b, y + 0.42 * b - depth + tilt * a,
                         0.61 + b + tilt * a + depth * 0.3))
        rings.append(ring)
    faces = _shapes.loft(bm, rings, lambda i, j: (j * 0.18, i * 0.045), True, True)
    _kit.paint(bm, color, faces)
    _kit.paint(bm, mul(color, 0.72), faces[8:24])


def throw(bm, x, width, path, count, stripe):
    """Drape a folded throw along a side profile, with a scalloped hem."""
    def point(i, j):
        y, z = path[j]
        wave = sin(i * 2.4 + j * 0.25)
        # Let the long edges curl down over the roll of the arm.
        if j <= 2 and y < 0:
            z -= 0.041 * (2 * i / count - 1) ** 4
        return (x + width * (i / count - 0.5) + 0.004 * sin(j),
                y + wave * 0.006, z + wave * 0.006 + (i / count - 0.5) * 0.009)

    lengths = [0]
    for a, b in zip(path, path[1:]):
        lengths.append(lengths[-1] + dist(a, b))
    for i in range(count):
        for j in range(1, len(path)):
            color = stripe if j in (len(path) - 4, len(path) - 2) else CREAM
            corners = [(i, j - 1), (i + 1, j - 1), (i + 1, j), (i, j)]
            face(bm, [point(u, v) for u, v in corners],
                 [(u * width / count, lengths[v]) for u, v in corners],
                 mul(color, 1 if i % 2 else 0.86), FRONT + UP)
        a, b = point(i, len(path) - 1), point(i + 0.63, len(path) - 1)
        tip = (a[0] + 0.006, a[1], a[2] - 0.04 + 0.009 * sin(i))
        face(bm, [a, b, tip], [(0, 0), (0.01, 0), (0, 0.04)], CREAM, FRONT)


def stack(bm, x, y, base, colors):
    """Flat books, each with a continuous spine and a pale page block."""
    for i, color in enumerate(colors):
        a, b = x - 0.133 + 0.012 * i, x + 0.133 - 0.002 * i
        front = y - 0.093 + i * 0.007
        top = base + 0.045 - 0.004 * i
        board(bm, (a, front, base), (b, y + 0.093, top), 1, CREAM,
              skip="-y -z +z")
        face(bm, [(a, front, base), (b, front, base), (b, front, top), (a, front, top)],
             [(a, base), (b, base), (b, top), (a, top)], color, FRONT)
        board(bm, (a - 0.003, front, top - 0.005), (b + 0.003, y + 0.096, top),
              0, color, skip="-y -z")
        base = top


def books(bm, x, front, base, length, count, height, seed, lean=0, aligned=False):
    """Adjacent bindings meet along their sides. Show the steps between
    unequal heights and the untrimmed fore edge at the top of each book.
    """
    rng = Random(seed)
    palette = [SLATE, SAGE, BRICK, CREAM, linear("#344f47"), MUSTARD, linear("#633945")]
    weights = [rng.uniform(0.6, 1.4) for i in range(count)]
    unit = length / sum(weights)
    for i, weight in enumerate(weights):
        w = unit * weight
        h = height * rng.uniform(0.71, 1)
        color = mul(palette[(i * 3 + seed + i // 4) % len(palette)], rng.uniform(0.72, 1.09))
        y = front + rng.uniform(0, 0.012)
        if aligned and i % 4:
            y = last_y
        back = front + 0.167

        def panel(corners, tone, normal):
            points = [(x + u + lean * z, v, base + z) for u, v, z in corners]
            face(bm, points, [(u + v, z) for u, v, z in points], tone, normal)

        panel([(0, y, 0), (w, y, 0), (w, y, h), (0, y, h)], color, FRONT)
        panel([(0, y, h), (w, y, h), (w, back, h), (0, back, h)], CREAM, UP)
        # Only the book facing a gap or a shorter neighbor needs a return.
        if i == 0:
            panel([(0, y, 0), (0, back, 0), (0, back, h), (0, y, h)],
                  color, Vector((-1, 0, 0)))
        else:
            sign = 1 if last_h > h else -1
            edge = last_y if sign > 0 else y
            panel([(0, edge, min(h, last_h)), (0, back, min(h, last_h)),
                   (0, back, max(h, last_h)), (0, edge, max(h, last_h))],
                  last_color if sign > 0 else color, Vector((sign, 0, 0)))
        if i and last_y != y:
            sign = 1 if last_y < y else -1
            panel([(0, last_y, 0), (0, y, 0), (0, y, min(h, last_h)), (0, last_y, min(h, last_h))],
                  last_color if sign > 0 else color, Vector((sign, 0, 0)))
        if i == count - 1:
            panel([(w, y, 0), (w, back, 0), (w, back, h), (w, y, h)],
                  color, Vector((1, 0, 0)))
        if i % 3 == 0:
            panel([(u, y - 0.001, h * k) for u, k in
                   [(0, 0.77), (w, 0.77), (w, 0.815), (0, 0.815)]], CREAM, FRONT)
        last_y, last_h, last_color = y, h, color
        x += w


def picture(bm, x, y, base):
    """A framed view of the valley leaning back on the shelf."""
    def paint(points, color, offset):
        face(bm, [(x + u, y + 0.24 * h - offset, base + h) for u, h in points],
             points, color, FRONT)

    def rectangle(a, lo, hi):
        return [(-a, lo), (a, lo), (a, hi), (-a, hi)]

    outside = rectangle(0.128, 0, 0.211)
    paint(outside, DARK, 0)
    for j in range(4):
        a, b = outside[j - 1], outside[j]
        points = [(x + u, y + 0.24 * h + d, base + h)
                  for (u, h), d in [(a, 0), (b, 0), (b, 0.017), (a, 0.017)]]
        face(bm, points, [(p[0], p[1]) for p in points], DARK,
             Vector((a[0] + b[0], 0, a[1] + b[1] - 0.211)))
    paint(rectangle(0.114, 0.014, 0.197), CREAM, 0.001)
    paint(rectangle(0.098, 0.029, 0.182), linear("#8da6b3"), 0.002)
    paint([(-0.098, 0.029), (0.098, 0.029), (0.098, 0.091), (0.035, 0.145),
           (-0.014, 0.098), (-0.06, 0.122), (-0.098, 0.097)], SAGE, 0.003)
    paint([(-0.098, 0.029), (0.098, 0.029), (0.098, 0.077), (-0.098, 0.055)], SLATE, 0.004)


def vessel(bm, x, y, base, pot=False):
    if pot:
        profile = [(0.061, 0), (0.082, 0.103), (0.088, 0.108), (0.088, 0.138), (0.077, 0.138)]
        colors = [BRICK, DARK, mul(BRICK, 1.22), PINE]
    else:
        profile = [(0.065, 0), (0.087, 0.051), (0.084, 0.158), (0.056, 0.183),
                   (0.06, 0.203), (0.034, 0.214)]
        colors = [mul(CREAM, 0.87), CREAM, CREAM, SLATE, PINE]
    faces = turned(bm, profile, 8, colors, Vector((x, y, base)), True)
    _kit.paint(bm, DARK, [faces[-2]])
    _kit.paint(bm, mul(DARK, 0.47) if pot else PINE, [faces[-1]])
