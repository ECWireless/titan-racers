"""A full burlap sack of about 25 kg, standing: slumped wide at its foot,
creased up into a neck tied with twine, the gathered top flopped over to
one side, and a sewn patch of darker sacking on its front.

Modelled dense and smooth, then cut down by Blender's decimation, which
keeps triangles where the creases are and spends few on the broad belly.
"""

from __future__ import annotations

import math
import random

import bmesh
from mathutils import Vector

from . import _kit
from ._shapes import frame, loft, tube

NAME = "sack"
SIZE = (0.5, 0.7, 0.4)  # the game's x, y, z (m)
CAP = 500

# A 50 x 80 cm sack (flat, empty) holding about 25 kg of grain or potatoes.
# Body profile, ground up: height, half-width across (x), half-depth (y).
BODY = [
    (0.000, 0.186, 0.146),
    (0.012, 0.210, 0.168),
    (0.040, 0.222, 0.180),
    (0.090, 0.222, 0.182),
    (0.170, 0.214, 0.178),
    (0.250, 0.208, 0.172),
    (0.310, 0.198, 0.164),
    (0.360, 0.176, 0.148),
    (0.400, 0.140, 0.120),
    (0.435, 0.098, 0.088),
    (0.465, 0.062, 0.058),
    (0.490, 0.040, 0.039),
    (0.510, 0.031, 0.030),  # the neck, under the twine
]
NECK_Z = 0.514
TWINE_RADIUS = 0.0035
# The gathered top above the twine: a centreline flopping over toward +x,
# with the half-sizes of its flattened section (in the bend, across it).
TOP = [
    ((0.000, 0.0, 0.520), 0.031, 0.031),
    ((0.002, 0.0, 0.538), 0.042, 0.048),
    ((0.012, 0.0, 0.566), 0.044, 0.062),
    ((0.034, 0.0, 0.592), 0.036, 0.072),
    ((0.066, 0.0, 0.606), 0.030, 0.078),
    ((0.100, 0.0, 0.602), 0.026, 0.082),
    ((0.128, 0.0, 0.582), 0.022, 0.084),
    ((0.146, 0.0, 0.554), 0.016, 0.082),
    ((0.152, 0.0, 0.532), 0.006, 0.074),
]
SIDES = 40
TARGET_TRIANGLES = 415
SEED = 25


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def creases(theta: float, z: float, rng_phases) -> float:
    """Fractional radial bulge: pleats gathering into the neck and running
    down over the shoulders, soft drape folds on the belly, and the side
    seams' ridges where the two panels of sacking are sewn."""
    p1, p2, p3, p4 = rng_phases
    gather = smoothstep(0.22, 0.50, z)
    # Pleats: crisp ridges converging on the neck, each wandering a little.
    pleat = 0.6 * math.sin(7 * theta + p1 + 1.5 * z) + 0.4 * math.sin(11 * theta + p2 - 3 * z)
    pleat = math.copysign(abs(pleat) ** 0.6, pleat)
    # The belly: broad slanting folds where the weight drags the cloth.
    belly = 0.5 * math.sin(3 * theta + 11 * z + p3) + 0.5 * math.sin(5 * theta - 15 * z + p4)
    seam = sum(math.exp(-(((theta - c + math.pi) % (2 * math.pi) - math.pi) / 0.08) ** 2) for c in (0.0, math.pi))
    return gather * 0.3 * pleat + (1 - gather) * 0.03 * belly + 0.03 * seam * (1 - gather)


def body_point(theta, z, a, b, centre, phases):
    u, v = frame(Vector((0, 0, 1)), Vector((0, 1, 0)))
    k = 1 + creases(theta, z, phases)
    return centre + u * (a * math.cos(theta) * k) + v * (b * math.sin(theta) * k)


def body_centre(z):
    # The weight slumps the belly a little toward -x and the front.
    return Vector((-0.006 * math.sin(math.pi * min(z, 0.5) / 0.5), -0.006 * math.sin(math.pi * min(z, 0.5) / 0.5), z))


def build_body(phases):
    bm = _kit.new_bmesh()
    rings = []
    fine = []
    # Resample the body profile finely so the decimation has shape to keep.
    for (z0, a0, b0), (z1, a1, b1) in zip(BODY, BODY[1:]):
        steps = 2
        for s in range(steps):
            t = s / steps
            fine.append((z0 + (z1 - z0) * t, a0 + (a1 - a0) * t, b0 + (b1 - b0) * t))
    fine.append(BODY[-1])
    for z, a, b in fine:
        centre = body_centre(z)
        rings.append([body_point(2 * math.pi * j / SIDES, z, a, b, centre, phases) for j in range(SIDES)])
    # The gathered top: sections across a centreline that bends over.
    path = [Vector(p) for p, _, _ in TOP]
    for i, (p, a, b) in enumerate(TOP):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        u, v = frame(t, Vector((0, 1, 0)))
        ring = []
        for j in range(SIDES):
            theta = 2 * math.pi * j / SIDES
            pleat = math.sin(9 * theta + phases[0] + i * 0.4) * 0.5 + math.sin(13 * theta + phases[1]) * 0.25
            k = 1 + 0.28 * pleat * min(1.0, i / 2)
            ring.append(Vector(p) + u * (a * math.cos(theta) * k) + v * (b * math.sin(theta) * k))
        rings.append(ring)
    # UV: metres around (at the belly's girth) and up along the cloth.
    lengths = [0.0]
    for r0, r1 in zip(rings, rings[1:]):
        lengths.append(lengths[-1] + (sum((p1 - p0).length for p0, p1 in zip(r0, r1)) / SIDES))
    girth = 1.25
    loft(bm, rings, lambda i, j: (girth * j / SIDES, lengths[i]), cap_start=True, cap_end=True)
    _kit.paint(bm, _kit.SACKING)
    return _kit.to_object(bm, "sack-body", smooth=True)


PATCH_JITTER = [0.04, -0.06, 0.02, 0.07, -0.03, -0.05, 0.05]


def build_patch(phases):
    """A square of darker sacking sewn on the front, a little askew: its
    middle stands off the cloth, its hemmed edges sit down on it."""
    bm = _kit.new_bmesh()
    uv_layer, _ = _kit.layers(bm)
    rows, cols = 3, 3
    grid = []
    for r in range(rows + 1):
        row = []
        for c in range(cols + 1):
            s, t = c / cols, r / rows
            # Cut by hand: its edges a little out of true.
            s += PATCH_JITTER[(r * 7 + c * 3) % len(PATCH_JITTER)] * (r in (0, rows))
            t += PATCH_JITTER[(r * 5 + c * 11) % len(PATCH_JITTER)] * (c in (0, cols))
            theta = math.radians(70 + 30 * s + 5 * t)  # about the front (-y)
            z = 0.12 + 0.11 * t + 0.014 * s
            a, b = profile_at(z)
            centre = body_centre(z)
            p = body_point(theta, z, a, b, centre, phases)
            out = p - centre
            out.z = 0
            edge = r in (0, rows) or c in (0, cols)
            row.append(bm.verts.new(p + out.normalized() * (0.002 if edge else 0.0045)))
        grid.append(row)
    for r in range(rows):
        for c in range(cols):
            f = bm.faces.new([grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]])
            for loop in f.loops:
                loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.z)
    bm.normal_update()
    # Faces must point away from the body.
    for f in bm.faces:
        if f.normal.y > 0:
            f.normal_flip()
    _kit.paint(bm, _kit.SACKING_DARK)
    ob = _kit.to_object(bm, "sack-patch", smooth=True)
    # The hem's stitching shades its edge.
    _kit.set_shade(ob, [0.8 if (i // (cols + 1)) in (0, rows) or (i % (cols + 1)) in (0, cols) else 1.0
                        for i in range(len(ob.data.vertices))])
    return ob


def profile_at(z):
    for (z0, a0, b0), (z1, a1, b1) in zip(BODY, BODY[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            return a0 + (a1 - a0) * t, b0 + (b1 - b0) * t
    return BODY[-1][1], BODY[-1][2]


def build_twine():
    """Twine round the neck, and the knot's loose end hanging down the front."""
    bm = _kit.new_bmesh()
    neck = BODY[-1]
    turns = 8
    rings = []
    for j in range(turns + 1):
        a = 2 * math.pi * (j % turns) / turns
        out = Vector((math.cos(a), math.sin(a), 0.0))
        centre = Vector((out.x * (neck[1] + 0.002), out.y * (neck[2] + 0.002), NECK_Z))
        # Its section counter-clockwise seen along the loop's direction.
        rings.append([centre + (out * math.cos(b) - Vector((0, 0, 1)) * math.sin(b)) * TWINE_RADIUS
                      for b in (2 * math.pi * k / 3 for k in range(3))])
    girth = 2 * math.pi * neck[1]
    loft(bm, rings, lambda i, j: (girth * i / turns, j * 0.007))
    # Weld the loop's seam (its two ends meet exactly); UVs stay per corner.
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    tail = [Vector((0.006, -neck[2] - 0.004, NECK_Z)), Vector((0.012, -neck[2] - 0.016, NECK_Z - 0.02)), Vector((0.010, -neck[2] - 0.030, NECK_Z - 0.055))]
    tube(bm, tail, [TWINE_RADIUS, TWINE_RADIUS, TWINE_RADIUS * 0.8], 3, cap_end=True)
    _kit.paint(bm, _kit.mul(_kit.HARDWOOD, 0.7))
    return _kit.to_object(bm, "sack-twine", smooth=True)


def build_stand_in():
    bm = bmesh.new()
    rings = []
    for z, a, b in [(0.0, 0.215, 0.17), (0.18, 0.222, 0.18), (0.36, 0.18, 0.15), (0.51, 0.032, 0.031), (0.60, 0.07, 0.07)]:
        rings.append([bm.verts.new((math.cos(2 * math.pi * j / 8) * a, math.sin(2 * math.pi * j / 8) * b, z)) for j in range(8)])
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(8):
            k = (j + 1) % 8
            bm.faces.new([r0[j], r0[k], r1[k], r1[j]])
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return bm


def build() -> _kit.Model:
    rng = random.Random(SEED)
    phases = [rng.uniform(0, 2 * math.pi) for _ in range(4)]
    body = build_body(phases)
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    decimate = body.modifiers.new("decimate", "DECIMATE")
    decimate.ratio = TARGET_TRIANGLES / tris
    decimate.use_collapse_triangulate = True
    _kit.apply_modifiers(body)
    # Decimation may nudge the foot a hair through the ground, and may leave
    # a sliver folded edge-on in a crease: collapse those.
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for v in bm.verts:
        v.co.z = max(v.co.z, 0.0)
    for collapsed in range(9):
        bm.normal_update()
        folded = [f for f in bm.faces if f.normal.dot(sum((v.normal for v in f.verts), Vector())) < 0.3]
        if not folded:
            break
        if collapsed == 8:
            raise ValueError(f"sack: {len(folded)} folded faces left")
        bmesh.ops.collapse(bm, edges=[min(folded[0].edges, key=lambda e: e.calc_length())], uvs=True)
    bm.to_mesh(body.data)
    bm.free()
    burlap = _kit.cloth(_kit.CLOTH_BURLAP)
    return _kit.Model(
        name=NAME,
        size=SIZE,
        cap=CAP,
        parts=[
            _kit.Part(body, burlap),
            _kit.Part(build_patch(phases), burlap),
            _kit.Part(build_twine(), _kit.cloth()),
        ],
        stand_in=build_stand_in(),
        ao_distance=0.15,
    )
