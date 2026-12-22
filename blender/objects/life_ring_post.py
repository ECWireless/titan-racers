"""A canvas life ring and a hank of throwing line on the path side (+Z)."""

from math import cos, pi, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board
from ._hall import part
from ._kit import linear, mul
from ._river_landing import IRON, OAK
from ._shapes import tube

SIZE = (0.62, 1.45, 0.22)
CANVAS = linear("#e6dec9")
BAND = linear("#b67673")
HEMP = linear("#c6ad89")


def loop(bm, center, width, height, profile, angles, colors):
    """Sweep the section around an upright oval, keeping the seam smooth."""
    rings = [[bm.verts.new(((width+r)*cos(a), -center[0]-d, center[1]+(height+r)*sin(a)))
              for r, d in profile] for a in angles]
    for i, row in enumerate(rings):
        previous = rings[i-1]
        for j, v in enumerate(row):
            f = bm.faces.new([previous[j-1], row[j-1], v, previous[j]])
            _kit.paint(bm, colors(i, j), [f])


def build():
    wood, canvas, metal, rope, shadow = (_kit.new_bmesh() for _ in range(5))
    for bm in (wood, shadow):
        board(bm, (-0.05, -0.016, 0), (0.05, 0.084, 1.45), 2, OAK, skip="-z")
    # Shorter arcs for the bindings than for the exposed off-white canvas.
    angles = [q*pi/2 + a for q in range(4) for a in (0, pi/4-0.22, pi/4+0.22, 1.31)]
    loop(canvas, (0.061, 0.88), 0.26, 0.26,
         [(0.05, 0), (0.015, 0.045), (-0.042, 0.03), (-0.042, -0.03), (0.015, -0.045)],
         angles, lambda i, j: BAND if i % 4 == 2 else CANVAS)
    loop(shadow, (0.061, 0.88), 0.26, 0.26, [(0.05, 0), (-0.04, 0.04), (-0.04, -0.04)],
         [i*tau/12 for i in range(12)], lambda i, j: CANVAS)
    # Bent iron hook under the inner rim and a shorter peg under the hank.
    hook = [Vector((0, -d, h)) for d, h in [(0.016, 1.088), (0.098, 1.088), (0.1, 1.121)]]
    _kit.paint(metal, IRON, tube(metal, hook, 0.01, 3, cap_end=True, hint=Vector((1, 0, 0))))
    board(metal, (-0.014, -0.09, 0.463), (0.014, -0.016, 0.486), 1, IRON, skip="+y")
    loop(rope, (0.05, 0.359), 0.059, 0.156, [(0.029, -0.03), (0, 0.038), (-0.029, -0.03)],
         [i*tau/8 + pi/2 for i in range(8)],
         lambda i, j: mul(HEMP, (0.62, 1.12, 0.79)[j]))
    # A whipping holds the bundle together, with the bitter end hanging loose.
    board(metal, (-0.085, -0.092, 0.352), (0.085, -0.014, 0.396), 0, mul(HEMP, 0.59),
          skip="+y")
    tail = [Vector((x, -0.076, h)) for x, h in [(0.069, 0.369), (0.115, 0.18)]]
    _kit.paint(rope, HEMP, tube(rope, tail, 0.01, 3))
    parts = [part(wood, "Oak"), part(metal, "Hooks", _kit.coat(0.3)),
             part(canvas, "Bound canvas", _kit.coat(0.16), True),
             part(rope, "Throwing line", _kit.coat(0.06), 80)]
    return _kit.Model("life-ring-post", SIZE, 260, parts, shadow, 0.025, cull=False)
