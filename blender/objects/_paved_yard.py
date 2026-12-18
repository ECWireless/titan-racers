"""Thrown pots, planting compost and the yard's smallest flowers."""

from math import cos, sin, tau

from . import _kit
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import frame
from ._square import facet, turned

CLAY = linear("#c39793")
LIME = linear("#e5d2be")
DAMP = linear("#947e79")
STEM = linear("#88a682")


def compost(rim):
    """Fill right to the return, with the heap off center and above the edge."""
    bm = _kit.new_bmesh()
    _, tint = _kit.layers(bm)
    edge = [bm.verts.new(p) for p in rim]
    peak = bm.verts.new((0.061, 0.034, rim[0].z + 0.018))
    for i, v in enumerate(edge):
        f = bm.faces.new([edge[i - 1], v, peak])
        for loop in f.loops:
            scale = 1.3 if loop.vert == peak else 0.93 + 0.13 * sin(i * 4)
            loop[tint] = (*mul(linear("#605650"), scale), 1)
    return part(bm, "Potting compost", _kit.soil(), True)


def planter(profile, washes, *, sharp, stamp=None, sides=10):
    """Split at the foot ring and under the lip, keeping the roll smooth."""
    bm = _kit.new_bmesh()
    faces = turned(bm, profile, sides, [])
    _, tint = _kit.layers(bm)
    for i, face in enumerate(faces):
        course, j = divmod(i, sides)
        if course in sharp:
            face.edges[0].smooth = False
        for k, loop in enumerate(face.loops):
            row = course + (k >= 2)
            angle = tau * (j + (k in (1, 2))) / sides
            bloom = washes[row] * (0.69 + 0.31 * sin(3 * angle + row))
            color = mix(CLAY, LIME, bloom) if row else mix(DAMP, CLAY, 0.29 + 0.19 * cos(angle * 5))
            loop[tint] = (*color, 1)
        if course == stamp:
            # A wheel stamp pressed into the shoulder of the fig pot.
            a, b, c, d = [v.co for v in face.verts]
            face.normal_update()
            n = face.normal
            mid = (a + b + c + d) * 0.25 + n * 0.001
            across, rise = (b - a) * 0.25, (d - a) * 0.39
            facet(bm, [mid - across, mid - rise, mid + across, mid + rise],
                  [DAMP, LIME, DAMP, mul(DAMP, 0.64)])
    soil = compost([f.verts[3].co for f in faces[-sides:]])
    clay = part(bm, "Salt bloom on terracotta", _kit.coat(0.13), True)
    return [clay, soil]


def bud(bm, bottom, tip, waist, radius, sides, colors, phase):
    """Two smooth fans meet around the widest part of a fruit or spike."""
    u, v = frame(tip - bottom)
    center = bottom.lerp(tip, waist)
    low, high = bm.verts.new(bottom), bm.verts.new(tip)
    rim = []
    for i in range(sides):
        a = phase + i * tau / sides
        rim.append(bm.verts.new(center + (u * cos(a) + v * sin(a)) * radius))
    _, tint = _kit.layers(bm)
    for i, p in enumerate(rim):
        for pole, a, b, color in ((low, p, rim[i - 1], colors[0]),
                                  (high, rim[i - 1], p, colors[2])):
            face = bm.faces.new([pole, a, b])
            for loop in face.loops:
                loop[tint] = (*(color if loop.vert == pole else colors[1]), 1)


def flower(bm, center, normal, radius, count, phase):
    """White rays and a raised butter-yellow eye."""
    u, v = frame(normal)
    ivory, white = linear("#efe5c9"), linear("#fffef8")
    for j in range(count):
        a = phase + tau * j / count
        axis = (u * cos(a) + v * sin(a)) * radius
        edge = normal.cross(axis) * (2.63 / count)
        tip = center + axis * (0.96 + 0.07 * sin(a * 4)) + normal * 0.003
        facet(bm, [center, tip - edge, tip + edge], [ivory, white, white])
    p = center + normal * 0.003
    u, v = u * radius * 0.26, v * radius * 0.26
    facet(bm, [p - u - v, p + u - v, p + u + v, p - u + v],
          [linear("#d4ad62")] * 2 + [linear("#ffe48e")] * 2)
