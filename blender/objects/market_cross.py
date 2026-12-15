"""Market Lane's cross. A market bell hangs in a little open timber
pavilion on a cast shaft. A tether ring faces the start of the lane.
"""

from __future__ import annotations

import math
import random

from mathutils import Vector

from . import _kit, _shapes

NAME = "market-cross"
SIZE = (1.8, 3.2, 1.8)  # the game's x, y, z (m)
CAP = 1200

# The steps: half their width, their top, and the spacing of the worn
# edge's points along each side. The lower is 1.8 m square to its repair,
# which stands proud of it.
LOWER = (0.897, 0.18)
MIDDLE = (0.655, 0.36)
UPPER = (0.415, 0.54)
EDGE_POINTS = 0.58
CORNER_CUT = 0.03  # the steps' vertical arrises, cut off
WEAR = (0.017, 0.037)  # the worn chamfer's least and most
JOINT = 0.014  # the recessed foot of each upper riser
SHAFT_FOOT = 0.235
SHAFT_TOP = 0.16
SHAFT_CHAMFER = 0.085
SHAFT_END = 1.67
LIFT_LINE = 1.12
LIFT_SHIFT = 0.005
POST = 0.365  # distance from each centerline
SILL = 1.86
EAVES = 2.61
ROOF_HALF = 0.74
TOP = SIZE[1]
# The repaired corner of the lower step (front right): its reach along x
# and y, and how proud of the old step it stands.
REPAIR = (0.40, 0.34, 0.003)
SEED = 3

REPAIR_CONCRETE = _kit.linear("#c6c1b4")


def box_uv(bm):
    """UV0 in meters, projected along each face's main axis."""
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


def loft_rings(bm, rings, color):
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
    foot, side, shoulder, bevel, top = [], [], [], [], []
    for x, y, n, slide in ring:
        front = max(0.0, -y / half) ** 2
        wear = rng.uniform(*WEAR) * (1 + worn_front * front)
        inset = slide - n
        if z0:
            foot.append(Vector((x, y, z0)) + inset * JOINT)
        side.append(Vector((x, y, z0 + (JOINT if z0 else 0))))
        shoulder.append(Vector((x, y, z1 - wear)))
        bevel.append(Vector((x, y, z1 - wear * 0.3)) + inset * wear * 0.27)
        top.append(Vector((x, y, z1)) + inset * wear)
    rings = [side, shoulder, bevel, top]
    if foot:
        rings.insert(0, foot)
    _, verts = loft_rings(bm, rings, color)
    cap_face(bm, verts[-1], color)
    box_uv(bm)
    return _kit.to_object(bm, f"step-{z1:.2f}", smooth=43.0)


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


def build_shaft():
    bm = _kit.new_bmesh()
    grey = _kit.CONCRETE_GREY
    # A shallow V where the shuttering was reset for the second lift.
    low = octagon(SHAFT_FOOT, SHAFT_CHAMFER, UPPER[1])
    lip = octagon(0.2, 0.075, LIFT_LINE - 0.009)
    root = octagon(0.193, 0.073, LIFT_LINE)
    rim = octagon(0.2, 0.075, LIFT_LINE + 0.009, LIFT_SHIFT)
    high = octagon(SHAFT_TOP, 0.065, SHAFT_END, LIFT_SHIFT)
    loft_rings(bm, [low, lip], grey)
    loft_rings(bm, [lip, root, rim], _kit.mul(grey, 0.56))
    loft_rings(bm, [rim, high], _kit.mul(grey, 0.92))
    # The flared table carries all four feet.
    table = [octagon(r, cut, z) for r, cut, z in (
        (0.21, 0.07, SHAFT_END), (0.485, 0.055, SILL - 0.1),
        (0.485, 0.055, SILL - 0.018), (0.469, 0.05, SILL))]
    pale = _kit.mul(grey, 1.15)
    _, verts = loft_rings(bm, table, pale)
    cap_face(bm, verts[0], pale, up=False)
    cap_face(bm, verts[-1], pale)
    box_uv(bm)
    return _kit.to_object(bm, "shaft", smooth=False)


def square(half, z, x=0, y=0):
    return [(x + i * half, y + j * half, z) for i, j in
            ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def build_frame():
    bm = _kit.new_bmesh()

    def beam(start, end, width, tone):
        a, b = Vector(start), Vector(end)
        length = (b - a).length
        faces = _shapes.tube(bm, [a, b], width / math.sqrt(2), 4,
                             True, True, phase=math.pi / 4)
        _kit.paint(bm, _kit.weathered(0.34, tone), faces)

    for x in (-POST, POST):
        for y in (-POST, POST):
            beam((x, y, SILL), (x, y, EAVES), 0.09, 0.89)
            for dx, dy, rise in ((x, 0, -0.08), (0, y, 0.025)):
                beam((x, y, EAVES - 0.295), (x - dx * 0.59, y - dy * 0.59, EAVES + rise),
                     0.055, 1.06)
        beam((-0.565, x, EAVES - 0.055), (0.565, x, EAVES - 0.055), 0.11, 0.82)
        beam((x, -0.565, EAVES + 0.045), (x, 0.565, EAVES + 0.045), 0.09, 1.04)
    # The bell's beam ends inside the plates: an end flush with a plate's
    # outer face would flicker against it.
    beam((0, -0.4, EAVES - 0.055), (0, 0.4, EAVES - 0.055), 0.105, 0.77)
    underside = bm.faces.new([bm.verts.new(p) for p in reversed(square(ROOF_HALF, EAVES + 0.09))])
    _kit.paint(bm, _kit.weathered(0.25), [underside])
    uv, _ = _kit.layers(bm)
    for loop in underside.loops:
        loop[uv].uv = loop.vert.co.xy
    return _kit.to_object(bm, "bell-frame", smooth=False)


def roof_rings():
    return [square(r, z) for r, z in (
        (ROOF_HALF, EAVES + 0.09), (ROOF_HALF, EAVES + 0.135),
        (0.49, 2.84), (0.07, 3.13), (0.07, TOP))]


def build_roof():
    bm = _kit.new_bmesh()
    tar = _kit.linear("#50555c")
    _, verts = loft_rings(bm, roof_rings(), tar)
    cap_face(bm, verts[-1], tar)
    box_uv(bm)
    return _kit.to_object(bm, "felt", smooth=False)


def build_bell():
    bm = _kit.new_bmesh()
    # Turn back beneath the lip so the kart sees into the mouth.
    profile = [(0.047, 2.51), (0.047, 2.445), (0.129, 2.403),
               (0.164, 2.22), (0.212, 2.144), (0.249, 2.118),
               (0.249, 2.088), (0.218, 2.088), (0.125, 2.25)]
    rings = [[(r * math.cos(i * math.pi / 6), r * math.sin(i * math.pi / 6), z)
              for i in range(12)] for r, z in reversed(profile)]
    faces = _shapes.loft(bm, rings, lambda i, j: (0, 0), cap_start=True)
    _kit.paint(bm, _kit.linear("#826343"), faces)
    clapper = _shapes.tube(bm, [Vector((0, 0, z)) for z in (1.97, 2.005, 2.05, 2.08, 2.26)],
                           [0.03, 0.06, 0.06, 0.02, 0.02], 8, cap_start=True)
    _kit.paint(bm, _kit.STEEL, clapper)
    return _kit.to_object(bm, "market-bell", smooth=42.0)


def build_ring():
    bm = _kit.new_bmesh()
    # A bent staple cast into the lower lift captures a hanging iron ring.
    staple = [Vector((x, 0, z)) for x, z in (
        (0.20, 0.976), (0.265, 0.976), (0.291, 0.94),
        (0.265, 0.905), (0.20, 0.905))]
    _shapes.tube(bm, staple, 0.014, 6, hint=Vector((0, 1, 0)))
    # Wrap a round bar around the staple, with the joint at the back.
    rings = []
    for i in range(17):
        angle = i * math.pi / 8
        radial = Vector((0, math.cos(angle), math.sin(angle)))
        center = Vector((0.253, 0, 0.833)) + radial * 0.101
        rings.append([center + (radial * math.cos(j * math.pi / 3)
                                - Vector((1, 0, 0)) * math.sin(j * math.pi / 3)) * 0.015
                      for j in range(6)])
    _shapes.loft(bm, rings, lambda i, j: (0, 0))
    _kit.paint(bm, _kit.STEEL)
    return _kit.to_object(bm, "tether", smooth=True)


def build_stand_in():
    bm = _kit.new_bmesh()

    def solid(rings):
        _shapes.loft(bm, rings, lambda i, j: (0, 0), cap_start=True, cap_end=True)

    z = 0
    for half, top in (LOWER, MIDDLE, UPPER):
        solid([square(half, z), square(half, top)])
        z = top
    solid([square(SHAFT_FOOT, z), square(SHAFT_TOP, SHAFT_END),
           square(0.48, SILL - 0.1), square(0.48, SILL)])
    for x in (-POST, POST):
        for y in (-POST, POST):
            solid([square(0.045, SILL, x, y), square(0.045, EAVES, x, y)])
    solid([square(0.19, 2.088), square(0.09, EAVES)])
    solid([square(0.55, EAVES - 0.11), *roof_rings()[:2], square(0.07, TOP)])
    return bm


def build() -> _kit.Model:
    rng = random.Random(SEED)
    concrete = _kit.concrete()
    parts = [
        _kit.Part(build_step(rng, LOWER[0], 0, LOWER[1], 0.94, 0.6), concrete),
        _kit.Part(build_step(rng, MIDDLE[0], LOWER[1], MIDDLE[1], 1.04, 0.4), concrete),
        _kit.Part(build_step(rng, UPPER[0], MIDDLE[1], UPPER[1], 0.98, 0.3), concrete),
        _kit.Part(build_repair(), concrete),
        _kit.Part(build_shaft(), concrete),
        _kit.Part(build_ring(), _kit.coat(0.39)),
        _kit.Part(build_frame(), _kit.timber()),
        _kit.Part(build_bell(), _kit.coat(0.48)),
        _kit.Part(build_roof(), _kit.Finish("mineral", 5)),  # kit felt
    ]
    return _kit.Model(NAME, SIZE, CAP, parts, build_stand_in(), ao_distance=0.3)
