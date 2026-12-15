"""Market crates. The long rails fit between square uprights, with the
short rails set back a little, leaving the posts proud of the slats.
"""

import math
import random

import bmesh
from mathutils import Vector

from . import _kit
from ._shapes import loft, tube

WIDTH = 0.52
BOARD = 0.012
END_GRAIN = 0.63
RIM_WOOD = _kit.weathered(0.36, 1.22)


def face(bm, points, uvs, color, out: Vector):
    """A face through `points` (with UV0 `uvs` in meters), turned to face
    along `out`."""
    uv_layer, tint = _kit.layers(bm)
    verts = [bm.verts.new(p) for p in points]
    f = bm.faces.new(verts)
    f.normal_update()
    if f.normal.dot(out) < 0:
        f.normal_flip()
    for loop in f.loops:
        uv = uvs[verts.index(loop.vert)]
        loop[uv_layer].uv = uv
        loop[tint] = (*color, 1.0)
    return f


def board(bm, lo, hi, grain: int, color, top=None, skip=""):
    """A box from `lo` to `hi`, its grain along axis `grain`: UV0 u along it,
    its end grain darker. `top` paints its top face. `skip` names faces
    pressed against another board ("-y", "+x"), which are never made: the
    cut cannot see that they touch."""
    for axis in range(3):
        for side in (0, 1):
            if "-+"[side] + "xyz"[axis] in skip:
                continue
            a, b = [k for k in range(3) if k != axis]
            corners = []
            for ia, ib in ((0, 0), (1, 0), (1, 1), (0, 1)):
                p = [0.0, 0.0, 0.0]
                p[axis] = (lo, hi)[side][axis]
                p[a] = (lo, hi)[ia][a]
                p[b] = (lo, hi)[ib][b]
                corners.append(Vector(p))
            out = Vector((0, 0, 0))
            out[axis] = 1 if side else -1
            if axis == grain:
                uvs = [(p[a], p[b]) for p in corners]
                tone = _kit.mul(color, END_GRAIN)
            else:
                across = a if b == grain else b
                uvs = [(p[grain], p[across]) for p in corners]
                tone = top if (top is not None and axis == 2 and side == 1) else color
            face(bm, corners, uvs, tone, out)


def frame(rng, depth, height, empty, seed):
    bm = _kit.new_bmesh()
    hx, hy = WIDTH / 2, depth / 2
    post = rng.uniform(0.030, 0.039)
    x, y = hx - post, hy - post
    # Two broad rails or three narrow ones. A deeper opening under the
    # short top rail leaves a grip for carrying the box.
    gap = 0.019 if empty else 0.013
    low = height * rng.uniform(0.24, 0.32)
    high = height * rng.uniform(0.65, 0.71)
    rows = [(0, low), (low + gap, high - gap), (high, height)]
    if seed % 3 == 0 and not empty:
        rows = [(0, height * 0.46), (height * 0.46 + gap, height)]

    def wood():
        return _kit.weathered(rng.uniform(0.18, 0.78), rng.uniform(0.76, 1.03))

    for side in (-1, 1):
        for sy in (-1, 1):
            a, b = sorted((side * x, side * hx))
            c, d = sorted((sy * y, sy * hy))
            board(bm, (a, c, 0), (b, d, height), 2, _kit.mul(wood(), 0.82), top=RIM_WOOD)
        c, d = sorted((side * (hy - BOARD - 0.004), side * (hy - 0.004)))
        for i, (bottom, top) in enumerate(rows):
            tone = _kit.weathered(0.32, 1.23) if side < 0 and i == seed % len(rows) else wood()
            if not empty and height == 0.30 and side < 0 and top == height:
                top -= 0.035  # A low front rail shows the fruit below the phone.
            board(bm, (-x, c, bottom), (x, d, top), 0, tone, top=RIM_WOOD, skip="-x +x")
            if side < 0:
                # Dark square nail heads at the ends of the face boards.
                for nail in (-x + 0.016, x - 0.016):
                    z = (bottom + top) / 2
                    points = [Vector((nail + dx, c - 0.0007, z + dz))
                              for dx, dz in [(-0.005, 0), (0, -0.005), (0.005, 0), (0, 0.005)]]
                    face(bm, points, [(p.x, p.z) for p in points], _kit.STEEL, Vector((0, -1, 0)))
        a, b = sorted((side * (hx - BOARD - 0.005), side * (hx - 0.005)))
        if empty:
            # A hand hole through each end, with the bridge above it.
            tone = wood()
            for lo, hi in [(-y, -0.058), (0.058, y)]:
                board(bm, (a, lo, high), (b, hi, height), 1, tone, top=RIM_WOOD,
                      skip="-y" if lo < 0 else "+y")
            for lo, hi in [(high, high + 0.022), (height - 0.028, height)]:
                board(bm, (a, -0.058, lo), (b, 0.058, hi), 1, tone, top=RIM_WOOD, skip="-y +y")
            ends = [(0, low), (low + gap, high - gap)]
        else:
            ends = [(0, high - 0.038), (high, height)]
        for bottom, top in ends:
            board(bm, (a, -y, bottom), (b, y, top), 1, wood(), top=RIM_WOOD, skip="-y +y")
    # The floor runs between the corner posts, with a short board at
    # either end. Filled boxes hide the upper surface.
    for side in (-1, 1):
        a, b = sorted((side * x, side * (hx - BOARD - 0.005)))
        board(bm, (a, -y, 0), (b, y, 0.014), 1, wood(), skip="-x +x -y +y")
    reach = hy - BOARD - 0.004
    count = 4 if empty else 1
    for i in range(count):
        c = -reach + 2 * reach * i / count
        d = -reach + 2 * reach * (i + 1) / count
        board(bm, (-x, c, 0), (x, d - (0.006 if i < count - 1 else 0), 0.014),
              0, wood(), skip="-x +x")
    timber = _kit.Part(_kit.to_object(bm, "slats and posts", smooth=False), _kit.timber())
    return timber, rows, ends


def fruit_bed(height, rise, color, pattern, rows, ends):
    """Give each gap its own strip so the cut samples inside the opening."""
    bm = _kit.new_bmesh()
    paint = _kit.mul(color, 0.36)
    for axis, rails, reach, inset in [(0, rows, 0.24, 0.164), (1, ends, 0.16, 0.243)]:
        for side in (-1, 1):
            for (_, low), (high, _) in zip(rails, rails[1:]):
                uv = [(-reach, low), (reach, low), (reach, high), (-reach, high)]
                points = [Vector((u, side * inset, z) if axis == 0 else (side * inset, u, z)) for u, z in uv]
                face(bm, points, uv, paint, Vector((0, side, 0) if axis == 0 else (side, 0, 0)))
    for x in (-0.243, 0):
        for y in (-0.164, 0):
            uv = [(x, y), (x + 0.243, y), (x + 0.243, y + 0.164), (x, y + 0.164)]
            points = [Vector((u, v, height + (rise if v == 0 else 0))) for u, v in uv]
            face(bm, points, uv, paint, Vector((0, 0, 1)))
    return _kit.Part(_kit.to_object(bm, "lower layers", smooth=False), _kit.cloth(pattern))


def fruit(bm, p, axis, radius, spin, pear, sides, color, blush):
    # Offset successive rings by half a facet. Apples have a sunken eye
    # at the stem, pears a broad belly pulled into a narrow neck.
    profile = [(0.73, -0.63), (1.03, 0), (0.72, 0.72)]
    if pear:
        profile = [(0.76, -0.65), (1.03, 0), (0.56, 0.92), (0.33, 1.48)]
    u = axis.cross(Vector((0, 1, 0))).normalized()
    v = axis.cross(u)
    _, tint = _kit.layers(bm)
    rings = []
    for i, (width, z) in enumerate(profile):
        ring = []
        for j in range(sides):
            angle = spin + math.tau * (j + 0.5 * (i % 2)) / sides
            radial = u * math.cos(angle) + v * math.sin(angle)
            ring.append(bm.verts.new(p + radius * (width * radial + z * axis)))
        rings.append(ring)
    foot = bm.verts.new(p - axis * (radius * 0.90))
    stem = bm.verts.new(p + axis * (radius * (1.58 if pear else 0.61)))
    light = u * math.cos(spin) + v * math.sin(spin)

    def triangle(a, b, c):
        f = bm.faces.new((a, b, c))
        for loop in f.loops:
            d = (loop.vert.co - p).normalized().dot(light)
            skin = _kit.mix(color, blush, max(0, d) ** 2 * 0.65)
            loop[tint] = (*(_kit.mul(skin, 0.39) if loop.vert == stem else skin), 1.0)

    for j in range(sides):
        k = (j + 1) % sides
        triangle(foot, rings[0][k], rings[0][j])
        for i, (lower, upper) in enumerate(zip(rings, rings[1:])):
            a, b, c, d = lower[j], lower[k], upper[j], upper[k]
            if i % 2:
                triangle(a, b, d)
                triangle(a, d, c)
            else:
                triangle(a, b, c)
                triangle(b, d, c)
        triangle(stem, rings[-1][j], rings[-1][k])
    return stem.co.copy()


def orchard(rng, name, rows, ends):
    phone = name == "apple-crate"
    pear = name == "crate-pears"
    green = name == "crate-green-apples"
    base = _kit.PRODUCE_GREEN if green else _kit.PRODUCE_RED
    pattern = _kit.CLOTH_APPLES + (5 if green else 80 if phone else 97)
    if pear:
        base, pattern = _kit.PRODUCE_PEAR, _kit.CLOTH_PEARS
    bm, stems = _kit.new_bmesh(), _kit.new_bmesh()
    # Five across. Nest a second tier in the hollows between rows.
    places = [(i * 0.093, j * 0.103, False) for j in (-1, 0, 1) for i in range(-2, 3)]
    if pear:
        places = [(i * 0.093, -0.103, False) for i in range(-2, 3)]
        places += [(i * 0.115, y, False) for y in (0, 0.104) for i in (-1.5, -0.5, 0.5, 1.5)]
    if not phone and not pear:
        places += [(x, y, True) for x, y in [(-0.139, -0.051), (-0.046, 0.051),
                                            (0.047, -0.051), (0.14, 0.051)]]
    for i, (x, y, upper) in enumerate(places):
        x += rng.uniform(-0.007, 0.007)
        y += rng.uniform(-0.009, 0.009)
        r = rng.uniform(0.045, 0.050) if not phone else rng.uniform(0.043, 0.049)
        spin = rng.random() * math.tau
        axis = Vector((rng.uniform(-0.65, 0.65), rng.uniform(-0.65, 0.65), 1)).normalized()
        z = rng.uniform(0.223, 0.239)
        if phone:
            z = rng.uniform(0.248, 0.251)
            if i == 7:
                # The timber phone stand rests on the crown of the center apple.
                axis, r, z = Vector((0, 0, 1)), 0.047, 0.266
        elif upper:
            r, z = 0.045, rng.uniform(0.276, 0.282)
        elif pear:
            r = rng.uniform(0.044, 0.049)
            axis = Vector(((-1 if x > 0 else 1) * rng.uniform(0.28, 1.6),
                           rng.uniform(-1.4, 1.4), rng.uniform(0.25, 1))).normalized()
            z = 0.235 + (0.024 if abs(y) < 0.05 else 0) + rng.uniform(-0.005, 0.005)
        tone = base
        if phone and i in (2, 5, 13):
            tone = _kit.mix(_kit.PRODUCE_GREEN, _kit.PRODUCE_PEAR, 0.65)
        if pear:
            tone = _kit.mix(base, _kit.PRODUCE_GREEN, rng.uniform(0.05, 0.75))
        blush = _kit.linear("#e6bd47") if green or pear else _kit.linear("#d95a27")
        color = _kit.mul(tone, rng.uniform(0.87, 1.32))
        sides = 7 if phone else 6 if i < 5 or upper else 5
        at = fruit(bm, Vector((x, y, z)), axis, r, spin, pear, sides, color, blush)
        if (upper or i in (0, 3, 6, 11) or (pear and i in (1, 4, 8))) and at.z < (0.282 if phone else 0.31):
            tube(stems, [at - axis * 0.003, at + axis * 0.017], [0.0026, 0.0016], 3, cap_end=True)
    _kit.paint(stems, _kit.linear("#513726"))
    height, rise = (0.238, 0.009) if phone else (0.222, 0.016 if pear else 0.008)
    return [
        fruit_bed(height, rise, base, pattern, rows, ends),
        _kit.Part(_kit.to_object(bm, "fruit"), _kit.coat(0.44), shadow_floor=0.3),
        _kit.Part(_kit.to_object(stems, "stems"), _kit.coat(0.1)),
    ]


def preserves(rng, bottles):
    glass, lids = _kit.new_bmesh(), _kit.new_bmesh()
    for row in range(3):
        for col in range(4):
            x = (col - 1.5) * 0.116
            y = (row - 1) * 0.101
            phase = rng.random() * math.tau
            n = 5 if bottles else 7
            h = rng.uniform(0.313, 0.329)
            if bottles:
                profile = [(0.044, 0.014), (0.044, h - 0.105), (0.017, h - 0.060), (0.015, h - 0.012)]
                lid = [(0.018, h - 0.012), (0.018, h)]
                color = _kit.linear("#234829")
            else:
                profile = [(0.050, 0.014), (0.050, h - 0.033), (0.042, h - 0.016)]
                lid = [(0.047, h - 0.016), (0.046, h)]
                color = _kit.linear("#731723" if (col + row) % 3 else "#b36414")
            for bm, shape, tone in [(glass, profile, color), (lids, lid, _kit.linear("#d9d2bd"))]:
                rings = []
                for radius, z in shape:
                    angles = [phase + math.tau * i / n for i in range(n)]
                    rings.append([(x + radius * math.cos(a), y + radius * math.sin(a), z) for a in angles])
                faces = loft(bm, rings, lambda i, j: (0, 0), cap_end=bm == lids)
                _kit.paint(bm, _kit.mul(tone, rng.uniform(0.81, 1.17)), faces)
    return [
        _kit.Part(_kit.to_object(glass, "glass"), _kit.coat(0.76)),
        _kit.Part(_kit.to_object(lids, "tin lids", smooth=80.0), _kit.coat(0.4)),
    ]


def build(name, size, cap, seed):
    rng = random.Random(seed)
    empty = name == "crate-empty"
    display = size[1] == 0.33
    height = 0.24 if display else 0.30
    timber, rows, ends = frame(rng, size[2], height, empty, seed)
    parts = [timber]
    if name in ("crate-bottles", "crate-jars"):
        parts.extend(preserves(rng, name == "crate-bottles"))
    elif not empty:
        parts.extend(orchard(rng, name, rows, ends))

    shadow = bmesh.new()
    for v in bmesh.ops.create_cube(shadow, size=1.0)["verts"]:
        v.co = Vector((v.co.x * WIDTH, v.co.y * size[2], (v.co.z + 0.5) * height))
    return _kit.Model(name, size, cap, parts, shadow, ao_distance=0.065)
