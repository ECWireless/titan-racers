"""Flat riveted drain screen, centred 20 mm below the invert at its foot."""
from math import cos, sin, sqrt, tau

from mathutils import Vector

from . import _kit
from ._back_road_gate import PIN_OFFSETS, PIN_X, RUST, WORN, panel, rod, stud
from ._crates import board, face

SIZE = (1.24, 1.24, 0.06)
CENTRE = 0.62
RADIUS = 0.60
BARS = (-0.40, -0.20, 0, 0.20, 0.40)


def hoop(bm, shadow=False):
    n = 16 if shadow else 20
    for i in range(n):
        a, b = (tau*j/n for j in (i, i+1))
        p, q, r, s = [(rad*cos(t), CENTRE+rad*sin(t)) for rad, t in
                   ((0.58, a), (0.58, b), (0.62, b), (0.62, a))]
        panel(bm, [p, q, r, s], 0.018, RUST)
        panel(bm, [p, q, r, s], 0.010, RUST, True)
        if not shadow:
            for u, v, sign in ((p, q, -1), (r, s, 1)):
                face(bm, [(x, -d, h) for (x, h), d in ((u, 0.01), (v, 0.01), (v, 0.018), (u, 0.018))],
                     [(0, 0)]*4, RUST, Vector((sign*cos(a), 0, sign*sin(a))))


def build():
    bars, fittings, shadow = (_kit.new_bmesh() for _ in range(3))
    hoop(fittings)
    hoop(shadow, True)
    for x in BARS:
        span = sqrt(RADIUS**2 - x*x)
        for bm in (bars, shadow):
            rod(bm, x, 0, CENTRE-span, CENTRE+span, 0.01, RUST, 5, False)
        for sign in (-1, 1):
            stud(fittings, x, CENTRE+sign*(span-0.006), 0.019, 0.011, WORN, 4)
    for offset in PIN_OFFSETS:
        h = CENTRE + offset
        rod(fittings, PIN_X, 0, h-0.04, h+0.04, 0.03, WORN, 5, False)
    board(fittings, (0.544, -0.025, 0.594), (0.62, -0.018, 0.646), 0, WORN, skip="+y +x")
    panel(fittings, [(0.59, 0.608), (0.61, 0.608), (0.61, 0.632), (0.59, 0.632)],
          0.026, _kit.linear("#574849"))
    parts = [_kit.Part(_kit.to_object(bars, "Round bars"), _kit.coat(0.23)),
             _kit.Part(_kit.to_object(fittings, "Riveted hoop", False), _kit.coat(0.32))]
    return _kit.Model("pipe-screen", SIZE, 260, parts, shadow, 0.032, ground=False, cull=False)
