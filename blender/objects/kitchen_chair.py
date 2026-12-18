"""A turned ladder-back chair. The sitter faces Blender +Y (game −Z)."""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import loft, tube

SIZE = (0.45, 0.9, 0.45)
LEG = 0.175
OAK = linear("#a39179")
RUSH = linear("#ddbd82")
WORN = linear("#c7b79d")
FIGURE = linear("#796b5c")


def grain(bm, faces, sides, tones, seed, wear=None):
    """Streaks along the lathe axis, continuing across the turned shoulders."""
    _, tint = _kit.layers(bm)
    for i, f in enumerate(faces):
        row, facet = divmod(i, sides)
        for k, loop in enumerate(f.loops):
            station = row + (k >= 2)
            angle = tau * (facet + (k in (1, 2))) / sides
            streak = 0.24 * sin(3 * angle + seed + 0.27 * station)
            tone = tones[row] + streak + 0.12 * cos(4 * angle - seed)
            color = mix(OAK, WORN, wear[station]) if wear else OAK
            loop[tint] = (*mul(color, tone), 1)


def upright(bm, x, y, post=False):
    # The narrow cove at the top of each foot opens into a raised collar.
    # Above the seat, rake the posts back to the acorn finials.
    if post:
        profile = [(0.427, 0.022), (0.856, 0.0145), (0.879, 0.025), (0.9, 0.011)]
        tones, wear = (1, 0.75, 1), (0, 0, 0.8, 0.45)
    else:
        profile = [(0, 0.015), (0.238, 0.019), (0.246, 0.027), (0.384, 0.018)]
        tones, wear = (1, 0.62, 1.09), None
    rings = []
    for h, r in profile:
        cy = y - (0.024 * (h - 0.427) / 0.45 if post else 0)
        rings.append([(x + r * cos(i * tau / 8), cy + r * sin(i * tau / 8), h)
                      for i in range(8)])
    faces = loft(bm, rings, lambda i, j: (0, 0), cap_start=not post, cap_end=post)
    grain(bm, faces[:-1], 8, tones, x * 11 + y * 7, wear)
    _kit.paint(bm, FIGURE, faces[-1:])
    for edge in faces[-1].edges:
        edge.smooth = False


def stretchers(bm):
    # Stagger the tenons where the rails enter the same leg.
    for x in (-LEG, LEG):
        path = [Vector((x, y, 0.159)) for y in (-LEG, LEG)]
        grain(bm, tube(bm, path, 0.014, 4, phase=tau / 8), 4, (0.98,), x * 9)
    for y, h in ((-LEG, 0.135), (LEG, 0.204), (LEG, 0.096)):
        heel = h == 0.096
        xs = (-LEG, 0, LEG) if heel else (-LEG, LEG)
        path = [Vector((x, y, h)) for x in xs]
        faces = tube(bm, path, [0.016, 0.014, 0.016] if heel else 0.014, 4, phase=tau / 8)
        grain(bm, faces, 4, (1, 1), h * 20, (0, 1, 0) if heel else None)


def ladder(bm):
    _, tint = _kit.layers(bm)
    for j, (bottom, depth) in enumerate(((0.505, 0.047), (0.621, 0.056), (0.745, 0.075))):
        rings = []
        for i in range(-2, 3):
            bow = 1 - (i / 2) ** 2
            y = -LEG - (bottom - 0.4) * 0.053 - 0.024 * bow
            low = bottom + 0.013 * bow
            high = bottom + depth + (0.03 + 0.006 * j) * bow
            rings.append([Vector((i * 0.085, y + dy, z)) for dy, z in
                          ((-0.005, low), (0.005, low), (0.005, high), (-0.005, high))])
        faces = loft(bm, rings, lambda i, k: (0, 0))
        for n, f in enumerate(faces):
            for loop in f.loops:
                top = loop.vert.co.z > bottom + 0.04
                color = WORN if j == 2 and n % 4 == 2 else OAK
                tone = (1.13 if top else 0.83) + 0.09 * sin(loop.vert.co.x * 19 + j)
                loop[tint] = (*mul(color, tone), 1)

        # A pair of narrow grain lines on each face, following the bow.
        for side in (-1, 1):
            normal = Vector((0, side, 0))
            a, b = (1, 2) if side > 0 else (0, 3)
            for k in range(2):
                start = (j + side + k) % 3
                level = 0.23 + 0.38 * k + 0.06 * j
                line = [r[a].lerp(r[b], level + 0.04 * sin(i + j)) + normal * 0.0005
                        for i, r in enumerate(rings[start:start + 3])]
                color = mix(FIGURE, OAK, 0.18 + 0.24 * k)
                edge = line[1] + Vector((0, 0, 0.0025 + 0.002 * k))
                for tip in (line[0], line[2]):
                    f = face(bm, [tip, line[1], edge], [(0, 0)] * 3, color, normal)
                    for loop in f.loops:
                        if loop.vert.co == edge:
                            loop[tint] = (*OAK, 1)


def square(r, h):
    return [(-r, -r, h), (r, -r, h), (r, r, h), (-r, r, h)]


def rush(bm, radius, height, count, dip, underside=False):
    """Four triangular fields. Each strand grades from the groove to the crown."""
    _, tint = _kit.layers(bm)
    normal = Vector((0, 0, -1 if underside else 1))
    outer = square(radius, height)
    for i in range(count):
        t = (i + 1) / count
        inner = square(radius * (1 - t), height - dip * t * (2 - t))
        for j in range(4):
            pts = [outer[j - 1], outer[j], inner[j]]
            if i < count - 1:
                pts.append(inner[j - 1])
            f = face(bm, pts, [(x, y) for x, y, z in pts], RUSH, normal)
            tone = (1 - 0.22 * (j % 2)) * (1 - 0.25 * (i % 2))
            for loop in f.loops:
                crest = loop.vert.co.z > (outer[0][2] + inner[0][2]) / 2
                loop[tint] = (*mul(RUSH, tone * (1.19 if crest else 0.67)), 1)
        outer = inner


def seat(wood, pad):
    # Cross section from the inner edge of the oak rails, under them and
    # up the outside. The rush rolls over the projecting rim.
    rails = [(0.148, 0.409), (0.148, 0.36), (0.201, 0.36), (0.21, 0.398)]
    faces = loft(wood, [square(*row) for row in rails], lambda i, j: (0, 0))
    _, tint = _kit.layers(wood)
    for i, f in enumerate(faces):
        color = mix(OAK, WORN, 0.68) if i == 10 else OAK
        for k, loop in enumerate(f.loops):
            tone = (0.81, 0.92, 1)[i // 4] + (0.14 if k < 2 else -0.14)
            loop[tint] = (*mul(color, tone), 1)
    rim = [rails[-1], (0.225, 0.42), (0.219, 0.443), (0.199, 0.45)]
    faces = loft(pad, [square(*row) for row in rim], lambda i, j: (0, 0))
    _, tint = _kit.layers(pad)
    for i, f in enumerate(faces):
        for k, loop in enumerate(f.loops):
            tone = (0.65, 0.91, 1.06, 1)[i // 4 + (k >= 2)]
            loop[tint] = (*mul(RUSH, tone), 1)
    rush(pad, 0.199, 0.45, 12, 0.015)
    rush(pad, 0.148, 0.409, 6, 0.018, underside=True)

    # Groups of binding strands across the rolled edge.
    for x, y in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        normal = Vector((x, y, 0))
        along = Vector((-y, x, 0))
        for u in (-0.162, -0.155, -0.148, 0.148, 0.155, 0.162):
            pts = [normal * r + along * (u + offset) + Vector((0, 0, h))
                   for r, h, offset in ((0.22, 0.443, 0.003), (0.225, 0.422, -0.003),
                                        (0.225, 0.422, 0.002))]
            face(pad, pts, [(0, 0)] * 3, mul(RUSH, 0.53), normal)


def build():
    wood, pad, shadow = (_kit.new_bmesh() for _ in range(3))
    for x in (-LEG, LEG):
        for y in (-LEG, LEG):
            upright(wood, x, y)
            board(shadow, (x - 0.02, y - 0.02, 0), (x + 0.02, y + 0.02, 0.36), 2, OAK)
        upright(wood, x, -LEG, post=True)
        board(shadow, (x - 0.02, -0.216, 0.45), (x + 0.02, -0.16, 0.9), 2, OAK)
    spindles = _kit.new_bmesh()
    stretchers(spindles)
    ladder(wood)
    seat(wood, pad)
    board(shadow, (-0.225, -0.225, 0.36), (0.225, 0.225, 0.45), 0, OAK)
    board(shadow, (-0.155, -0.22, 0.51), (0.155, -0.18, 0.86), 0, OAK)
    parts = [part(wood, "Waxed oak", _kit.coat(0.29), 55),
             part(spindles, "Stretchers", _kit.coat(0.29), True),
             part(pad, "Wrapped rush", _kit.coat(0.09), 62)]
    return _kit.Model("kitchen-chair", SIZE, 700, parts, shadow, 0.035, ground=False, cull=False)
