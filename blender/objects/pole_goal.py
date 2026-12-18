"""Peeled hazel poles lashed across the lawn. Approach from Blender -Y."""

from math import pi, sin

from mathutils import Vector

from . import _kit
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import tube
from ._square import facet

SIZE = (2.62, 1.42, 0.2)
BARK = linear("#8d8075")
ASH = linear("#dbc9a8")
END = linear("#efdfbe")
HEMP = linear("#706258")


def pole(bm, shadow, path, radii, phase, bar=False):
    path = [Vector(p) for p in path]
    faces = tube(bm, path, radii, 6, bar, True, hint=Vector((0, 1, 0)), phase=phase)
    start = path[0] if bar else path[0] + Vector((0, 0, 0.002))
    tube(shadow, [start, path[-1]], 0.047, 5, bar, True, hint=Vector((0, 1, 0)))
    _, tint = _kit.layers(bm)
    for i, face in enumerate(faces[:12]):
        for loop in face.loops:
            p = loop.vert.co
            # Leave two torn ribbons of bark and the dark end in the turf.
            k = (i + (3 if phase else 0)) % 6
            bark = 0.82 if k == 1 or (k == 4 and i < 6) else 0.07
            color = mix(ASH, BARK, bark + 0.11 * sin(31 * p.x + 11 * p.z))
            loop[tint] = (*mul(color, 0.7 if p.z < 0.01 else 1), 1)
            if not bar and p.z < 0.01:
                loop.vert.co.z = 0
    _kit.paint(bm, END, faces[12:])
    if not bar:
        for index in (0, 9):
            face = faces[index]
            face.normal_update()
            a, b, c, d = [v.co + face.normal * 0.001 for v in face.verts]
            facet(bm, [a, b, d.lerp(c, 0.61)], [BARK, BARK, ASH])

    # The flush-cut shoot scars follow the plane of the peeled facet.
    for index in (0 if phase else 1, 10):
        f = faces[index]
        f.normal_update()
        a, b, c, d = [v.co for v in f.verts]
        p = a.lerp(d, 0.41).lerp(b.lerp(c, 0.41), 0.5) + f.normal * 0.002
        u, v = (b - a) * 0.36, (d - a).normalized() * 0.032
        facet(bm, [p - u, p - v, p + u, p + v], [BARK, ASH, BARK, BARK])


def lashing(bm, x):
    # Exposed runs of the square lashing. The turns pass over the crossbar
    # on the south and under the upright on the north.
    for i in range(3):
        slope = 1 if i < 2 else -1
        shift = (i - 0.5) * 0.017 if i < 2 else 0
        a = Vector((x + shift - slope * 0.034, -0.064, 1.203))
        b = Vector((x + shift + slope * 0.034, -0.064, 1.3))
        center = a.lerp(b, 0.5)
        center.y = -0.095 + slope * 0.004
        edge = Vector((0.008, 0, -slope * 0.004))
        for low, high in ((a, center), (center, b)):
            facet(bm, [low - edge, low + edge, high + edge, high - edge],
                  [HEMP, BARK, BARK, HEMP])
        # Behind the junction the strands bunch at the back of the post.
        a.x = x + shift - slope * 0.011
        b.x = x + shift + slope * 0.011
        a.y = b.y = 0.074 + slope * 0.002
        facet(bm, [a - edge, a + edge, b + edge, b - edge],
              [HEMP, BARK, BARK, HEMP], True)


def build():
    wood, ties, shadow = (_kit.new_bmesh() for _ in range(3))
    for sign in (-1, 1):
        x = sign * 1.2
        pole(wood, shadow, [(x, 0, 0), (x + 0.012, 0.009, 0.68),
                            (x, 0.037, 1.398 if sign < 0 else 1.378)],
             [0.05, 0.046, 0.041], pi / 6 if sign == 1 else 0)
        lashing(ties, x)
    pole(wood, shadow, [(-1.305, -0.042, 1.251), (-0.19, -0.038, 1.234),
                        (1.305, -0.042, 1.253)], [0.046, 0.043, 0.047], pi / 6, True)
    parts = [part(wood, "Peeled hazel", _kit.timber(), 63),
             part(ties, "Garden twine", _kit.coat(0.09))]
    return _kit.Model("pole-goal", SIZE, 140, parts, shadow, 0.018, cull=False)
