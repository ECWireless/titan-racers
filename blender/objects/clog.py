"""A beech clog with an open back and brass tacks around the leather."""

from mathutils import Vector

from ._footwear import BRASS, LAST, LINING, Last, section
from ._kit import linear, mul

BEECH = linear("#dcc6a7")
HIDE = linear("#c1ad99")


def build():
    last, trim = Last(), Last()
    # Carve out the waist between the high heel and the ball of the foot.
    low = section([(*row, h) for row, h in zip(LAST, [0, 0, 0, 18, 0, 0, 9, 17])])
    for p in low[3]:
        p.y = -44
    bed = section([(a * 0.98, b * 0.98, y, h) for (a, b, y), h in zip(LAST, [45, 43, 43, 41, 28, 26, 33, 38])])
    for i, ((a, b), (c, d)) in enumerate(zip(low, low[1:])):
        last.face([a, c, d, b], mul(BEECH, 0.64 if i in (0, 1, 4) else 0.89))
    # The grain follows the board, running out at the upturned toe.
    prev = low
    for heights, tone in [([14, 14, 15, 24, 16, 14, 20, 25], 0.69),
                          ([35, 33, 33, 31, 21, 19, 26, 31], 1.04)]:
        ring = section([(a * 0.98, b * 0.98, y, h) for (a, b, y), h in zip(LAST, heights)])
        if prev is low:
            for p in ring[3]:
                p.y = -38
        last.band(prev, ring, mul(BEECH, tone))
        prev = ring
    for i, ((a, b), (c, d)) in enumerate(zip(bed, bed[1:])):
        last.face([a, b, d, c], mul(BEECH, 0.79) if i < 3 else LINING)
    last.band(prev[:3], bed[:3], BEECH, open_front=True)
    last.band(prev[2:], bed[2:], mul(HIDE, 0.59), closed=False)
    mid = section([(-44, 32, -49, 55), (-47, 36, -19, 66), (-51, 47, 26, 61),
                   (-48, 50, 77, 52), (-23, 44, 116, 51), (7, 30, 133, 49)])
    crown = section([(-28, 19, -15, 100), (-30, 21, 6, 94), (-30, 25, 34, 83),
                     (-26, 33, 73, 71), (-10, 34, 106, 67), (11, 26, 120, 61)])
    last.band(bed[2:], mid, HIDE, closed=False)
    last.band(mid, crown, HIDE, closed=False)
    for i, ((a, b), (c, d)) in enumerate(zip(crown, crown[1:])):
        last.face([a, b, d, c], mul(HIDE, 0.94) if i == 0 else HIDE)
    # A dark suede return inside the cut edge.
    mouth = [bed[2][1], mid[0][1], crown[0][1], crown[0][0], mid[0][0], bed[2][0]]
    inside = [Vector((p.x * 0.88, p.y + 7, p.z - 4)) for p in mouth]
    for i in range(5):
        last.face([mouth[i], mouth[i + 1], inside[i + 1], inside[i]], mul(HIDE, 0.65))
    last.face(inside, LINING)
    # Fine tapered streaks along the grain, on both sawn sides.
    for side in (0, 1):
        out = Vector((0.65 if side else -0.65, 0, 0))
        for i, t in [(1, 0.2), (1, 0.45), (4, 0.26)]:
            a, b = prev[i][side] + out, prev[i + 1][side] + out
            start = a - Vector((0, 0, t * 20))
            end = b - Vector((0, 0, t * 16))
            mid = start.lerp(end, 0.58)
            trim.face([start, mid, end + Vector((0, 0, 1)), mid + Vector((0, 0, 2.5))]
                      [::1 if side else -1], mul(BEECH, 0.63))
    # Brass heads sit on the flat skirt at the foot of the upper.
    for side in (0, 1):
        for i, n in [(2, 2), (3, 2), (4, 2), (5, 2), (6, 1)]:
            a, b = (prev[i][side] + bed[i][side]) / 2, (prev[i + 1][side] + bed[i + 1][side]) / 2
            along = (b - a).normalized() * (1 if side else -1)
            up = Vector((0, 0, 1))
            for j in range(n):
                p = a.lerp(b, (j + 0.5) / n) + along.cross(up) * 0.8
                trim.face([p - along * 3, p - up * 3, p + along * 3, p + up * 3], BRASS)
    return last.finish("clog", 100, 240, 0.18, trim)
