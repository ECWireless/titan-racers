"""The orchard's long picking crates, standing around the lime."""

import math
import random

from mathutils import Vector

from . import _crates, _kit

SIZE = (0.80, 0.34, 0.36)
CAP = 340
X, Y = SIZE[0] / 2, SIZE[2] / 2
RIM = 0.30
BED = 0.289
BOARD = 0.016
POST = 0.058
SIDE = Y - 0.001


def case(rng, age, repair, color):
    wood, load = _kit.new_bmesh(), _kit.new_bmesh()
    inside = _kit.mul(color, 0.13)
    low = rng.uniform(0.065, 0.081)
    high = rng.uniform(0.207, 0.224)
    rows = [(0, low), (low + 0.019, high - 0.037), (high, RIM)]

    def timber():
        return _kit.weathered(age + rng.uniform(-0.15, 0.15), rng.uniform(0.82, 1.08))

    for side in (-1, 1):
        for end in (False, True):
            # In section each opening has a sunlit sill and the fruit
            # in shadow sloping back to it from under the next slat.
            width = Y - POST if end else X
            outer = X if end else SIDE
            inner = outer - BOARD
            out = Vector((side, 0, 0) if end else (0, side, 0))

            def point(u, d, z):
                return Vector((side * d, u, z) if end else (u, side * d, z))

            def strip(bm, a, b, tint, normal, span=width):
                corners = [(-span, a), (span, a), (span, b), (-span, b)]
                points = [point(u, *p) for u, p in corners]
                uv = [(u, z if a[1] != b[1] else d) for u, (d, z) in corners]
                face = _crates.face(bm, points, uv, tint, normal)
                # Bleach the upper edges, darken the fruit under the rails.
                _, paint = _kit.layers(bm)
                for loop in face.loops:
                    if loop.vert.co.z > a[1] + 0.001:
                        loop[paint] = (*_kit.mul(tint, 0.26 if bm == load else 1.18), 1.0)

            up = Vector((0, 0, 1))
            # The end posts close the long slats' ends. The opening
            # beneath the carrying rail is wide enough for a gloved hand.
            rail = width if end else X - 0.033
            for sign in (-1, 1):
                c, d = sorted((sign * rail, sign * (SIDE if end else X)))
                corners = [(c, 0), (d, 0), (d, RIM), (c, RIM)]
                points = [point(u, outer, z) for u, z in corners]
                _crates.face(wood, points, [(z, u) for u, z in corners], _kit.mul(timber(), 0.72), out)
            rails = [(0, 0.199), (0.243, RIM)] if end else rows
            for i, (bottom, top) in enumerate(rails):
                tone = timber()
                if not end and side < 0 and i == repair:
                    tone = _kit.linear("#d6bc8e")
                strip(wood, (outer, bottom), (outer, top), tone, out, rail)
                strip(wood, (outer, top), (inner, top), _kit.mul(tone, 1.2), up,
                      SIDE - BOARD if end and top == RIM else width)
                if top == RIM:
                    strip(wood, (inner, BED), (inner, RIM), _kit.mul(tone, 0.64), -out,
                          SIDE - BOARD if end else X - BOARD)
                else:
                    next_z = rails[i + 1][0]
                    strip(load, (inner, top), (outer, next_z), inside, out)
                    if end:
                        for sign in (-1, 1):
                            pts = [point(sign * width, d, z) for d, z in
                                   [(outer, top), (inner, top), (outer, next_z)]]
                            _crates.face(wood, pts, [(p.z, p.x) for p in pts], tone, Vector((0, -sign, 0)))
                if not end:
                    # A flat dab of iron at either post, just off the grain.
                    for sign in (-1, 1):
                        x = sign * (rail - rng.uniform(0.014, 0.023))
                        z = (bottom + top) / 2 + rng.uniform(-0.009, 0.009)
                        pts = [point(x + dx, Y, z + dz) for dx, dz in
                               [(-0.005, 0), (0, -0.005), (0.005, 0), (0, 0.005)]]
                        _crates.face(wood, pts, [(p.x, p.z) for p in pts], _kit.STEEL, out)

    # The apple print brings its own bright highlights. Leave only the
    # color in deep shade visible through the slats and between crowns.
    uv = [(x * (X - BOARD), y * (SIDE - BOARD)) for x, y in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]
    _crates.face(load, [Vector((*p, BED)) for p in uv], uv, inside, Vector((0, 0, 1)))
    return [
        _kit.Part(_kit.to_object(wood, "rails and posts", smooth=False), _kit.timber()),
        _kit.Part(_kit.to_object(load, "lower apples", smooth=False), _kit.cloth()),
    ]


def harvest(rng, color, blush, crest, russet):
    bm = _kit.new_bmesh()
    normals = []
    stalk = _kit.new_bmesh()
    uv, tint = _kit.layers(bm)
    order = sorted(range(len(crest)), key=crest.__getitem__)
    for k, h in enumerate(crest):
        # Nest the two rows together, staggering the seams between apples.
        sign = -1 if k % 2 else 1
        x = (k // 2 - 2) * 0.142 + sign * 0.005 + rng.uniform(-0.009, 0.009)
        y = sign * rng.uniform(0.058, 0.081)
        radius = rng.uniform(0.073, 0.079)
        spin = rng.random() * math.tau
        stem = k in order[:2]
        tall = k in order[-3:]
        lean = 0 if stem else rng.uniform(0.002, 0.012)
        dx, dy = lean * math.cos(spin), lean * math.sin(spin)
        skin = _kit.mul(color, rng.uniform(0.72, 1.22))
        cheek = rng.random() * math.tau
        strength = rng.uniform(0.14, 0.27)

        # Keep the longer arc facing the long sides, with some variation
        # in how each apple lies. Three high apples get 28 faces, the rest 20.
        rotation = 0.42 * math.sin(spin)

        def point(angle, scale, rise):
            a = rotation + angle
            c, s = math.cos(a), math.sin(a)
            r = radius * scale
            p = (x + r * c + dx * rise, y + r * s + dy * rise, BED + h * rise)
            vert = bm.verts.new(p)
            # Smooth ellipsoid normals, with a little lift at the bed.
            up = (0.02 + rise * 0.81) * radius / h - scale * (dx * c + dy * s) / h
            normals.append(Vector((scale * c, scale * s, up)).normalized())
            return vert

        base = [point((i - 0.5) * math.tau / 8, 1, 0) for i in range(8)]
        if tall:
            shoulder = [
                point(i * math.tau / 8, 0.91, 0.50) if i % 4 == 0 else point(i * math.tau / 8, 0.73, 0.74)
                for i in range(8)
            ]
            crown = [point(0, 0.52, 0.88), point(math.pi, 0.52, 0.88), point(0, 0, 1)]
            for i in range(8):
                bm.faces.new((base[i - 1], base[i], shoulder[i - 1]))
                bm.faces.new((shoulder[i - 1], base[i], shoulder[i]))
                bm.faces.new((shoulder[i - 1], shoulder[i], crown[0 if i in (0, 1, 2, 7) else 1]))
            for i in range(2):
                mid = shoulder[2 + 4 * i]
                bm.faces.new((crown[i], mid, crown[2]))
                bm.faces.new((mid, crown[1 - i], crown[2]))
        else:
            shoulder = [point(i * math.tau / 6, 0.76, 0.73) for i in range(6)]
            crown = [point(0, 0, 1)]
            # Join six shoulders to eight points at the bed. Two shoulders
            # each span a pair of edges, one on either side of the fruit.
            for i, j in enumerate((0, 1, 1, 2, 3, 4, 4, 5)):
                bm.faces.new((base[i], base[(i + 1) % 8], shoulder[j]))
            for j, i in enumerate((1, 3, 4, 5, 7, 0)):
                bm.faces.new((shoulder[j], base[i], shoulder[(j + 1) % 6]))
                bm.faces.new((shoulder[j - 1], shoulder[j], crown[0]))
        if stem:
            z = BED + h
            tip = stalk.verts.new((x + 0.009 * math.cos(spin), y + 0.009 * math.sin(spin), z + 0.014))
            foot = [stalk.verts.new((x + 0.003 * math.cos(a), y + 0.003 * math.sin(a), z - 0.005))
                    for a in (0, math.tau / 3, 2 * math.tau / 3)]
            for i in range(3):
                stalk.faces.new((foot[i - 1], foot[i], tip))

        # A streak of the ground color shows through on one cheek.
        # Let the game light turn the surface from rim to crown.
        for vert in base + shoulder + crown:
            p = vert.co
            angle = math.atan2(p.y - y, p.x - x) - cheek
            patch = max(0, math.cos(angle)) ** 3
            amount = strength * patch * (0.8 + 0.2 * math.cos(6 * angle))
            if vert == crown[-1]:
                amount = 0.04
            tone = _kit.mix(skin, blush, amount)
            if stem and vert in crown:
                tone = _kit.mul(tone, 0.93)
            for loop in vert.link_loops:
                loop[uv].uv = (p.x, p.y)
                loop[tint] = (*tone, 1.0)

    ob = _kit.to_object(bm, "apple crowns")
    ob.data.normals_split_custom_set_from_vertices(normals)
    _kit.paint(stalk, _kit.linear("#513726"))
    # The plain finish's fine grain gives russets their matte bloom.
    finish = _kit.cloth() if russet else _kit.coat(0.08)
    return [
        _kit.Part(ob, finish, shadow_floor=0.92),
        _kit.Part(_kit.to_object(stalk, "stem"), _kit.coat(0.08)),
    ]


def build(name, seed, age, repair, color, blush, crest, russet=False):
    rng = random.Random(seed)
    parts = case(rng, age, repair, color)
    parts.extend(harvest(rng, color, _kit.linear(blush), crest, russet))
    shadow = _kit.new_bmesh()
    _crates.board(shadow, (-X, -Y, 0), (X, Y, RIM), 0, _kit.SILVER)
    # The apples can hide every sample on the bed while leaving much of
    # it visible between them. All hidden faces have been omitted by hand.
    return _kit.Model(name, SIZE, CAP, parts, shadow, ao_distance=0.055, ground=True, cull=False)
