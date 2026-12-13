"""A round split-wood bushel basket heaped with apples: vertical staves
splayed out from its foot, two hoops and a rim bent round them, two
bent-wire handles, and a heap of apples settled into it.

The apples are packed by a small settling simulation on a hidden mound
(the apples beneath it are never seen), then everything no view of the
basket can reach is cut away, hidden apples and hidden halves alike.
"""

from __future__ import annotations

import math
import random

import bmesh
from mathutils import Vector

from . import _kit
from ._shapes import loft, tube

NAME = "apple-basket"
SIZE = (0.46, 0.38, 0.46)  # the game's x, y, z (m)
CAP = 1750

# A half-bushel basket: staves of split ash, splayed from foot to rim.
FOOT_RADIUS = 0.128
RIM_RADIUS = 0.202  # the staves' outer face at the rim's foot
STAVES = 16
STAVE_WIDTH = 0.050  # at the rim, where they splay apart
STAVE_THICKNESS = 0.003
# Hoops (from, to, how proud of the staves) and the rim band.
HOOPS = [(0.070, 0.088, 0.003), (0.170, 0.188, 0.003)]
RIM = (0.272, 0.300, 0.005)
# The wire handles: on +x and -x, through the upper hoop and rim.
WIRE_RADIUS = 0.0022
HANDLE_SPAN = 0.050  # half the width between its ends
HANDLE_DROP = 0.060

APPLE_RADIUS = 0.0375  # 7.5 cm across
APPLE_COUNT = 20
APPLE_SEGMENTS = 9
RED_SHARE = 0.75
GLOSS = 0.45
SEED = 7

STAVE_WOOD = _kit.weathered(0.45, 0.95)
HOOP_WOOD = _kit.weathered(0.55, 0.82)
RIM_WOOD = _kit.weathered(0.5, 0.88)
WIRE_COLOR = _kit.mix(_kit.STEEL, _kit.linear("#6b3a24"), 0.45)
STALK = _kit.linear("#4a3420")


def wall_radius(z: float) -> float:
    """The staves' outer face at height z."""
    return FOOT_RADIUS + (RIM_RADIUS - FOOT_RADIUS) * min(z, RIM[0]) / RIM[0]


def ring_points(radius: float, z: float, count: int = STAVES):
    return [Vector((math.cos(2 * math.pi * j / count) * radius, math.sin(2 * math.pi * j / count) * radius, z)) for j in range(count)]


def build_staves():
    """The stave wall outside, each stave one flat facet, and its inside
    (cut later where unseen)."""
    bm = _kit.new_bmesh()
    slant = math.hypot(RIM_RADIUS - FOOT_RADIUS, RIM[0])
    # Rows break at the hoops so the wall behind them can be cut away.
    # The rim's bands cover the staves' tops inside and out.
    rows = [0.0, HOOPS[0][0], HOOPS[0][1], HOOPS[1][0], HOOPS[1][1], RIM[0]]
    rings = [ring_points(wall_radius(z), z) for z in rows]
    # u up the grain, v across: one board per stave.
    loft(bm, rings, lambda i, j: (rows[i] / RIM[0] * slant, j * STAVE_WIDTH))
    # Inside: from the apples up, and a hidden row from the foot to the
    # heap's edge, since looking steeply down past the rim the gaps between
    # the heap's edge and the wall show the wall below it.
    heap_edge = mound(wall_radius(0.24)) + APPLE_RADIUS * 0.2
    inner_rows = [0.0, heap_edge, RIM[0]]
    inner = [list(reversed(ring_points(wall_radius(z) - STAVE_THICKNESS, z))) for z in inner_rows]
    loft(bm, inner, lambda i, j: (inner_rows[i] / RIM[0] * slant, (STAVES - j) * STAVE_WIDTH))
    _kit.paint(bm, STAVE_WOOD)
    return _kit.to_object(bm, "staves", smooth=15.0)


def build_base():
    """The basket's underside, seen when it stands on a counter's edge."""
    bm = _kit.new_bmesh()
    uv_layer, _ = _kit.layers(bm)
    face = bm.faces.new([bm.verts.new(p) for p in reversed(ring_points(FOOT_RADIUS, 0.0))])
    for loop in face.loops:
        loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.y)
    _kit.paint(bm, STAVE_WOOD)
    return _kit.to_object(bm, "base", smooth=False)


def band(bm, z0, z1, proud):
    """A bent band round the staves: its outer face, and its edges."""
    r0, r1 = wall_radius(z0), wall_radius(z1)
    # Its lower edge is closed onto the staves (and cut where unseen).
    rings = [ring_points(r0, z0), ring_points(r0 + proud, z0), ring_points(r1 + proud, z1), ring_points(r1, z1)]
    girth = 2 * math.pi * RIM_RADIUS
    loft(bm, rings, lambda i, j: (girth * j / STAVES, i * 0.01))


def build_bands():
    bm = _kit.new_bmesh()
    for z0, z1, proud in HOOPS:
        band(bm, z0, z1, proud)
    _kit.paint(bm, HOOP_WOOD)
    hoop_faces = list(bm.faces)
    # The rim: a band outside, rounded over the staves' top, a band inside.
    z0, z1, proud = RIM
    r0, r1 = wall_radius(z0), wall_radius(z1)
    t = STAVE_THICKNESS
    # A band standing proud outside, its top rounded by its normals.
    section = [
        (r0, z0),
        (r0 + proud, z0),
        (r1 + proud, z1 - 0.004),
        (r1 - t - proud, z1 - 0.004),
        (r0 - t, z0),
    ]
    rings = [ring_points(r, z) for r, z in section]
    girth = 2 * math.pi * RIM_RADIUS
    loft(bm, rings, lambda i, j: (girth * j / STAVES, i * 0.01))
    _kit.paint(bm, RIM_WOOD, [f for f in bm.faces if f not in set(hoop_faces)])
    return _kit.to_object(bm, "bands", smooth=30.0)


def build_handles():
    """Bent-wire bails, hooked through the rim and hanging against the side."""
    bm = _kit.new_bmesh()
    for side in (-1, 1):
        top = RIM[0] + 0.012
        path = []
        for t in range(6):
            a = math.pi * t / 5  # round the bail's U, end to end
            y = -math.cos(a) * HANDLE_SPAN
            z = top - math.sin(a) * HANDLE_DROP
            r = wall_radius(z) + RIM[2] + WIRE_RADIUS + 0.004 * math.sin(a)
            if t in (0, 5):
                r = wall_radius(z) + RIM[2] * 0.5  # hooked into the rim
            path.append(Vector((side * r, y, z)))
        tube(bm, path, WIRE_RADIUS, 3, hint=Vector((1, 0, 0)))
    _kit.paint(bm, WIRE_COLOR)
    return _kit.to_object(bm, "handles", smooth=True)


# ------------------------------------------------------------------ apples
def mound(rho: float) -> float:
    """The hidden mound the visible apples settle on (apples beneath it)."""
    edge = wall_radius(0.2) - 0.01
    k = min(1.0, rho / edge)
    return 0.236 + 0.07 * (1 - k * k)


def settle(rng) -> list[tuple[Vector, float]]:
    """Drops apples into the basket and lets them settle: gravity as a
    steady drift (with a pull toward the middle, as a heap is pressed
    together when it is filled), then pushing apart, off the mound, and in
    from the wall."""
    apples = []
    for i in range(APPLE_COUNT):
        r = APPLE_RADIUS * rng.uniform(0.9, 1.07)
        a = rng.uniform(0, 2 * math.pi)
        rho = math.sqrt(rng.uniform(0, 1)) * 0.15
        apples.append([Vector((math.cos(a) * rho, math.sin(a) * rho, 0.32 + i * 0.03)), r])
    ceiling = SIZE[1] - 0.004
    for step in range(700):
        squeeze = 0.0015 if step < 400 else 0.0
        for apple in apples:
            apple[0].z -= 0.002
            apple[0].x *= 1 - squeeze
            apple[0].y *= 1 - squeeze
        for _ in range(3):
            for i in range(len(apples)):
                pi, ri = apples[i]
                for j in range(i + 1, len(apples)):
                    pj, rj = apples[j]
                    d = pj - pi
                    dist = d.length
                    gap = ri + rj - dist
                    if gap > 0 and dist > 1e-9:
                        push = d * (gap / dist * 0.5)
                        pi -= push
                        pj += push
            for apple in apples:
                p, r = apple
                rho = math.hypot(p.x, p.y)
                p.z = max(p.z, mound(rho) + r * 0.9)
                p.z = min(p.z, ceiling - r * 0.95)
                limit = (wall_radius(p.z) - STAVE_THICKNESS - r) if p.z < RIM[1] + r * 0.3 else (RIM_RADIUS - r * 0.4)
                if rho > limit:
                    p.x *= limit / rho
                    p.y *= limit / rho
    return [(p, r) for p, r in apples]


def apple_shape(bm, centre: Vector, r: float, axis: Vector, spin: float):
    """A slightly squat apple, dimpled at its stalk and its eye. Returns its
    faces and the stalk's foot."""
    up = axis.normalized()
    side = up.cross(Vector((0.3, 0.7, 0.1))).normalized()
    fwd = up.cross(side)
    # Profile, eye to stalk: (radius, height) in the apple's radius.
    profile = [(0.0, -0.84), (0.78, -0.62), (1.0, 0.04), (0.62, 0.80), (0.0, 0.62)]
    rings = []
    for k, (pr, ph) in enumerate(profile[1:-1]):
        ring = []
        for j in range(APPLE_SEGMENTS):
            a = spin + 2 * math.pi * (j + 0.5 * (k % 2)) / APPLE_SEGMENTS
            lobe = 1 + 0.03 * math.sin(5 * a)
            ring.append(bm.verts.new(centre + (side * math.cos(a) + fwd * math.sin(a)) * (pr * r * lobe) + up * (ph * r * 0.92)))
        rings.append(ring)
    eye = bm.verts.new(centre + up * (profile[0][1] * r * 0.92))
    stalk = bm.verts.new(centre + up * (profile[-1][1] * r * 0.92))
    faces = []
    n = APPLE_SEGMENTS
    for j in range(n):
        faces.append(bm.faces.new([eye, rings[0][(j + 1) % n], rings[0][j]]))
    for k in range(len(rings) - 1):
        for j in range(n):
            a, b = rings[k][j], rings[k][(j + 1) % n]
            # Rings alternate half a step, so stitch with triangles.
            c, d = rings[k + 1][j], rings[k + 1][(j + 1) % n]
            if k % 2 == 0:
                faces.append(bm.faces.new([a, b, d]))
                faces.append(bm.faces.new([a, d, c]))
            else:
                faces.append(bm.faces.new([a, b, c]))
                faces.append(bm.faces.new([b, d, c]))
    for j in range(n):
        faces.append(bm.faces.new([stalk, rings[-1][j], rings[-1][(j + 1) % n]]))
    bm.normal_update()
    for f in faces:
        if (f.calc_center_median() - centre).dot(f.normal) < 0:
            f.normal_flip()
    return faces, stalk.co.copy(), up


def build_apples(rng):
    bm = _kit.new_bmesh()
    _, tint = _kit.layers(bm)
    stalks = []
    settled = settle(rng)
    greens = set(rng.sample(range(len(settled)), round(len(settled) * (1 - RED_SHARE))))
    for index, (p, r) in enumerate(settled):
        axis = Vector((rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6), 1.0))
        faces, stalk_at, up = apple_shape(bm, p, r, axis, rng.uniform(0, 2 * math.pi))
        red = index not in greens
        if red:
            base = _kit.mul(_kit.PRODUCE_RED, rng.uniform(0.85, 1.2))
            streak = _kit.mix(_kit.PRODUCE_RED, _kit.PRODUCE_PEAR, 0.45)
        else:
            base = _kit.mix(_kit.PRODUCE_GREEN, _kit.PRODUCE_PEAR, rng.uniform(0.3, 0.8))
            streak = _kit.mix(base, _kit.PRODUCE_RED, 0.45)
        blush = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized()
        for f in faces:
            for loop in f.loops:
                d = (loop.vert.co - p).normalized().dot(blush)
                t = max(0.0, d) ** 1.5 * (0.7 if red else 0.6)
                loop[tint] = (*_kit.mix(base, streak, t), 1.0)
        if rng.random() < 0.3:
            stalks.append((stalk_at, up))
    apples = _kit.to_object(bm, "apples", smooth=True)
    bm = _kit.new_bmesh()
    for at, up in stalks:
        lean = up + Vector((0.2, -0.1, 0.0))
        tube(bm, [at - up * 0.002, at + lean.normalized() * 0.014], [0.0022, 0.0014], 3, cap_end=True)
    _kit.paint(bm, STALK)
    return apples, _kit.to_object(bm, "stalks", smooth=True)


def build_heap():
    """The heap beneath the top apples, as one mound: it shadows them, and
    where it shows between them the shader draws more apples on it."""
    bm = _kit.new_bmesh()
    sides = 10
    rings = []
    for k in range(3, 0, -1):
        rho = (wall_radius(0.24) - STAVE_THICKNESS) * k / 3
        rings.append(ring_points(rho, mound(rho) + APPLE_RADIUS * 0.3, sides))
    top = Vector((0, 0, mound(0) + APPLE_RADIUS * 0.3))
    # Rings run counter-clockwise from above, advancing in: faces up.
    faces = loft(bm, rings, lambda i, j: (0, 0))
    apex = bm.verts.new(top)
    last = [v for v in bm.verts if (v.co - top).length > 1e-9][-sides:]
    for j in range(sides):
        faces.append(bm.faces.new([last[j], last[(j + 1) % sides], apex]))
    uv_layer, _ = _kit.layers(bm)
    for f in faces:
        for loop in f.loops:
            loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.y)
    _kit.paint(bm, _kit.mul(_kit.PRODUCE_RED, 0.45))
    return _kit.to_object(bm, "heap", smooth=True)


def build_stand_in():
    bm = bmesh.new()
    n = 10
    rings = []
    for r, z in [(FOOT_RADIUS, 0.0), (RIM_RADIUS + RIM[2], RIM[1]), (RIM_RADIUS * 0.7, 0.35)]:
        rings.append([bm.verts.new((math.cos(2 * math.pi * j / n) * r, math.sin(2 * math.pi * j / n) * r, z)) for j in range(n)])
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(n):
            k = (j + 1) % n
            bm.faces.new([r0[j], r0[k], r1[k], r1[j]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return bm


def build() -> _kit.Model:
    rng = random.Random(SEED)
    apples, stalks = build_apples(rng)
    return _kit.Model(
        name=NAME,
        size=SIZE,
        cap=CAP,
        parts=[
            _kit.Part(build_staves(), _kit.slatted(STAVE_WIDTH)),
            _kit.Part(build_bands(), _kit.timber()),
            _kit.Part(build_handles(), _kit.coat(0.3), shadow_floor=0.5),
            _kit.Part(apples, _kit.coat(GLOSS), shadow_floor=0.3),
            _kit.Part(stalks, _kit.coat(0.1), shadow_floor=0.5),
            _kit.Part(build_heap(), _kit.cloth(_kit.CLOTH_APPLES + round(RED_SHARE * 100))),
            _kit.Part(build_base(), _kit.slatted(STAVE_WIDTH)),
        ],
        stand_in=build_stand_in(),
        ao_distance=0.1,
    )
