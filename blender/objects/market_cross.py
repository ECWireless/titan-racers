"""The village's market cross, where the lane kinks: cast concrete, old.

Two square steps, their edges worn round where people have sat and stood
for years, one corner of the lower step recast in a paler mix; a square
shaft with chamfered corners, tapering a little, its casting's lift lines
every 1.2 m (each lift a slightly different mix, the upper a hair out of
line with the lower); and a plain cap weathered to a shallow pitch. No
arms, no ornament, no lettering.
"""

from __future__ import annotations

import math
import random

import bmesh
from mathutils import Vector

from . import _kit

NAME = "market-cross"
SIZE = (1.8, 3.2, 1.8)  # the game's x, y, z (m)
CAP = 700

# The steps: half their width, their top, and the spacing of the worn
# edge's points along each side. The lower is 1.8 m square to its repair,
# which stands proud of it.
LOWER = (0.897, 0.225)
UPPER = (0.60, 0.45)
EDGE_POINTS = 0.3
CORNER_CUT = 0.03  # the steps' vertical arrises, cut off
WEAR = (0.010, 0.028)  # the worn chamfer's least and most
SIDE_FLAT = 0.012  # the band below the wear where the face turns
# The shaft: half its width at the foot and the top, its chamfered
# corners, and where the cap sits.
SHAFT_FOOT = 0.18
SHAFT_TOP = 0.155
SHAFT_CHAMFER = 0.035
SHAFT_END = 3.08
LIFT = 1.2  # each pour's height
LIFT_GROOVE = (0.008, 0.004)  # the line's half-height, and its depth
LIFT_SHIFT = 0.003  # how far each lift stands out of line with the last
LIFT_TONES = [1.0, 0.95, 1.03]
# The cap: half its width, its chamfered corners, its edge, and its pitch.
CAP_HALF = 0.21
CAP_CHAMFER = 0.035
CAP_EDGE = 3.15
CAP_EDGE_BEVEL = 0.015
TOP = 3.2
# The repaired corner of the lower step (front right): its reach along x
# and y, and how proud of the old step it stands.
REPAIR = (0.40, 0.34, 0.003)
SEED = 3

STEP_TONES = (0.97, 1.0)  # lower, upper
REPAIR_CONCRETE = _kit.linear("#c6c1b4")


def box_uv(bm):
    """UV0 in metres, projected along each face's main axis."""
    uv_layer, _ = _kit.layers(bm)
    bm.normal_update()
    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            p = loop.vert.co
            if abs(n.z) > 0.7:
                loop[uv_layer].uv = (p.x, p.y)
            elif abs(n.x) > abs(n.y):
                loop[uv_layer].uv = (p.y, p.z)
            else:
                loop[uv_layer].uv = (p.x, p.z)


def square_ring(half: float, cut: float, spacing: float):
    """A square's outline, counter-clockwise from above, its corners cut,
    with points along each side about `spacing` apart. Returns per point
    (x, y, its side's outward normal, and the way an inset moves it along
    its side to keep the cut corner's 45 degrees)."""
    out = []
    count = max(1, round((2 * half - 2 * cut) / spacing))
    for k, (nx, ny) in enumerate(((0, -1), (1, 0), (0, 1), (-1, 0))):
        # Along the side, counter-clockwise.
        tx, ty = -ny, nx
        for i in range(count + 1):
            s = -half + cut + (2 * half - 2 * cut) * i / count
            slide = Vector((tx, ty, 0)) * ((i == 0) - (i == count)) * math.tan(math.pi / 8)
            out.append((nx * half + tx * s, ny * half + ty * s, Vector((nx, ny, 0)), slide))
    return out


def loft_rings(bm, rings, color, faces=None):
    """Quads between successive rings (counter-clockwise from above, each
    the same length), facing out. Returns the faces made."""
    verts = [[bm.verts.new(p) for p in ring] for ring in rings]
    made = []
    n = len(rings[0])
    for a, b in zip(verts, verts[1:]):
        for j in range(n):
            k = (j + 1) % n
            made.append(bm.faces.new([a[j], a[k], b[k], b[j]]))
    _kit.paint(bm, color, made)
    return made, verts


def cap_face(bm, ring_verts, color, up=True):
    f = bm.faces.new(ring_verts if up else list(reversed(ring_verts)))
    _kit.paint(bm, color, [f])
    return f


def build_step(rng, half: float, z0: float, z1: float, tone: float, worn_front: float):
    """A square step, its top edges worn round unevenly: most at the front
    (-y), where people step up and sit."""
    bm = _kit.new_bmesh()
    ring = square_ring(half, CORNER_CUT, EDGE_POINTS)
    color = _kit.mul(_kit.CONCRETE_GREY, tone)
    foot, side, shoulder, top = [], [], [], []
    for x, y, n, slide in ring:
        front = max(0.0, -y / half) ** 2
        wear = rng.uniform(*WEAR) * (1 + worn_front * front)
        # The arris is worn more than the tread is dished: down, then in.
        # The face stays flat to just below the wear, so its shading does.
        foot.append(Vector((x, y, z0)))
        side.append(Vector((x, y, z1 - wear * 0.8 - SIDE_FLAT)))
        shoulder.append(Vector((x, y, z1 - wear * 0.8)))
        top.append(Vector((x, y, z1)) + (slide - n) * wear)
    _, verts = loft_rings(bm, [foot, side, shoulder, top], color)
    cap_face(bm, verts[-1], color)
    box_uv(bm)
    return _kit.to_object(bm, f"step-{z1:.2f}", smooth=50.0)


def octagon(half: float, chamfer: float, z: float, dx: float = 0.0):
    pts = []
    for k in range(4):
        a = k * math.pi / 2  # each side's outward direction, from +x
        n = Vector((math.cos(a), math.sin(a), 0))
        t = Vector((-n.y, n.x, 0))
        for s in (-1, 1):
            pts.append(n * half + t * s * (half - chamfer) + Vector((dx, 0, z)))
    # Counter-clockwise from above, starting on the +x side.
    return pts


def build_shaft():
    """The shaft in three lifts, a groove at each lift line, each lift's mix
    its own tone and the upper lifts a hair out of line."""
    bm = _kit.new_bmesh()
    foot = UPPER[1]

    def half_at(z):
        return SHAFT_FOOT + (SHAFT_TOP - SHAFT_FOOT) * (z - foot) / (SHAFT_END - foot)

    def chamfer_at(z):
        return SHAFT_CHAMFER * half_at(z) / SHAFT_FOOT

    lines = [foot + LIFT * k for k in range(1, 3)]
    h, depth = LIFT_GROOVE
    # Each lift: from its foot (or the last line's upper lip) to the next line's lower lip.
    starts = [foot] + [z + h for z in lines]
    ends = [z - h for z in lines] + [SHAFT_END]
    for lift, (z0, z1) in enumerate(zip(starts, ends)):
        dx = lift * LIFT_SHIFT
        color = _kit.mul(_kit.CONCRETE_GREY, LIFT_TONES[lift])
        loft_rings(bm, [octagon(half_at(z0), chamfer_at(z0), z0, dx), octagon(half_at(z1), chamfer_at(z1), z1, dx)], color)
    # The lift lines: a groove pressed in where one pour met the next.
    grooves = []
    for k, z in enumerate(lines):
        below = octagon(half_at(z - h), chamfer_at(z - h), z - h, k * LIFT_SHIFT)
        middle = octagon(half_at(z) - depth, chamfer_at(z), z, (k + 0.5) * LIFT_SHIFT)
        above = octagon(half_at(z + h), chamfer_at(z + h), z + h, (k + 1) * LIFT_SHIFT)
        made, _ = loft_rings(bm, [below, middle, above], _kit.mul(_kit.CONCRETE_GREY, LIFT_TONES[k]))
        grooves += made
    box_uv(bm)
    ob = _kit.to_object(bm, "shaft", smooth=30.0)
    # The groove's root in shadow the bake is too coarse to find.
    mesh = ob.data
    shade = [1.0] * len(mesh.vertices)
    for v in mesh.vertices:
        if any(abs(v.co.z - z) < 1e-4 for z in lines):
            shade[v.index] = 0.55
    _kit.set_shade(ob, shade)
    return ob


def build_cap():
    """A plain cap: a slab a little wider than the shaft, its top edge
    eased, weathered to a shallow pitch."""
    bm = _kit.new_bmesh()
    color = _kit.mul(_kit.CONCRETE_GREY, LIFT_TONES[2] * 1.02)
    dx = 2 * LIFT_SHIFT
    under = octagon(CAP_HALF, CAP_CHAMFER, SHAFT_END, dx)
    edge = octagon(CAP_HALF, CAP_CHAMFER, CAP_EDGE, dx)
    eased = octagon(CAP_HALF - CAP_EDGE_BEVEL, CAP_CHAMFER * 0.8, CAP_EDGE + CAP_EDGE_BEVEL * 0.6, dx)
    _, verts = loft_rings(bm, [under, edge, eased], color)
    cap_face(bm, verts[0], color, up=False)
    apex = bm.verts.new((dx, 0, TOP))
    fan = [bm.faces.new([verts[-1][j], verts[-1][(j + 1) % 8], apex]) for j in range(8)]
    _kit.paint(bm, color, fan)
    box_uv(bm)
    return _kit.to_object(bm, "cap", smooth=40.0)


def build_repair():
    """The recast corner of the lower step: crisp, paler, a hair proud of
    the old concrete round it."""
    bm = _kit.new_bmesh()
    rx, ry, proud = REPAIR
    half, top = LOWER
    x0, x1 = half - rx, half + proud
    y0, y1 = -half - proud, -half + ry
    ring = [Vector((x0, y0, 0)), Vector((x1, y0, 0)), Vector((x1, y1, 0)), Vector((x0, y1, 0))]
    # A small eased arris on its outer top edges, as new work has.
    e = 0.008
    shoulder = [p + Vector((0, 0, top + proud - e)) for p in ring]
    upper = [Vector((x0, y0 + e, top + proud)), Vector((x1 - e, y0 + e, top + proud)), Vector((x1 - e, y1, top + proud)), Vector((x0, y1, top + proud))]
    _, verts = loft_rings(bm, [ring, shoulder, upper], REPAIR_CONCRETE)
    cap_face(bm, verts[-1], REPAIR_CONCRETE)
    box_uv(bm)
    return _kit.to_object(bm, "repair", smooth=False)


def build_stand_in():
    """The steps, the shaft, and the cap as plain blocks."""
    bm = bmesh.new()

    def block(half0, half1, z0, z1):
        lo = [bm.verts.new((x * half0, y * half0, z0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        hi = [bm.verts.new((x * half1, y * half1, z1)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for j in range(4):
            k = (j + 1) % 4
            bm.faces.new([lo[j], lo[k], hi[k], hi[j]])
        bm.faces.new(hi)
        return lo

    block(LOWER[0], LOWER[0], 0.0, LOWER[1])
    block(UPPER[0], UPPER[0], LOWER[1], UPPER[1])
    block(SHAFT_FOOT, SHAFT_TOP, UPPER[1], SHAFT_END)
    lo = block(CAP_HALF, CAP_HALF, SHAFT_END, TOP)
    bm.faces.new(list(reversed(lo)))
    return bm


def build() -> _kit.Model:
    rng = random.Random(SEED)
    concrete = _kit.concrete()
    parts = [
        _kit.Part(build_step(rng, LOWER[0], 0.0, LOWER[1], STEP_TONES[0], 0.6), concrete),
        _kit.Part(build_step(rng, UPPER[0], LOWER[1], UPPER[1], STEP_TONES[1], 0.4), concrete),
        _kit.Part(build_repair(), concrete),
        _kit.Part(build_shaft(), concrete),
        _kit.Part(build_cap(), concrete),
    ]
    return _kit.Model(
        name=NAME,
        size=SIZE,
        cap=CAP,
        parts=parts,
        stand_in=build_stand_in(),
        ao_distance=0.3,
    )
