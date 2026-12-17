"""A loose linen box cushion standing on its edge, zip on top."""

from math import sin

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mul

SIZE = (0.15, 0.50, 0.50)
FLAX = linear("#d1bd81")
CORD = linear("#eee0b4")
TAPE = linear("#786f56")


def cover(bm):
    # Three stations per side: the long seam bows between the pinches
    # around each corner. Trace the piping twice, 9 mm apart.
    _, tint = _kit.layers(bm)
    outline = []
    for i in range(4):
        for y, z in ((0.241, -0.213), (0.25, 0), (0.24, 0.215)):
            for _ in range(i):
                y, z = -z, y
            outline.append(Vector((0, y, z)))

    def point(x, yz):
        return bm.verts.new((x, yz.y, 0.25 + min(0.249, yz.z)))

    def patch(verts, color, tones):
        f = bm.faces.new(verts)
        for loop, tone in zip(f.loops, tones):
            loop[tint] = (*mul(color, tone), 1)

    gusset = []
    for sign in (-1, 1):
        hem = [point(sign * (0.047 if j % 3 == 1 else 0.026), p)
               for j, p in enumerate(outline)]
        welt = [point(v.co.x + sign * 0.009, p * 0.97)
                for v, p in zip(hem, outline)]
        gusset.append(hem)
        middle = point(sign * 0.075, Vector())
        pad = [point(sign * 0.069, p * 0.61) for p in outline[1::3]]
        for j, v in enumerate(hem):
            k = (j + 1) % 12
            patch([v, hem[k], welt[k], welt[j]][::sign], CORD, (0.96, 1, 1.1, 1.02))
        for i in range(4):
            j, k = 3 * i, (i + 1) % 4
            a, b, c = welt[j:j + 3]
            d = welt[3 * k]
            # Change the direction of the lighter and darker thread groups
            # across the warp, and deepen the creases at the corner seams.
            patch([a, b, pad[i]][::sign], FLAX, (0.77, 0.97, 1.1)[::sign])
            patch([b, c, pad[i]][::sign], FLAX, (0.96, 0.74, 1.04)[::sign])
            patch([c, d, pad[k], pad[i]][::sign], FLAX, (0.68, 0.74, 1.06, 1.02)[::sign])
            patch([pad[i], pad[k], middle][::sign], FLAX, (1.07, 0.98, 1.12)[::sign])
    for j in range(12):
        k = (j + 1) % 12
        a, b = gusset
        patch([a[j], a[k], b[k], b[j]], FLAX, (0.71, 0.94, 0.87, 0.68))
        if j % 3 != 2:
            # A pale broken weft thread drawn along the boxing.
            u, v = a[j].co, a[k].co
            offset = outline[j].normalized() * 0.0008
            p = u.lerp(b[j].co, 0.29 + 0.11 * sin(j))
            q = v.lerp(b[k].co, 0.29 + 0.11 * sin(j))
            start = p.lerp(q, 0.19) + offset
            end = p.lerp(q, 0.84) + offset
            pts = [start, end, end + Vector((0.003, 0, 0))]
            face(bm, pts, [(0, 0)] * 3, CORD, offset)


def build():
    pad, zip_tape, shadow = (_kit.new_bmesh() for _ in range(3))
    cover(pad)
    # The zip follows the two slopes of the crown.
    for sign in (-1, 1):
        for x, color in ((-0.006, TAPE), (0, CORD)):
            pts = [(x + dx, sign * y, z) for dx, y, z in
                   ((0, 0, 0.5), (0.006, 0, 0.5), (0.006, 0.2, 0.4924), (0, 0.2, 0.4924))]
            face(zip_tape, pts, [(0, 0)] * 4, color, UP)
    face(zip_tape, [(-0.006, -0.193, 0.493), (0.008, -0.193, 0.493),
                    (0.023, -0.162, 0.497), (0.012, -0.16, 0.497)], [(0, 0)] * 4, TAPE, UP)
    board(shadow, (-0.06, -0.24, 0), (0.06, 0.24, 0.5), 1, FLAX)
    parts = [part(pad, "Piped linen", _kit.coat(0.08), True),
             part(zip_tape, "Zip", _kit.coat(0.29))]
    return _kit.Model("cushion", SIZE, 130, parts, shadow, 0.027, ground=False, cull=False)
