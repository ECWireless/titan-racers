"""Nine pressed sacks of soil. The middle one on top is half emptied."""

import random

import bmesh

from . import _crates, _kit
from ._hall import UP, part

SIZE = (1.2, 0.5, 0.9)
HESSIAN = _kit.linear("#b49b75")
TWILL = _kit.linear("#cdc1aa")
SOIL = _kit.linear("#4d3c32")


def sack(bm, earth, rng, row, layer):
    center = 0.397 * row
    base = layer * 0.165
    open_sack = layer == 2 and row == 0
    color = _kit.mul(_kit.mix(HESSIAN, TWILL, rng.random()), 0.7 if (row + layer) % 3 == 0 else 1)
    uv, tint = _kit.layers(bm)
    # Three full sections between two pinched, sewn ends. The corners
    # stand out where the stitching pulls against the weight of the fill.
    profile = [(1, 0), (0.77, -0.74), (0, -1), (-0.77, -0.74),
               (-1, 0), (-0.78, 0.76), (0, 1), (0.78, 0.76)]
    rings = []
    for i, y in enumerate((-0.447, -0.344, 0, 0.348, 0.446)):
        full = i not in (0, 4)
        x = center + rng.uniform(-0.008, 0.008)
        h = 0.17 if not open_sack else [0.048, 0.061, 0.091, 0.145, 0.135][i]
        offset = rng.uniform(-0.038, 0.038) if not full else 0
        ring = []
        for u, v in (profile if full else [(1, 0), (0, 0), (-1, 0)]):
            px = x + u * rng.uniform(0.189, 0.207)
            py = y + (rng.uniform(-0.023, 0.023) if full else -y * rng.uniform(0, 0.048))
            z = base + h * 0.49 + offset + v * h * 0.55 + rng.uniform(-0.009, 0.009)
            ring.append(bm.verts.new((max(-0.6, min(px, 0.6)), py, max(0, min(z, 0.5)))))
        rings.append(ring)

    def sew(verts, tone):
        f = bm.faces.new(verts)
        for loop in f.loops:
            x, y, z = loop.vert.co
            loop[uv].uv = (x + z * 0.5, y)
            loop[tint] = (*_kit.mul(color, tone), 1)

    for i in (1, 2):
        a, b = rings[i:i + 2]
        for j in range(8):
            k = (j + 1) % 8
            if open_sack and i == 1 and j in (5, 6):
                continue
            sew([a[j], a[k], b[k], b[j]], 0.91 if j in (0, 3) else 1)
    for i, end in [(1, 0), (3, 4)]:
        ring, seam = rings[i], rings[end]
        for j in range(8):
            k = (j + 1) % 8
            # At the seam, one triangle and a quad close each quarter.
            near, far = (0, 1, 2, 1)[j // 2], (1, 2, 1, 0)[j // 2]
            verts = [ring[j], ring[k]]
            if j not in (0, 4):
                verts.append(seam[far])
            if j not in (3, 7):
                verts.append(seam[near])
            sew(verts if end else verts[::-1], 0.73 if j in (0, 3, 4, 7) else 0.98)
        for a, b in zip(seam, seam[1:]):
            u, v = a.co.copy(), b.co.copy()
            u.y *= 1.006
            v.y *= 1.006
            u.z += 0.009
            v.z += 0.009
            sew([a, b, bm.verts.new(v), bm.verts.new(u)] if end else
                [b, a, bm.verts.new(u), bm.verts.new(v)], 0.59)
    if open_sack:
        edge = rings[1][5:8] + rings[2][5:8][::-1]
        ridge = []
        for v in edge:
            x, y, z = v.co
            ridge.append(bm.verts.new((0.67 * x + 0.038 * (y + 0.4),
                                       -0.17 + 0.68 * (y + 0.17) + x * 0.24,
                                       z + rng.uniform(0.014, 0.045))))
        for i in range(6):
            j = (i + 1) % 6
            sew([edge[i], edge[j], ridge[j], ridge[i]], 1.19)
            fan = [ridge[i].co, ridge[j].co, (0.013, -0.155, 0.409)]
            _crates.face(earth, fan, [(p[0], p[1]) for p in fan], _kit.mul(SOIL, rng.uniform(0.66, 1.13)), UP)
        # One flap doubled back onto the still full end.
        fold = [bm.verts.new((v.co.x + 0.014, v.co.y + rng.uniform(0.131, 0.173),
                              0.475 + rng.uniform(-0.02, 0.014))) for v in ridge[3:]]
        for i in (0, 1):
            sew([ridge[i + 4], ridge[i + 3], fold[i], fold[i + 1]], 1.26)


def build():
    cloth, earth, shadow = (_kit.new_bmesh() for _ in range(3))
    rng = random.Random(547)
    for layer in range(3):
        for row in (-1, 0, 1):
            sack(cloth, earth, rng, row, layer)
    for row in (-1, 0, 1):
        x = 0.397 * row
        _crates.board(shadow, (x - 0.193, -0.401, 0), (x + 0.193, 0.401, 0.484 if row else 0.418),
                      1, HESSIAN, skip="-z")
    # Sample each side of a crease separately for the visibility cut.
    bmesh.ops.triangulate(cloth, faces=list(cloth.faces))
    parts = [part(cloth, "Sewn hessian", _kit.cloth(_kit.CLOTH_BURLAP), 87),
             part(earth, "Potting soil", _kit.concrete())]
    return _kit.Model("sack-pile", SIZE, 600, parts, shadow, 0.075)
