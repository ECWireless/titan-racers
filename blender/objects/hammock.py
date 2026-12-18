"""A striped sling between two beeches, with a book laid open on its pages."""

from math import cos, cosh, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mul
from ._shapes import loft, tube
from ._square import turned

SIZE = (5.7, 1.65, 1)
TRUNK = 2.55
BAR = 1.0
CREAM = linear("#ede2c2")
BLUE = linear("#57788b")
WEB = linear("#475359")
CORD = linear("#c0aa80")


def bed(x, t):
    # Catenary down the middle. Draw the selvages inward and upward
    # between the stretchers so the slack fabric forms a trough.
    slack = 1 - x * x
    h = 0.5 + 1.68 * (cosh(x / 1.68) - 1)
    return Vector((x, t * (0.426 - 0.123 * slack), h + 0.15 * slack * max(0, t * t - 0.31 ** 2)))


def canvas(bm, shadow):
    stripes = (-1, -0.92, -0.55, -0.31, 0.31, 0.55, 0.92, 1)
    for i in range(8):
        a, b = -BAR + i / 4, -BAR + (i + 1) / 4
        for j, (lo, hi) in enumerate(zip(stripes, stripes[1:])):
            uv = [(a, lo), (b, lo), (b, hi), (a, hi)]
            color = CREAM if j % 2 else BLUE
            # Matching diagonals keep the two sides of the curved bed apart.
            for skin in (0, 0.003):
                for tri in ((0, 1, 2), (0, 2, 3)):
                    points = [bed(*uv[k]) + UP * skin for k in tri]
                    face(bm, points, [(uv[k][0], uv[k][1] * 0.42) for k in tri],
                         color, UP if skin else -UP)
        for lo, hi in [(-1, 0), (0, 1)]:
            uv = [(a, lo), (b, lo), (b, hi), (a, hi)]
            for normal in (UP, -UP):
                face(shadow, [bed(*p) for p in uv], uv, CREAM, normal)


def suspension(wood, cord, metal, sign):
    center = Vector((sign * TRUNK, 0, 0))
    turned(cord, [(0.27, 1.47), (0.27, 1.53)], 8, [WEB], center)
    # A six-sided iron eye in the folded end of the strap.
    ring = Vector((sign * 2.245, 0, 1.49))
    path = [ring + Vector((0.041 * cos(a), 0, 0.041 * sin(a)))
            for a in (tau * i / 6 for i in range(7))]
    eye = tube(metal, path, 0.009, 3, hint=Vector((0, 1, 0)))
    _kit.paint(metal, _kit.STEEL, eye)
    for i in range(5):
        anchor = Vector((sign * 2.21, 0, 1.47))
        rope = tube(cord, [anchor, bed(sign * BAR, (i - 2) * 0.475)], 0.008, 3)
        _kit.paint(cord, CORD, rope)
    x, _, z = bed(sign * BAR, 0)
    board(wood, (x - 0.023, -0.45, z - 0.032), (x + 0.023, 0.45, z),
          1, _kit.weathered(0.27, 1.13))


def pillow(bm):
    outline = [(-0.18, -0.18), (0, -0.219), (0.17, -0.2), (0.185, 0),
               (0.17, 0.2), (0, 0.214), (-0.18, 0.197), (-0.194, 0)]
    rings = []
    for scale, rise in [(0.72, 0.009), (1, 0.06), (0.73, 0.121), (0.32, 0.156)]:
        ring = []
        for u, v in outline:
            x = -0.56 + (u + v * 0.13) * scale
            y = (v - u * 0.13) * scale
            ring.append((x, y, bed(x, 0).z + rise + (1.12 if rise < 0.04 else 0.28) * y * y))
        rings.append(ring)
    faces = loft(bm, rings, lambda i, j: (0, 0), cap_end=True)
    rose = linear("#b56159")
    _kit.paint(bm, rose, faces)
    _kit.paint(bm, mul(rose, 0.65), faces[:8])


def book(bm):
    # Two blocks of cream pages splayed from a raised, red cloth spine.
    for side in (-1, 1):
        x = side * 0.122
        profile = [(0, 0.065), (x, 0), (x, 0.018), (0, 0.085)]
        if side > 0:
            profile.reverse()
        rings = [[(0.16 + u + y * 0.18, y - 0.18 * u, 0.526 + h + u * 0.095)
                  for u, h in profile] for y in (-0.1, 0.1)]
        faces = loft(bm, rings, lambda i, j: (0, 0), True, True)
        _kit.paint(bm, CREAM, faces)
        _kit.paint(bm, linear("#873342"), [faces[0 if side > 0 else 2]])


def build():
    cloth, wood, cord, iron, rest, shadow = (_kit.new_bmesh() for _ in range(6))
    canvas(cloth, shadow)
    for side in (-1, 1):
        suspension(wood, cord, iron, side)
    pillow(rest)
    book(rest)
    parts = [part(cloth, "striped canvas", _kit.cloth()), part(wood, "spreaders"),
             part(cord, "webbing and cord", _kit.coat(0.08), True),
             part(iron, "eyes", _kit.coat(0.48), True),
             part(rest, "cushion and book", _kit.coat(0.12), 42)]
    return _kit.Model("hammock", SIZE, 500, parts, shadow, 0.012, cull=False)
