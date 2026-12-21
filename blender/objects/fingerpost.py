"""The footpath fork. On the west face increasing game Z reads to the right."""

from math import cos, pi, sin

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear, mul

SIZE = (0.20, 2.25, 1.90)
OAK = linear("#bcb5a6")
CUT = linear("#deceb5")
INK = linear("#303438")
MOSS = linear("#b7be97")
WEST = Vector((-1, 0, 0))
UP = Vector((0, 0, 1))

# Closed outlines on a centimeter grid, split at counters. Narrow I and L
# leave room for the wider W and the spaces between words.
LETTERS = {
    "A": "00101707 30404737 1637 1233",
    "C": "0040411116464707",
    "E": "004041111333341416464707",
    "F": "00101333341416464707",
    "G": "004044242332311116464707",
    "I": "0017",
    "K": "0017 13143747 1314244030",
    "L": "003031111707",
    "N": "0017 3047 14173330",
    "O": "0017 3047 1031 1637",
    "P": "0017 1637 3346 1334",
    "R": "0017 1637 3346 1334 13234030",
    "S": "004044141646470703333101",
    "V": "10304737221707",
    "W": "0017 4057 1021 3041 2134",
}


def panel(bm, x, points, color):
    face(bm, [(x, -s, z) for s, z in points], points, color, WEST if x < -0.05 else -WEST)


def lettering(paint, name, center, height):
    widths = [2 if c == " " else 1 if c == "I" else 3 if c == "L" else
              5 if c == "W" else 4 for c in name]
    start = center - (sum(widths) + len(name) - 1) * 0.005
    for c, width in zip(name, widths):
        for outline in LETTERS.get(c, "").split():
            points = [(int(a), int(b)) for a, b in zip(outline[::2], outline[1::2])]
            if len(points) == 2:
                (a, b), (u, v) = points
                points = [(a, b), (u, b), (u, v), (a, v)]
            panel(paint, -0.067, [(start + a * 0.01, height + (b - 3.5) * 0.01)
                                  for a, b in points], INK)
        start += (width + 1) * 0.01


def arm(wood, paint, shadow, side, h, name):
    shape = [(side * s, h + dz) for s, dz in
             [(-0.05, -0.08), (0.84, -0.08), (0.95, 0), (0.84, 0.08), (-0.05, 0.08)]]
    for bm in (wood, shadow):
        for x in (-0.065, -0.035):
            panel(bm, x, shape, CUT)
        for (a, b), (c, d) in zip(shape, shape[1:] + shape[:1]):
            face(bm, [(-0.065, -a, b), (-0.035, -a, b), (-0.035, -c, d), (-0.065, -c, d)],
                 [(a, 0), (a, 0.03), (c, 0.03), (c, 0)], OAK,
                 Vector((0, side * (b - d), side * (a - c))))
    for z in (h - 0.042, h + 0.042):
        panel(paint, -0.068, [(0.014 * cos(i*pi/4), z + 0.014 * sin(i*pi/4))
                              for i in range(8)], mul(OAK, 0.36))
    for a, b in [(0.08, 0.22), (0.47, 0.53), (0.72, 0.82)]:
        panel(wood, -0.066, [(side * a, h + 0.08), (side * b, h + 0.08),
                              (side * (a + 0.03), h + 0.062)], MOSS)
        board(wood, (-0.065, min(-a*side, -b*side), h+0.08),
              (-0.035, max(-a*side, -b*side), h+0.081), 1, MOSS, skip="-x +x -y +y -z")
    lettering(paint, name, side * 0.451, h)


def build():
    wood, paint, shadow = (_kit.new_bmesh() for _ in range(3))
    for low, high, tone in [(0, 0.16, 0.56), (0.16, 2.16, 1)]:
        board(wood, (-0.06, -0.06, low), (0.06, 0.06, high), 2, mul(OAK, tone), skip="-z +z")
    board(shadow, (-0.06, -0.06, 0), (0.06, 0.06, 2.24), 2, OAK)
    board(wood, (-0.071, -0.071, 2.16), (0.071, 0.071, 2.19), 2, CUT, skip="+z")
    for i in range(4):
        corners = [(0.071, 0.071), (-0.071, 0.071), (-0.071, -0.071), (0.071, -0.071)]
        a, b = corners[i], corners[(i + 1) % 4]
        face(wood, [(*a, 2.19), (*b, 2.19), (0, 0, 2.25)], [a, b, (0, 0)],
             MOSS if i == 0 else OAK, UP)
    # Pale arrises and narrow streaks of exposed grain on the weather side.
    for side in (-1, 1):
        panel(wood, -0.061, [(side*0.06, 0.16), (side*0.048, 0.16),
                             (side*0.054, 1.43), (side*0.06, 2.16)], CUT)
    for s, low, high in [(-0.035, 0.16, 0.56), (0.021, 0.32, 0.89), (-0.011, 1.05, 1.49)]:
        panel(wood, -0.061, [(s, low), (s+0.007, low+0.11), (s+0.004, high)], mul(OAK, 0.78))
    arm(wood, paint, shadow, 1, 1.95, "FALLS VIEW PARK")
    arm(wood, paint, shadow, -1, 1.72, "LONGERON CROSSING")
    parts = [part(wood, "Silver oak"), part(paint, "Cut letters and pegs", _kit.coat(0.1))]
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("fingerpost", SIZE, 800, parts, shadow, 0.012, cull=False)
