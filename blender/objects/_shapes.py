"""Shared shape builders on bmesh: lofts through rings and swept profiles."""

from __future__ import annotations

import math

from mathutils import Vector

from ._kit import layers


def loft(bm, rings, uv, closed=True, cap_start=False, cap_end=False):
    """Quads through `rings` (lists of points, each the same length). `uv(i, j)`
    gives ring i's point j its UV in metres; on a closed ring j runs to
    len(ring) for the seam's far side. Caps are single faces. Returns the
    faces made. Faces face outward when each ring runs counter-clockwise seen
    from ahead (looking back along the direction the rings advance)."""
    uv_layer, _ = layers(bm)
    count = len(rings[0])
    verts = [[bm.verts.new(p) for p in ring] for ring in rings]
    faces = []
    span = count if closed else count - 1
    for i in range(len(rings) - 1):
        for j in range(span):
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


def tube(bm, path, radius, sides, uv_scale=1.0, cap_start=False, cap_end=False, hint=Vector((0, 0, 1)), phase=0.0):
    """A round tube along a polyline, `radius` a number or a list per point.
    UV u runs along it in metres, v around."""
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
        lambda i, j: (lengths[i] * uv_scale, 2 * math.pi * mean * j / sides),
        cap_start=cap_start,
        cap_end=cap_end,
    )
