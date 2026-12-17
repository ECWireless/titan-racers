"""A loose single mattress on its long edge. Karts hit the -X ticking."""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear, mix, mul

SIZE = (0.30, 0.90, 1.90)
CREAM = linear("#f7efd9")
YELLOWED = linear("#e8d9b9")
BLUE = linear("#9aabb8")
CORD = linear("#59718b")
BUTTON = linear("#435769")
GRASS = linear("#ccc7a4")
STAIN = linear("#c9b993")
SCUFF = linear("#fff9e8")
FLAX = linear("#ded0af")
BRASS = linear("#c9b884")
PITCH = 0.112
STRIPE = 0.030
ROLL = 0.05
# Place the bends at stripe edges so the ticking meets the boxing.
STOPS = (-0.9, -0.601, 0.041, 0.601, 0.9)


def hem(y, top):
    # The top dips between two high spots. The handles lie in the hollow.
    levels = (0.839, 0.850, 0.823, 0.845, 0.834) if top else (0.053, 0.05, 0.073, 0.05, 0.057)
    for a, b, h, k in zip(STOPS, STOPS[1:], levels, levels[1:]):
        if y <= b:
            return h + (k - h) * (y - a) / (b - a)


def patch(bm, verts, colors, side=1):
    _, tint = _kit.layers(bm)
    f = bm.faces.new(verts[::side])
    for loop, color in zip(f.loops, colors[::side]):
        loop[tint] = (*color, 1)


def applique(bm, points, color, out):
    return face(bm, points, [(0, 0)] * len(points), color, out)


def ticking(bm, trim, side, normals):
    out = Vector((side, 0, 0))

    def point(y, z, depth, dy=0, dz=0):
        # Keep the normal field independent of the long, narrow stripe
        # triangles. Only the cloth inside a button's hollow turns in.
        normals.append(Vector((side, dy, dz)).normalized())
        return bm.verts.new((side * depth, y, z))

    def column(y, levels, inward=0, scuffed=False):
        def hem_point(top):
            turn = 0.30 if top else -0.24
            return point(y, hem(y, top), 0.132, 0.55 * y if abs(y) == 0.9 else 0, turn)

        row = [hem_point(False)]
        if scuffed:
            row.append(point(y + 0.006 * sin(12 * y + 0.75 + side), 0.15, 0.149))
        for h in levels:
            u = y + 0.008 * sin(12 * y + 5 * h + side)
            z = h + 0.011 * sin(8 * y + h) - 0.012 * (1 - y * y)
            depth = 0.15 if h < 0.4 else 0.146 + 0.004 * cos(13 * y + side)
            if abs(y) == 0.9:
                row.append(point(y, z, 0.132, 0.55 * y))
            elif inward:
                # The flanking stripe forms the left or right lip of
                # each hollow. Crosscuts stop the pinch within 45 mm.
                row.extend((point(u, z - 0.045, depth, 0, 0.068),
                            point(u + inward * 0.002, z, depth - 0.004, inward * 0.32),
                            point(u, z + 0.045, depth, 0, -0.068)))
            else:
                row.append(point(u, z, depth, 0, (z - 0.45) * 0.24))
        return [*row, hem_point(True)]

    def dye(v, blue):
        _, y, z = v.co
        cloth = mix(CREAM, YELLOWED, (1 - y * y) * sin(z * 3.5))
        color = BLUE if blue else cloth
        if z < 0.09:
            color = mix(color, GRASS, 0.45 + 0.15 * cos(18 * y))
        if side < 0:
            # Dye the weave directly so the wear follows the stripes
            # without loose flecks or a hard outline.
            wet = max(0, 1 - ((y - 0.442) / 0.125) ** 2 - ((z - 0.610) / 0.098) ** 2)
            color = mix(color, STAIN, wet * (0.20 if blue else 0.95))
            for u, h in ((-0.345, 0.142), (0.103, 0.164)):
                rub = max(0, 1 - ((y - u) / 0.135) ** 2 - ((z - h) / 0.062) ** 2)
                color = mix(color, SCUFF, rub * (0.34 if blue else 0.85))
        return color

    def sew(verts, blue=False):
        patch(bm, verts, [dye(v, blue) for v in verts], side)

    def strip(a, b, blue=False):
        # Walk the two edges in height order. The outer edge of a stripe
        # can skip the button crosscuts on its inner edge.
        i = j = 0
        while i + 1 < len(a) or j + 1 < len(b):
            if j + 1 == len(b) or (i + 1 < len(a) and
                                    a[i].co.z + a[i + 1].co.z < b[j].co.z + b[j + 1].co.z):
                sew([a[i], b[j], a[i + 1]], blue)
                i += 1
            else:
                sew([a[i], b[j], b[j + 1]], blue)
                j += 1

    def tie(a, b):
        p = (a[1].co + b[1].co) / 2 - out * 0.018
        button = point(p.y, p.z, abs(p.x))
        ring = [*a[::-1], *b]
        shade = mul(dye(button, False), 0.55)
        for i, v in enumerate(ring):
            prev = ring[i - 1]
            patch(bm, [prev, v, button],
                  [dye(prev, False), dye(v, False), shade], side)
        # Each little cloth-covered square has twisted on its own tie.
        twist = 0.64 * sin(p.y * 12 + p.z * 7 + side)
        points = [p + out * 0.0115 + Vector((0, 0.019 * cos(t), 0.02 * sin(t)))
                  for t in (twist + i * tau / 4 for i in range(4))]
        cap = applique(trim, points, BUTTON, out)
        _, tint = _kit.layers(trim)
        for loop in cap.loops:
            amount = 0.5 + 25 * (loop.vert.co.z - p.z)
            loop[tint] = (*mix(BUTTON, BLUE, amount), 1)

    # Each pair of single stripes frames one or two staggered tufts.
    # Extra crosscuts on the west face localize the stain and scuffs.
    previous = column(-0.9, (0.39,))
    for j in range(8):
        center = (2 * j - 7) * PITCH
        levels = (0.224, 0.68) if j % 2 else (0.45,)
        scuffed = side < 0 and j in (2, 4)
        inner = []
        for direction in (-1, 1):
            y = center + direction * (PITCH - STRIPE) / 2
            near = column(y, levels, -direction, scuffed)
            inner.append(near)
            cuts = (0.224, levels[-1])
            if scuffed:
                cuts = (0.11, 0.163, 0.232, 0.45)
            if side < 0 and (j, direction) in ((5, 1), (6, -1)):
                cuts = (*cuts, 0.54, 0.635, 0.74) if j == 6 else (0.224, 0.53, 0.62, 0.68, 0.73)
            far = column(y + direction * STRIPE, cuts)
            if direction < 0:
                strip(previous, far)
                strip(far, near, True)
            else:
                strip(near, far, True)
                previous = far

        a, b = inner
        start = 1
        if scuffed:
            sew([a[0], b[0], b[1], a[1]])
            start = 2
        for i in range(start, len(a) - 1, 3):
            sew([a[i - 1], b[i - 1], b[i], a[i]])
            tie(a[i:i + 3], b[i:i + 3])
        sew([a[-2], b[-2], b[-1], a[-1]])
    strip(previous, column(0.9, (0.39,)))


def boxing(bm, trim):
    # Walk the lower edge, end, upper edge and foot. Two tangents at
    # each corner turn the welt around the square corner of the ticking.
    path = []
    for s in (1, -1):
        for station in STOPS[::s]:
            y = s * station
            h = hem(station, s < 0)
            if y == -0.9:
                path.append((s * y, h, -s, -0.32 * s))
            path.append((s * y, h, 0 if abs(y) < 0.9 else s * y * 0.36, -s))
            if y == 0.9:
                path.append((s * y, h, s, -0.32 * s))

    edges = []
    for side in (-1, 1):
        def ring(depth, roll):
            return [bm.verts.new((side * depth, y + dy * roll * 0.98, h + dz * roll))
                    for y, h, dy, dz in path]

        shoulder, cord, edge = ring(0.132, 0), ring(0.119, 0.032), ring(0.097, ROLL)
        edges.append(edge)
        for i, p in enumerate(path):
            cloth = CREAM if p[1] > 0.1 else GRASS
            corners = [shoulder[i - 1], shoulder[i], cord[i], cord[i - 1]]
            if path[i - 1][:2] == p[:2]:
                corners.pop(0)
            previous = CREAM if path[i - 1][1] > 0.1 else GRASS
            patch(bm, corners, [previous, cloth, mul(cloth, 0.65), mul(previous, 0.65)][-len(corners):], -side)
            patch(bm, [cord[i - 1], cord[i], edge[i], edge[i - 1]],
                  [CORD, CORD, BLUE, BLUE], -side)

    a, b = edges
    for i, p in enumerate(path):
        cloth = GRASS if p[1] < 0.1 else FLAX
        previous = GRASS if path[i - 1][1] < 0.1 else FLAX
        patch(bm, [a[i - 1], a[i], b[i], b[i - 1]], [previous, cloth, cloth, previous])

        # Two narrow rows of blue stitching around the boxing. Skip the
        # short arcs where the welts fold over the thread at each corner.
        if path[i - 1][:2] != p[:2]:
            start, end = a[i - 1].co, a[i].co
            along = end - start
            normal = Vector((0, along.z, -along.y)).normalized()
            for x in (-0.066, 0.066):
                points = [start.lerp(end, t) + Vector((x + 0.097 + dx, 0, 0)) + normal * 0.0005
                          for dx, t in ((-0.006, 0.025), (-0.006, 0.975), (0.006, 0.975), (0.006, 0.025))]
                for point in points:
                    point.z = min(0.9, max(0, point.z))
                applique(trim, points, BLUE, normal)


def handles(bm, side):
    # Loops of folded webbing lie nearly flat when the bed is on edge.
    for center in (-0.295, 0.295):
        prev = None
        for along, lift in ((-0.12, 0), (-0.092, 0.0055), (0.088, 0.0055), (0.12, 0)):
            y = center + along
            z = hem(y, side > 0) + side * (ROLL + lift)
            row = [bm.verts.new((x + 0.003 * sin(y * 20), y, z)) for x in (-0.022, 0.022)]
            if prev:
                color = CORD if abs(along) > 0.09 else BLUE
                patch(bm, [*prev, *row[::-1]], [color, color, CORD, CORD], side)
            prev = row


def vents(bm, side):
    normal = Vector((0, side, 0))
    for z in (0.29, 0.59):
        center = Vector((0, side * 0.9495, z))
        for radius, count, color in ((0.022, 5, BRASS), (0.012, 4, BUTTON)):
            pts = [center + Vector((radius * cos(i * tau / count), 0, radius * sin(i * tau / count)))
                   for i in range(count)]
            applique(bm, pts, color, normal)
            center += normal * 0.0005


def build():
    cloth, rim, trim, shadow = (_kit.new_bmesh() for _ in range(4))
    normals = []
    for side in (-1, 1):
        ticking(cloth, trim, side, normals)
        handles(trim, side)
        vents(trim, side)
    boxing(rim, trim)
    board(shadow, (-0.14, -0.93, 0), (0.14, 0.93, 0.88), 1, CREAM)
    ticking_part = part(cloth, "Tufted ticking", _kit.coat(0.07), True)
    ticking_part.object.data.normals_split_custom_set_from_vertices(normals)
    ticking_part.shadow_floor = 0.82
    parts = [ticking_part,
             part(rim, "Boxing and piping", _kit.coat(0.08), True),
             part(trim, "Buttons and trim", _kit.coat(0.09))]
    return _kit.Model("mattress-stop", SIZE, 900, parts, shadow, 0.018, ground=False, cull=False)
