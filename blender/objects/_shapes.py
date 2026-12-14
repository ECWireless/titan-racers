"""Shared shape builders on bmesh: lofts through rings and swept profiles."""

from __future__ import annotations

import math

from mathutils import Vector

from . import _kit
from ._kit import layers


def loft(bm, rings, uv, cap_start=False, cap_end=False):
    """Quads through closed `rings` (lists of points, each the same length).
    `uv(i, j)` gives ring i's point j its UV in meters; j runs to len(ring)
    for the seam's far side. Caps are single faces. Returns the
    faces made. Faces face outward when each ring runs counter-clockwise seen
    from ahead (looking back along the direction the rings advance)."""
    uv_layer, _ = layers(bm)
    count = len(rings[0])
    verts = [[bm.verts.new(p) for p in ring] for ring in rings]
    faces = []
    for i in range(len(rings) - 1):
        for j in range(count):
            k = (j + 1) % count
            quad = [verts[i][j], verts[i][k], verts[i + 1][k], verts[i + 1][j]]
            f = bm.faces.new(quad)
            for loop, (ii, jj) in zip(f.loops, [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]):
                loop[uv_layer].uv = uv(ii, jj)
            faces.append(f)
    caps = []
    if cap_start:
        f = bm.faces.new(list(reversed(verts[0])))
        caps.append((f, 0))
    if cap_end:
        f = bm.faces.new(verts[-1])
        caps.append((f, len(rings) - 1))
    for f, i in caps:
        for loop in f.loops:
            loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.y)
        faces.append(f)
    return faces


def frame(axis: Vector, hint: Vector = Vector((0, 0, 1))):
    """Two unit vectors across `axis`."""
    axis = axis.normalized()
    if abs(axis.dot(hint)) > 0.99:
        hint = Vector((1, 0, 0))
    u = axis.cross(hint).normalized()
    v = axis.cross(u).normalized()
    return u, v


def tube(bm, path, radius, sides, cap_start=False, cap_end=False, hint=Vector((0, 0, 1)), phase=0.0):
    """A round tube along a polyline, `radius` a number or a list per point.
    UV u runs along it in meters, v around."""
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * len(path)
    rings = []
    lengths = [0.0]
    for a, b in zip(path, path[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    for i, p in enumerate(path):
        if i == 0:
            t = path[1] - path[0]
        elif i == len(path) - 1:
            t = path[-1] - path[-2]
        else:
            t = (path[i + 1] - path[i]).normalized() + (path[i] - path[i - 1]).normalized()
        u, v = frame(t, hint)
        ring = []
        for j in range(sides):
            a = phase + 2 * math.pi * j / sides
            ring.append(p + (u * math.cos(a) + v * math.sin(a)) * radii[i])
        rings.append(ring)
    mean = sum(radii) / len(radii)
    return loft(
        bm,
        rings,
        lambda i, j: (lengths[i], 2 * math.pi * mean * j / sides),
        cap_start=cap_start,
        cap_end=cap_end,
    )


def sack_shadow(profile):
    """Closed eight-sided shadow through (height, radius, offset) sections."""

    bm = _kit.new_bmesh()
    rings = [[(x + r * math.cos(j * math.pi / 4), r * 0.94 * math.sin(j * math.pi / 4), z)
              for j in range(8)] for z, r, x in profile]
    loft(bm, rings, lambda i, j: (0, 0), cap_start=True, cap_end=True)
    return bm


def sack_cloth(rings, target, color):
    """Keep the folds where cloth bunches, simplify the taut panels."""

    bm = _kit.new_bmesh()
    lengths = [0]
    sides = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        lengths.append(lengths[-1] + sum((p - q).length for p, q in zip(a, b)) / sides)
    loft(bm, rings, lambda i, j: (1.16 * j / sides, lengths[i]), cap_start=True, cap_end=True)
    _kit.paint(bm, color)
    ob = _kit.to_object(bm, "sacking")
    decimate = ob.modifiers.new("folds", "DECIMATE")
    decimate.ratio = target / sum(len(f.vertices) - 2 for f in ob.data.polygons)
    decimate.use_collapse_triangulate = True
    _kit.apply_modifiers(ob)
    for v in ob.data.vertices:
        v.co.z = max(0, v.co.z)
    return _kit.Part(ob, _kit.cloth(_kit.CLOTH_BURLAP))


def rolled_sack(profile, lean, phase, target, color):
    """Each course of cloth has a height, radius and share of the lip's sag.
    A diagonal tuck doubles the fabric back at the foot under the load."""
    rings = []
    for z, r, sag in profile:
        ring = []
        for j in range(40):
            a = math.tau * j / 40
            t = a + phase
            crease = z - 0.096 - 0.043 * math.sin(2 * t + 0.4)
            tuck = 0.019 * math.exp(-(crease / 0.023) ** 2) * (0.6 + 0.4 * math.cos(3 * t))
            radius = r - tuck + 0.009 * math.sin(3 * t + 9 * z) + 0.006 * math.sin(5 * t - 12 * z)
            lip = 0.018 * math.sin(t) + 0.011 * math.sin(3 * a - phase) + 0.005 * math.cos(6 * t)
            ring.append(Vector((lean * z + radius * math.cos(a), 0.94 * radius * math.sin(a), z + sag * lip)))
        rings.append(ring)
    return sack_cloth(rings, target, color)
