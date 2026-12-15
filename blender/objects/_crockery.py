"""Turned profiles in millimeters. Spend sides at the lip, fewer at the foot."""

import math

from mathutils import Vector

from . import _kit, _shapes
from ._kit import linear, mul

MILK = linear("#eee8d6")
INK = linear("#254064")
CLAY = linear("#c7ac82")


def turn(bm, profile, base, sharp=(), center=0, lip=0):
    """Each row gives height, radius, sides and the glaze up to that ring.
    Join unequal rings by walking the two sets of edge midpoints in order.
    A pouring lip pulls just the front of the two mouth rings forward."""
    rings = []
    for i, (height, radius, count, color) in enumerate(profile):
        ring = []
        for j in range(count):
            a = math.tau * j / count
            pull = lip if i in (len(profile) - 3, len(profile) - 2) and j == 0 else 0
            ring.append(bm.verts.new(((center + radius * math.cos(a) + pull) / 1000,
                                      radius * math.sin(a) / 1000, height / 1000)))
        if rings:
            prev = rings[-1]
            m, n = len(prev), len(ring)
            u = v = 0
            while u < m or v < n:
                step = (2 * u + 1) * n - (2 * v + 1) * m
                corners = [prev[u % m]]
                if step <= 0:
                    u += 1
                    corners.append(prev[u % m])
                if step >= 0:
                    corners.append(ring[(v + 1) % n])
                corners.append(ring[v % n])
                if step >= 0:
                    v += 1
                _kit.paint(bm, color, [bm.faces.new(corners)])
        rings.append(ring)
    _kit.paint(bm, base, [bm.faces.new(rings[0][::-1])])
    _kit.paint(bm, profile[-1][3], [bm.faces.new(rings[-1])])
    for i in (0, *sharp, -1):
        for a, b in zip(rings[i], rings[i][1:] + rings[i][:1]):
            bm.edges.get((a, b)).smooth = False
    return rings


def loop(bm, path, radius, color, sides=3):
    points = [Vector((x, 0, z)) / 1000 for x, z in path]
    faces = _shapes.tube(bm, points, radius / 1000, sides, hint=Vector((0, 1, 0)))
    _kit.paint(bm, color, faces)


def ware(name, size, cap, bm, radius, height, diagonal=False):
    # Handles reach into opposite corners, leaving room for a round belly.
    if diagonal:
        for v in bm.verts:
            x, y, z = v.co
            v.co = ((x - y) / math.sqrt(2), (x + y) / math.sqrt(2), z)
    shadow = _kit.new_bmesh()
    _shapes.tube(shadow, [Vector((0, 0, 0)), Vector((0, 0, height / 1000))],
                 radius / 1000, 4, True, True, phase=math.pi / 4)
    body = _kit.Part(_kit.to_object(bm, name), _kit.coat(0.65))
    return _kit.Model(name, size, cap, [body], shadow, 0.045, ground=False, cull=False)


def stack(count, size, cap, glaze, edge):
    # The narrow return below each rim is the shadow between nested plates.
    bm = _kit.new_bmesh()
    profile = [(0, 83, 8 if count == 2 else 6, glaze)]
    for i in range(count):
        if i:
            profile.append((20 * i + 1, 105, 7 if count == 2 else 6, mul(glaze, 0.54)))
        profile.append((20 * i + 20, 130 - (i % 2), 12, glaze))
    profile.append((20 * count - 12, 85, 8, glaze))
    rings = turn(bm, profile, mul(glaze, 0.83), sharp=range(1, 2 * count))
    _, tint = _kit.layers(bm)
    for ring in rings[1::2]:
        for vertex in ring:
            for corner in vertex.link_loops:
                corner[tint] = (*edge, 1)
    return ware(f"crock-plates-{count}", size, cap, bm, 127, 20 * count)
