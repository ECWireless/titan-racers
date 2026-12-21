"""Capped blockwork around the orchard drain, facing game +Z."""
from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._back_road_gate import IRON, PIN_OFFSETS, PIN_X, RUST, panel, rod
from ._crates import board, face

SIZE = (2.80, 1.65, 0.40)
BORE, RIM, CENTRE = 0.60, 0.68, 0.60
SIDES = 24
STUCCO = _kit.linear("#ebdabe")
CAST = _kit.linear("#b7b4a9")
DAMP = _kit.linear("#878982")
MOSS = _kit.linear("#93a58a")


def bridge(bm, a, b, front, rear, color, normal):
    points = [(x, -d, h) for d in (front, rear) for x, h in (a, b)]
    face(bm, [points[i] for i in (0, 1, 3, 2)],
         [(0, front), (0.4, front), (0.4, rear), (0, rear)], color, Vector(normal))


def strip(bm, p, q, limit, back=False):
    outline = [p, q]
    if abs(q[1] - limit) > 0.0001:
        outline.append((q[0], limit))
    if abs(p[1] - limit) > 0.0001:
        outline.append((p[0], limit))
    if len(outline) > 2:
        panel(bm, outline, -0.20 if back else 0.15, STUCCO, back)


def rim_point(t):
    # Where the collar would run below the channel, end the radial
    # joint at the floor instead.
    radius = min(RIM, CENTRE / -sin(t)) if sin(t) < 0 else RIM
    return (radius * cos(t), max(0, CENTRE + radius * sin(t)))


def masonry(bm, splash=None):
    detailed = splash is not None
    n = SIDES if detailed else 16
    for i in range(n):
        a, b = (tau*j/n for j in (i, i+1))
        p, q = [(BORE*cos(t), CENTRE+BORE*sin(t)) for t in (a, b)]
        limit = 1.55 if i < n//2 else 0
        strip(bm, p, q, limit, True)
        if not detailed:
            strip(bm, p, q, limit)
            bridge(bm, p, q, 0.20, -0.20, CAST, (-cos(a), 0, -sin(a)))
            continue

        u, v = rim_point(a), rim_point(b)
        # Use the same matte finish as the splash course in the deep
        # contact shadows where collar, channel and fittings meet.
        apron = splash if i >= n//2 else bm
        strip(apron, u, v, limit)
        # The iron seats in shallow rebates cast into the collar.
        depth = 0.18 if i in (0, 10, 11, 12, 13, 23) else 0.20
        bridge(bm, p, q, depth, -0.20, CAST, (-cos(a), 0, -sin(a)))
        tone = DAMP if min(p[1], q[1]) < 0.09 else CAST
        outline = [p, q]
        if q[1] > 0.0001:
            outline.append(v)
        if p[1] > 0.0001:
            outline.append(u)
        panel(apron, outline, depth, tone)
        if max(u[1], v[1]) > 0:
            bridge(apron, u, v, depth, 0.15, tone, (cos(a), 0, sin(a)))
        if i in (1, 14):
            bridge(apron, p, u, 0.20, 0.18, CAST, (sin(a), 0, -cos(a)))
        if i in (9, 22):
            bridge(apron, q, v, 0.20, 0.18, CAST, (-sin(b), 0, cos(b)))
    for sign in (-1, 1):
        inner, outer = sorted((sign*BORE, sign*1.4))
        board(bm, (inner, -0.15, 0), (outer, 0.2, 1.55), 0, STUCCO,
              skip="-y +z -z " + ("+x" if sign < 0 else "-x"))
        x = sign * (RIM if detailed else BORE)
        panel(bm, [(x, 0.42 if detailed else 0), (sign*1.4, 0.42 if detailed else 0), (sign*1.4, 1.55), (x, 1.55)], 0.15, STUCCO)
    board(bm, (-1.4, -0.18, 1.55), (1.4, 0.2, 1.65), 0, CAST, skip="-z")
    bridge(bm, (-1.4, 1.55), (1.4, 1.55), 0.18, 0.15, CAST, (0, 0, -1))


def weathering(bm):
    for sign in (-1, 1):
        def patch(points, d, color):
            panel(bm, [(sign*x, h) for x, h in points], d, color)

        # Render thickens at splash height, feathering back to the wall.
        def edge(z):
            return (RIM**2 - (CENTRE-z)**2)**0.5 - 0.007

        for i in range(4):
            h = i*0.105
            patch([(edge(h), h), (1.4, h), (1.4, h+0.105), (edge(h+0.105), h+0.105)],
                  0.182, _kit.mul(STUCCO, 0.82))
        bridge(bm, (edge(0.42), 0.42), (1.4, 0.42), 0.182, 0.15, CAST, (0, 0, 1))
        bridge(bm, (1.4, 0), (1.4, 0.42), 0.182, 0.15, STUCCO, (sign, 0, 0))
        patch([(0.32, 0), (0.45, 0.096), (0.57, 0.12), (0.63, 0.074),
               (0.79, 0.058), (0.9, 0)], 0.184, DAMP)
        rise = 0.6 if sign > 0 else 1.4
        patch([(x, h*rise) for x, h in [(0.72, 0), (0.81, 0.048), (0.94, 0.034), (1.02, 0.083),
               (1.17, 0.046), (1.27, 0.06), (1.4, 0)]], 0.185, MOSS)
        # Broken edges of render reveal staggered joints in two courses.
        base = 0.96 if sign < 0 else 0.53
        shape = [(0.76, 0.13), (0.87, 0.04), (1.07, 0), (1.16, 0.05), (1.36, 0.04),
                 (1.38, 0.23), (1.26, 0.21), (1.19, 0.30), (0.98, 0.27), (0.94, 0.19)]
        if sign < 0:
            shape = [(0.77, 0.13), (0.82, 0.08), (0.94, 0.02), (1.11, 0.04), (1.16, 0.09),
                     (1.39, 0.08), (1.39, 0.32), (1.28, 0.29), (1.21, 0.36), (1.11, 0.34),
                     (1.04, 0.21), (0.91, 0.22)]
        patch([(x, base+h) for x, h in shape], 0.152, _kit.linear("#c7b8a7"))
        for l, r, b, t in ((0.78, 1.37, 0.124, 0.134), (0.97, 0.98, 0.023, 0.124),
                        (1.17, 1.18, 0.134, 0.284)):
            patch([(l, base+b), (r, base+b), (r, base+t), (l, base+t)], 0.154, _kit.linear("#a39688"))
    panel(bm, [(-1.38, 1.65), (-1.3, 1.61), (-1.13, 1.63), (-1.1, 1.606),
               (-0.84, 1.65)], 0.181, MOSS)


def build():
    wall, shadow, iron, finish = (_kit.new_bmesh() for _ in range(4))
    masonry(wall, finish)
    masonry(shadow)
    weathering(finish)
    for offset in PIN_OFFSETS:
        h = CENTRE + offset
        board(iron, (-0.627, -0.186, h-0.051), (-0.583, -0.18, h+0.051), 2, IRON, skip="+y")
        rod(iron, PIN_X, 0.188, h-0.065, h+0.065, 0.012, RUST)
    board(iron, (0.603, -0.194, 0.575), (0.662, -0.18, 0.625), 0, IRON, skip="+y")
    board(iron, (0.614, -0.20, 0.59), (0.648, -0.194, 0.61), 0, RUST, skip="+y")
    parts = [_kit.Part(_kit.to_object(finish, "Splash course and patches", False), _kit.coat(0.09)),
             _kit.Part(_kit.to_object(wall, "Render and concrete", False), _kit.concrete()),
             _kit.Part(_kit.to_object(iron, "Pintles and staple", False), _kit.coat(0.32))]
    return _kit.Model("pipe-headwall", SIZE, 420, parts, shadow, 0.024, cull=False)
