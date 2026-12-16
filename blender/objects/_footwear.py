"""Left lasts in millimeters, heel to toe along Blender +Y. The big toe is at +X."""

from mathutils import Vector

from . import _kit, _shapes
from ._kit import linear, mul

# (outside, inside, distance along the last). The instep comes in on the
# medial side, then runs nearly straight to the big toe.
LAST = [(-22, 13, -140), (-46, 36, -118), (-46, 34, -60), (-49, 38, -20),
        (-55, 51, 25), (-54, 55, 78), (-29, 48, 121), (6, 31, 140)]
LINING = linear("#282733")
CREAM = linear("#f3edd9")
BRASS = linear("#d6bf86")
SOLE = linear("#393a40")


def section(rows):
    """Pairs, left to right, each row giving outside, inside, run and height."""
    return [(Vector((a, y, z)), Vector((b, y, z))) for a, b, y, z in rows]


def outline(rows):
    return [b for a, b in rows] + [a for a, b in reversed(rows)]


class Last:
    """Join shaped sections, sharing points so the upper shades smoothly."""

    def __init__(self):
        self.bm = _kit.new_bmesh()
        self.points = {}

    def face(self, points, color):
        verts = []
        for p in points:
            key = tuple(p)
            if key not in self.points:
                self.points[key] = self.bm.verts.new(Vector(p) / 1000)
            verts.append(self.points[key])
        f = self.bm.faces.new(verts)
        _kit.paint(self.bm, color, [f])
        return f

    def band(self, lower, upper, color, closed=True, open_front=False):
        low, high = outline(lower), outline(upper)
        for i in range(len(low) if closed else len(low) - 1):
            j = (i + 1) % len(low)
            k = min(i + 1, len(low) - i - 1)
            if open_front and k == len(lower):
                continue
            self.face([low[i], low[j], high[j], high[i]],
                      color[k] if isinstance(color, list) else color)

    def finish(self, name, height, cap, gloss, details=None):
        shadow = _kit.new_bmesh()
        rings = [[(x / 1000, y / 1000, z / 1000) for x, y in
                  [(-42, -130), (35, -130), (49, front), (-40, front)]]
                 for z, front in [(0, 125), (60, 125)]]
        if height > 100:
            rings.append([(x, y if y < 0 else -0.005, height / 1000) for x, y, _ in rings[0]])
        _shapes.loft(shadow, rings, lambda i, j: (0, 0), True, True)
        parts = [_kit.Part(_kit.to_object(self.bm, name, 54), _kit.coat(gloss))]
        if details:
            parts.append(_kit.Part(_kit.to_object(details.bm, "fittings", False), _kit.coat(0.3)))
        return _kit.Model(name, (0.11, height / 1000, 0.28), cap, parts, shadow, 0.023,
                          ground=False, cull=False)


def sole(last, heights, edge, rubber, heel=True):
    """Toe spring at the nose, a cut waist in front of the heel, transverse grips."""
    bottom = [4, 3, 3, 13, 3, 3, 7, 13] if heel else [3, 3, 3, 3, 3, 3, 6, 11]
    low = section([(*row, h) for row, h in zip(LAST, bottom)])
    if heel:
        for p in low[3]:
            p.y = -44
    top = section([(*row, h) for row, h in zip(LAST, heights)])
    last.band(low, top, edge)
    for i, ((a, b), (c, d)) in enumerate(zip(low, low[1:])):
        last.face([a, c, d, b], mul(rubber, 0.7 if heel and i in (2, 3) else 1))
    # Low triangular bars, closed at both ends. Their shoulders enter the sole.
    for y in (-105, -79, 37, 55, 73):
        a, b = (-41, 31) if y < 0 else (-49, 46)
        left, right = [[(x, y - 8, 4), (x, y, 0), (x, y + 8, 4)] for x in (a, b)]
        last.face(left[::-1], rubber)
        last.face(right, rubber)
        for i in range(2):
            last.face([left[i], left[i + 1], right[i + 1], right[i]], mul(rubber, 0.57))
    return top


def vamp(last, base, hide, toe, top, middle):
    """Round the quarters into the collar, crown the toe and leave a tongue bed."""
    last.band(base, middle, [mul(hide, 0.74), mul(hide, 0.8), hide, hide, hide,
                             hide, toe, toe, toe])
    last.band(middle, top, [mul(hide, 0.85), hide, mul(hide, 1.14), hide,
                            mul(hide, 0.84), mul(hide, 0.84), toe, toe, toe])
    for i in range(5, 7):
        a, b = top[i]
        c, d = top[i + 1]
        last.face([a, b, d, c], toe)


def cuff(last, outer, color, depth):
    """Turn the padded edge back into the opening and down the lining."""
    inner = [tuple(Vector((-4, -76, p.z)) + (p - Vector((-4, -76, p.z))) * 0.76
                   for p in pair) for pair in outer]
    well = [tuple(Vector((p.x, p.y, depth)) for p in pair) for pair in inner]
    last.band(outer, inner, color)
    last.band(inner, well, mul(LINING, 1.65))
    last.face(outline(well), LINING)


def ribbon(trim, path, width, color):
    """A flat woven lace around the crown of the tongue."""
    pairs = []
    for i, p in enumerate(path):
        tangent = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        offset = tangent.cross(Vector((0, 0.5, 1))).normalized() * (width / 2)
        pairs.append((p + offset, p - offset))
    for (a, b), (c, d) in zip(pairs, pairs[1:]):
        trim.face([a, c, d, b], color)


def lacing(trim, rows, walking):
    color = linear("#dcd7c7") if walking else CREAM
    for i, pair in enumerate(rows):
        # The top two pairs on the walker stand up as bent speed hooks.
        for side, p in zip((-1, 1), pair):
            across = Vector((4.6, 0, -side * 1.2))
            along = Vector((0, 4, -2.6))
            trim.face([p - across, p - along, p + across, p + along], BRASS)
            if not walking or i >= 2:
                hole = p + Vector((0, 0, 0.55))
                trim.face([hole - across * 0.54, hole - along * 0.54,
                           hole + across * 0.54, hole + along * 0.54], LINING)
            if walking and i < 2:
                lip = p + Vector((-side * 2, 1, 5))
                trim.face([p - along, lip - along, lip + along, p + along][::side], BRASS)
        if i:
            for side in range(2):
                a, b = rows[i - 1][side], pair[1 - side]
                mid = (a + b) / 2 + Vector((0, 0, 5 + side * 1.6))
                ribbon(trim, [a, mid, b], 5.3, color)
    ribbon(trim, [rows[-1][0], sum(rows[-1], Vector()) / 2 + Vector((0, 0, 5)),
                  rows[-1][1]], 5.3, color)
    if not walking:
        for p, path in zip(rows[0], [[(-38, -8, 89), (-48, 7, 61), (-52, 10, 36)],
                                     [(30, 0, 91), (42, 21, 72), (48, 37, 52)]]):
            ribbon(trim, [p, *map(Vector, path)], 4.7, color)


def lace_up(name, height, cap):
    walking = name == "walking-boot"
    last, trim = Last(), Last()
    hide = linear("#887572") if walking else linear("#506f94")
    toe = linear("#9a8580") if walking else CREAM
    rubber = SOLE if walking else linear("#ab9988")
    edge = linear("#535153") if walking else linear("#c8c5b8")
    base = sole(last, [28, 28, 28, 23, 19, 19, 22, 27], edge, rubber, walking)
    # Narrow welt on the walker, projecting foxing on the canvas shoe.
    lip = [tuple(Vector((p.x * 0.96, p.y * 0.985, p.z + 5)) for p in pair) for pair in base]
    last.band(base, lip, linear("#ad9890") if walking else CREAM)
    mid = section([(-22, 14, -136, 67), (-44, 36, -114, 67), (-43, 34, -60, 62),
                   (-44, 35, -18, 65), (-47, 45, 26, 55), (-47, 49, 77, 45),
                   (-23, 43, 115, 44), (7, 30, 133, 39)])
    top = section([(-22, 13, -130, 93), (-41, 34, -110, 88), (-39, 31, -55, 84),
                   (-28, 21, -16, 97), (-25, 23, 27, 80), (-25, 30, 77, 60),
                   (-10, 32, 106, 57), (10, 26, 121, 51)])
    if walking:
        top[:5] = section([(-24, 16, -132, 106), (-45, 36, -111, 105), (-44, 34, -54, 105),
                           (-29, 23, -13, 123), (-26, 23, 27, 87)])
    vamp(last, lip, hide, toe, top, mid)
    if walking:
        ankle = section([(-25, 17, -135, 125), (-48, 40, -112, 127), (-47, 39, -50, 131),
                         (-29, 23, -10, 143)])
        roll = section([(-22, 15, -133, 150), (-46, 38, -111, 150), (-44, 36, -50, 154),
                        (-27, 21, -14, 160)])
        last.band(top[:4], ankle, hide, open_front=True)
        last.band(ankle, roll, linear("#51494b"))
        cuff(last, roll, linear("#6a6061"), 88)
        # Waxed stitches along the cap seam.
        for i in range(7):
            x = -22 + i * 7.5
            trim.face([(x, 76, 61.5), (x + 5, 76, 61.5), (x + 5, 78, 61), (x, 78, 61)], CREAM)
    else:
        roll = section([(-22, 14, -131, 100), (-42, 35, -110, 95), (-40, 32, -55, 91),
                        (-28, 21, -16, 100)])
        last.band(top[:4], roll, linear("#8299b5"))
        cuff(last, roll, linear("#b9c2c9"), 46)
        # Pale piping follows the join between the side panel and the facing.
        for side in (0, 1):
            out = Vector((1 if side else -1, 0, 0))
            line = [p[side] + out for p in mid[2:6]]
            up = Vector((0, 0, 1.6))
            for a, b in zip(line, line[1:]):
                trim.face([a, b, b + up, a + up][::1 if side else -1], linear("#a1b5ce"))
    # A separate tongue panel runs down to the toe seam.
    tongue = [ankle[-1], top[3], top[4], top[5]] if walking else top[3:6]
    for (a, b), (c, d) in zip(tongue, tongue[1:]):
        trim.face([a, b, d, c], mul(hide, 0.63))
    rows = []
    for i, (a, b) in enumerate(zip(tongue, tongue[1:])):
        for t in ([0.16] if walking and i == 0 else [0.16, 0.66]):
            rows.append([p.lerp(q, t) + Vector((side * 4, 0, 1.8))
                         for side, p, q in zip((1, -1), a, b)])
    lacing(trim, rows, walking)
    return last.finish(name, height, cap, 0.23 if walking else 0.1, trim)
