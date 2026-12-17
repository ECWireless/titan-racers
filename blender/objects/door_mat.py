"""A worn coir mat with the morning's post slipping over its near edge."""

from math import cos, sin
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._hall import UP, part
from ._kit import linear, mix

SIZE = (0.75, 0.016, 0.45)
EDGE = -0.153
ROOT = linear("#867c70")
COIR = linear("#c8b997")
STRAW = linear("#eeddb5")
WORN = linear("#faebc9")
INK = linear("#555a62")


def pile_rows(rng):
    # Two splayed tracks, pressed deepest under each heel and ball.
    rows = []
    for j, (left, right) in enumerate([(0, 0), (0.4, 0), (1, 0.8), (0.6, 0.5),
                                       (0.9, 0.7), (1, 1), (0.2, 0.7), (0, 0)]):
        row = []
        spread = 0.077 + j * 0.008
        for i, x in enumerate((-0.36, -spread, 0, spread, 0.365)):
            wear = (0, left, 0, right, 0)[i]
            edge = i in (0, 4) or j in (0, 7)
            y = EDGE + 0.053 * j
            if j not in (0, 7):
                y += rng.uniform(-0.018, 0.018)
            elif j == 7 or x < -0.11 or x > 0.22:
                y += rng.uniform(-0.0012, 0.0012)
            z = (0.0124 if edge else 0.011) - 0.003 * wear
            x += rng.uniform(-0.0006, 0.0006) if i in (0, 4) else rng.uniform(-0.019, 0.019)
            row.append(Vector((x, y, z + rng.uniform(-0.0008, 0.0008))))
        rows.append(row)

    return rows


def bristles(bm, rows, rng):
    _, tint = _kit.layers(bm)
    # Broken rows of dark roots fading into straw tips. Enlarge the kit's
    # grain to about 1 cm across and skew it with the lay of each row.
    for near, far in zip(rows, rows[1:]):
        for i in range(4):
            points = [near[i], near[i + 1], far[i + 1], far[i]]
            lean = rng.uniform(-0.19, 0.19)
            uv = [(x * 0.55 + lean * y, y * 0.34) for x, y, z in points]
            f = face(bm, points, uv, COIR, UP)
            for k, loop in enumerate(f.loops):
                wear = min(1, max(0, (0.011 - loop.vert.co.z) / 0.003))
                base = mix(ROOT if k < 2 else STRAW, COIR, rng.uniform(0, 0.63))
                loop[tint] = (*mix(base, WORN, wear), 1)


def cut_edge(bm, rows):
    uv, tint = _kit.layers(bm)
    # A dark cut edge below the tips, with no binding on top.
    for side in (rows[0], [r[-1] for r in rows], rows[-1][::-1], [r[0] for r in rows[::-1]]):
        foot = (side[0] + side[-1]) / 2
        foot.z = 0
        ends = [Vector((v.x, v.y, 0)) for v in (side[0], side[-1])]
        rim = [ends[0], *side, ends[1]]
        for a, b in zip(rim, rim[1:]):
            points = [foot, b, a]
            f = bm.faces.new([bm.verts.new(v) for v in points])
            for loop in f.loops:
                x, y, z = loop.vert.co
                loop[uv].uv = (x + y, z)
                loop[tint] = (*mix(ROOT, COIR, 0.45 if z else 0), 1)


def loose_tips(tufts, rows, rng):
    # Short clumps lean over the next row and break the silhouette.
    for j, row in enumerate(rows):
        for i in range(8):
            p = row[i // 2].lerp(row[i // 2 + 1], (i % 2 + rng.uniform(0.1, 0.9)) / 2)
            if p.y < -0.005 and -0.11 < p.x < 0.23:
                continue
            p.z += 0.0007
            reach = rng.uniform(0.01, 0.025)
            if i in (0, 7) and j % 2:
                side = 1 if i else -1
                p = row[-1 if i else 0] + UP * 0.0007
                tip = p + Vector((0.009 * side, -reach, 0.001))
            else:
                tip = p + Vector((rng.uniform(-0.016, 0.016), -reach, 0.002))
            width = rng.uniform(0.01, 0.02) * (-1 if i == 7 else 1)
            points = [p, tip, p + Vector((width, 0, 0))]
            color = STRAW if j == 0 or rng.random() < 0.22 else ROOT
            face(tufts, points, [(x, y) for x, y, z in points], color, UP)

    for i in range(8):
        p = rows[0][0].lerp(rows[1][0], i / 9)
        p.z += 0.0005
        tip = Vector((rng.uniform(-0.375, -0.37), p.y - rng.uniform(0.006, 0.023), 0.002))
        points = [p, tip, p + Vector((0, 0.006, 0))]
        face(tufts, points, [(x, y) for x, y, z in points], STRAW if i % 2 else COIR, UP)


def letter(bm, x, y, angle, height, paper, stamp):
    # Split the paper and any ink at the edge so the projecting half
    # bends down to the floor. The two envelopes fall at different angles.
    def patch(a, b, low, high, color, lift=0):
        corners = [(x + u * cos(angle) - v * sin(angle), y + u * sin(angle) + v * cos(angle))
                   for u, v in [(a, low), (b, low), (b, high), (a, high)]]
        for side in (-1, 1):
            points = []
            for i, (u, v) in enumerate(corners):
                p, q = corners[i - 1]
                if (v - EDGE) * (q - EDGE) < 0:
                    points.append((p + (u - p) * (EDGE - q) / (v - q), EDGE))
                if (v - EDGE) * side >= 0:
                    points.append((u, v))
            if points:
                xyz = [(u, v, height + lift + min(0, v - EDGE) * 0.18) for u, v in points]
                face(bm, xyz, points, color, UP)

    patch(-0.09, 0.09, -0.052, 0.052, paper)
    patch(0.055, 0.081, 0.017, 0.043, stamp, 0.0006)
    for i, end in enumerate((0.023, 0.037, 0.014)):
        row = 0.006 - i * 0.01
        patch(-0.032, end, row, row + 0.0026, INK, 0.0006)


def build():
    pile, tufts, mail, shadow = (_kit.new_bmesh() for _ in range(4))
    rng = Random(357)
    rows = pile_rows(rng)
    bristles(pile, rows, rng)
    cut_edge(pile, rows)
    loose_tips(tufts, rows, rng)
    letter(mail, 0.126, -0.151, -0.23, 0.0133, linear("#b4cbd7"), linear("#84495e"))
    letter(mail, 0.006, -0.076, 0.23, 0.0153, linear("#f6ebcd"), linear("#496d73"))
    board(shadow, (-0.363, EDGE, 0), (0.375, 0.225, 0.012), 0, ROOT, skip="-z")
    parts = [part(pile, "Coir", _kit.cloth(_kit.CLOTH_GRAIN)),
             part(tufts, "Tips", _kit.cloth(_kit.CLOTH_GRAIN)),
             part(mail, "Post", _kit.coat(0.08))]
    # Neither a tuft nor the post should shade an entire row of pile.
    for detail in parts[1:]:
        detail.object.visible_shadow = False
    return _kit.Model("door-mat", SIZE, 170, parts, shadow, 0.004)
