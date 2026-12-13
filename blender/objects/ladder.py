"""A wooden single ladder, 3 m, worn: two stiles with their edges rubbed
round, ten round rungs (one replaced by a squared batten of paler new wood),
and one stile split along its grain and bound with a wrap of wire.

Modelled upright, its face toward the front; the game leans it on a wall at
75 degrees, so both faces and both edges are seen.
"""

from __future__ import annotations

import math

import bmesh
from mathutils import Vector

from . import _kit
from ._shapes import loft, tube

NAME = "ladder"
SIZE = (0.42, 3.0, 0.1)  # the game's x, y, z (m)
CAP = 700

LENGTH = 3.0
STILE_WIDTH = 0.025  # across the ladder (x)
STILE_DEPTH = 0.070  # front to back (y)
STILE_ROUND = 0.006  # the worn radius on its long edges
OUTSIDE = 0.2050  # each stile's outer face, from the centre (the wire wrap stands 4 mm proud)
RUNGS = 10
RUNG_DIAMETER = 0.028
FIRST_RUNG = 0.25
RUNG_PITCH = 0.28
RUNG_SIDES = 6
REPLACED = 6  # the batten, counting rungs from the foot (0-based)
BATTEN = 0.027  # its square section
# The split stile (-x), the split's reach, and the wire bound over it.
SPLIT = (1.02, 1.58)
WRAP = (1.27, 1.33)
WIRE = 0.0018

WOOD = _kit.weathered(0.55, 0.92)
WORN = _kit.weathered(0.3, 1.02)  # rungs' tops rubbed back to the wood
NEW_WOOD = _kit.mix(_kit.HARDWOOD, _kit.linear("#e3c48f"), 0.5)
END_GRAIN = _kit.mul(WOOD, 0.62)
WIRE_COLOR = _kit.linear("#8a8f93")


def profile(cx: float, inflate: float = 0.0, arc=(0, 1, 2)):
    """The stile's section round from its outer front corner, with each
    point's outward normal: four flats joined by quarter-rounds."""
    hw, hd, r = STILE_WIDTH / 2 + inflate, STILE_DEPTH / 2 + inflate, STILE_ROUND + inflate
    points = []
    for qx, qy in ((1, -1), (1, 1), (-1, 1), (-1, -1)):
        # Each corner's arc runs counter-clockwise seen from above.
        start = math.atan2(qy, qx) - math.pi / 4
        for k in arc:
            a = start + k * math.pi / 4
            n = Vector((math.cos(a), math.sin(a), 0.0))
            c = Vector((cx + qx * (hw - r), qy * (hd - r), 0.0))
            points.append((c + n * r, n))
    return points


def build_stile(side: int):
    """One stile, on side -1 or +1, as a straight sweep of its section."""
    cx = side * (OUTSIDE - STILE_WIDTH / 2)
    section = profile(cx)
    bm = _kit.new_bmesh()
    rings = [[p + Vector((0, 0, z)) for p, _ in section] for z in (0.0, LENGTH)]
    perimeter = [0.0]
    for (a, _), (b, _) in zip(section, section[1:] + section[:1]):
        perimeter.append(perimeter[-1] + (b - a).length)
    loft(bm, rings, lambda i, j: (i * LENGTH, perimeter[j]), cap_start=True, cap_end=True)
    _kit.paint(bm, WOOD)
    ob = _kit.to_object(bm, f"stile{side:+d}", smooth=True)
    normals = [n for _, n in section]
    set_normals(ob, lambda v, face: face.normal if abs(face.normal.z) > 0.9 else normals[v % len(section)])
    return ob


def set_normals(ob, normal_of):
    """Custom corner normals: `normal_of(vertex_index, polygon)`."""
    mesh = ob.data
    out = []
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            out.append(normal_of(mesh.loops[li].vertex_index, poly))
    mesh.normals_split_custom_set([tuple(n) for n in out])


def build_split():
    """The split: a dark line along the outer face of the -x stile, a hair
    proud of it so its shadowing fades into the face either side."""
    x = -OUTSIDE - 0.0006
    bm = _kit.new_bmesh()
    uv_layer, _ = _kit.layers(bm)
    # Across the face (y), wandering a little along its length.
    lines = [-0.005, 0.0, 0.005]
    zs = [SPLIT[0] + (SPLIT[1] - SPLIT[0]) * t / 4 for t in range(5)]
    wander = [0.0, 0.003, 0.002, -0.002, -0.001]
    grid = [[bm.verts.new((x, -0.008 + w + dy, z)) for dy in lines] for z, w in zip(zs, wander)]
    for i in range(len(zs) - 1):
        for j in range(len(lines) - 1):
            f = bm.faces.new([grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]])
            for loop in f.loops:
                loop[uv_layer].uv = (loop.vert.co.z, loop.vert.co.y + STILE_DEPTH / 2)
    bm.normal_update()
    for f in bm.faces:
        if f.normal.x > 0:
            f.normal_flip()
    _kit.paint(bm, WOOD)
    ob = _kit.to_object(bm, "split", smooth=True)
    # Dark down the crack, open at the strip's edges.
    depth = {0: 1.0, 1: 0.3, 2: 1.0}
    _kit.set_shade(ob, [depth[i % len(lines)] for i in range(len(ob.data.vertices))])
    return ob


def build_rungs():
    bm = _kit.new_bmesh()
    inner = OUTSIDE - STILE_WIDTH
    worn_faces = []
    for k in range(RUNGS):
        if k == REPLACED:
            continue
        z = FIRST_RUNG + k * RUNG_PITCH
        r = RUNG_DIAMETER / 2
        path = [Vector((x, 0.0, z)) for x in (-inner, -inner + 0.035, inner - 0.035, inner)]
        faces = tube(bm, path, [r, r * 0.97, r * 0.97, r], RUNG_SIDES, hint=Vector((0, 0, 1)), phase=math.pi / RUNG_SIDES)
        # The rung's worn middle, where boots stand, on its upper faces.
        worn_faces += [f for f in faces if f.calc_center_median().z > z and abs(f.calc_center_median().x) < inner - 0.04]
    _kit.paint(bm, WOOD)
    _kit.paint(bm, WORN, worn_faces)
    return _kit.to_object(bm, "rungs", smooth=True)


def build_rung_ends():
    """Each rung's end grain, wedged flush in the stiles' outer faces."""
    bm = _kit.new_bmesh()
    uv_layer, _ = _kit.layers(bm)
    for k in range(RUNGS):
        if k == REPLACED:
            continue
        z = FIRST_RUNG + k * RUNG_PITCH
        for side in (-1, 1):
            x = side * (OUTSIDE + 0.0004)
            ring = []
            for j in range(RUNG_SIDES):
                a = 2 * math.pi * j / RUNG_SIDES + math.pi / RUNG_SIDES
                ring.append(bm.verts.new((x, math.cos(a) * RUNG_DIAMETER / 2, z + math.sin(a) * RUNG_DIAMETER / 2)))
            f = bm.faces.new(ring)
            f.normal_update()
            if f.normal.x * side < 0:
                f.normal_flip()
            for loop in f.loops:
                loop[uv_layer].uv = (loop.vert.co.y, loop.vert.co.z)
    _kit.paint(bm, END_GRAIN)
    return _kit.to_object(bm, "rung-ends", smooth=False)


def build_batten():
    """The replaced rung: a squared batten of paler new wood, a little askew."""
    bm = _kit.new_bmesh()
    inner = OUTSIDE - STILE_WIDTH
    z = FIRST_RUNG + REPLACED * RUNG_PITCH
    h = BATTEN / 2
    tilt = 0.004
    path = [(-inner, -tilt), (-inner + 0.04, -tilt * 0.6), (inner - 0.04, tilt * 0.6), (inner, tilt)]
    rings = []
    for x, dz in path:
        rings.append([Vector((x, cy, z + dz + cz)) for cy, cz in ((-h, -h), (h, -h), (h, h), (-h, h))])
    xs = [x for x, _ in path]
    loft(bm, rings, lambda i, j: (xs[i] + inner, j * BATTEN))
    _kit.paint(bm, NEW_WOOD)
    return _kit.to_object(bm, "batten", smooth=False)


def build_wrap():
    """A wrap of wire over the split: turns standing proud round the stile."""
    bm = _kit.new_bmesh()
    cx = -(OUTSIDE - STILE_WIDTH / 2)
    turns = 3
    zs = [WRAP[0] + (WRAP[1] - WRAP[0]) * t / (2 * turns) for t in range(2 * turns + 1)]
    rings = []
    for i, z in enumerate(zs):
        # Without the arcs' middles, the chords must clear the worn corners.
        lift = WIRE * (2.0 if i % 2 else 1.45)
        rings.append([p + Vector((0, 0, z)) for p, _ in profile(cx, lift, arc=(0, 2))])
    loft(bm, rings, lambda i, j: (zs[i], j * 0.01))
    _kit.paint(bm, WIRE_COLOR)
    return _kit.to_object(bm, "wrap", smooth=True)


def build_stand_in():
    bm = bmesh.new()

    def block(x0, x1, y0, y1, z0, z1, ends=True):
        verts = bmesh.ops.create_cube(bm, size=1.0)["verts"]
        for v in verts:
            v.co = Vector((x0 if v.co.x < 0 else x1, y0 if v.co.y < 0 else y1, z0 if v.co.z < 0 else z1))
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.normal_update()
        if not ends:
            caps = [f for f in faces if abs(f.normal.x) > 0.9]
            bmesh.ops.delete(bm, geom=caps, context="FACES_ONLY")

    for side in (-1, 1):
        x0, x1 = sorted((side * OUTSIDE, side * (OUTSIDE - STILE_WIDTH)))
        block(x0, x1, -STILE_DEPTH / 2, STILE_DEPTH / 2, 0.0, LENGTH)
    inner = OUTSIDE - STILE_WIDTH
    r = RUNG_DIAMETER / 2
    for k in range(RUNGS):
        z = FIRST_RUNG + k * RUNG_PITCH
        block(-inner, inner, -r, r, z - r, z + r, ends=False)
    return bm


def build() -> _kit.Model:
    timber = _kit.timber()
    parts = [
        _kit.Part(build_stile(-1), timber),
        _kit.Part(build_stile(1), timber),
        _kit.Part(build_split(), timber),
        _kit.Part(build_rungs(), timber),
        _kit.Part(build_rung_ends(), timber),
        _kit.Part(build_batten(), timber),
        _kit.Part(build_wrap(), _kit.coat(0.5), shadow_floor=0.5),
    ]
    return _kit.Model(
        name=NAME,
        size=SIZE,
        cap=CAP,
        parts=parts,
        stand_in=build_stand_in(),
        ao_distance=0.06,
        ground=False,
        cull=False,
    )
