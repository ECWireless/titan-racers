"""Second and third treads. The riser is at x = 0.
Small parts are laid out in millimeters, Blender Z up, -Y down the hall.
"""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import face
from ._garden import UP
from ._hall import part
from ._kit import linear, mul, paint
from ._shapes import loft, tube

SIZE = (0.60, 0.50, 0.42)
RISE = 240
RUBBER = linear("#32343b")
GROOVE = linear("#191c24")
CREAM = linear("#ede5cd")
METAL = linear("#afbcc0")
BLUE = linear("#496279")
SAGE = linear("#83947a")
BRICK = linear("#af8588")
WOOL = linear("#c5b57f")


def place(x, y, angle):
    def point(u, v, h):
        return Vector((x + u * cos(angle) - v * sin(angle),
                       y + u * sin(angle) + v * cos(angle), h)) / 1000
    return point


def handset(case, tape, shadow):
    point = place(-157, -94, -0.77)

    def rim(inset, z):
        w, d = 91 - inset, 69 - inset
        return [point(u, v, z) for u, v in [(-w + 13, -d), (w - 13, -d), (w, -d + 17),
                (w, d - 13), (w - 12, d), (-w + 12, d), (-w, d - 13), (-w, -d + 17)]]

    shells = [rim(6, 0), rim(0, 37), rim(5, 56)]
    sides = loft(case, shells, lambda i, j: (0, 0), cap_end=True)
    loft(shadow, shells[::2], lambda i, j: (0, 0), True, True)
    _, tint = _kit.layers(case)
    for i, f in enumerate(sides):
        paint(case, CREAM if i >= 8 else BLUE, [f])
        if i in (1, 3, 5, 7):
            for loop in f.loops:
                if loop.vert.co.z > 0.03:
                    loop[tint] = (*METAL, 1)

    def rod(path, radii, color, cap=True, sides=3):
        faces = tube(case, [point(*p) for p in path], radii, sides, cap_end=cap,
                     hint=Vector((0, 1, 0)) if cap else UP, phase=tau / 8)
        paint(case, color, faces)
        return faces

    # Twin black gimbals, turned metal shafts with dark flared ends.
    for side in (-1, 1):
        x = side * 46
        well = [point(x + 28 * cos(tau * i / 9), 5 + 28 * sin(tau * i / 9), 56.6)
                for i in range(9)]
        face(case, well, [(0, 0)] * 9, RUBBER, UP)
        stick = rod([(x, 5, 56.8), (x, 5, 84), (x, 5, 97)], [0.006, 0.004, 0.011], METAL, sides=4)
        paint(case, GROOVE, stick[4:])
        rod([(x, 46, 55), (x + 4, 46, 72)], 0.0045, BRICK if side == 1 else BLUE)
    # Center trim slider between the two sticks.
    slider = [point(u, v, 56.6) for u, v in [(-5, -13), (5, -13), (5, 18), (-5, 18)]]
    face(case, slider, [(0, 0)] * 4, BLUE, UP)
    # The bail folds behind the case. The antenna tips up beyond it.
    rod([(-52, 66, 25), (-52, 99, 25), (52, 99, 25), (52, 66, 25)], 0.005, METAL, False)
    aerial = rod([(0, 65, 38), (0, 80, 50), (12, 149, 124)], [0.01, 0.008, 0.004], BLUE)
    paint(case, GROOVE, aerial[3:])

    # Friction tape wound over the left shoulder and under the case.
    for a, b, color in [(-58, -35, SAGE), (-35, -29, mul(SAGE, 0.63))]:
        path = [(-63.5, 1), (-69.5, 37), (-64.5, 56.6), (-31, 56.8)]
        for (v, h), (w, k) in zip(path, path[1:]):
            coords = [point(a, v, h), point(b, v, h), point(b + 2, w, k), point(a + 2, w, k)]
            a, b = a + 2, b + 2
            face(tape, coords, [(p.x, p.y + p.z) for p in coords], color, point(0, -1, 1) - point(0, 0, 0))


def tires(bm, shadow):
    # Staggered tread blocks. The narrow faces between blocks are the cuts,
    # and the dark lower shoulders pick out the join of each pair of tires.
    radius = 45
    width = 50
    center = Vector((-92, 119, 0))
    for j in range(4):
        if j == 3:
            # The high edge of the last spare rests against the next riser.
            axis = Vector((-0.78, -0.31, 0.545)).normalized()
            across = axis.cross(UP).normalized()
            down = axis.cross(across)
            height = 3 * width - radius * down.z + width / 2 * axis.z
            hub = Vector((-65.2, 132, height))
        else:
            axis, across, down = UP, Vector((1, 0, 0)), Vector((0, 1, 0))
            hub = center + UP * ((j + 0.5) * width)

        def disk(r, h, n, u=0, v=0, tread=False):
            points = []
            for i in range(n):
                a = tau * i / n
                if tread:
                    a += 0.54 * tau / n if i % 2 else 0
                    if j < 3:
                        a += (0.13, -0.13, 0.13)[j] * h / 25
                points.append((hub + across * (u + r * cos(a)) + down * (v + r * sin(a)) + axis * h) / 1000)
            return points

        count = 16 if j == 3 else 12
        rings = [disk(radius, h, count, tread=True) for h in (-25, 25)]
        if j in (1, 2):
            # Both tires share the same contact ring. Inset the shoulder
            # above it so a view along the join cannot see through the stack.
            rings.insert(1, disk(40, -19, count, tread=True))
        faces = loft(bm, rings, lambda i, k: (0, 0), cap_start=j == 3, cap_end=j >= 2)
        paint(bm, RUBBER, faces)
        _, tint = _kit.layers(bm)
        start = count if j in (1, 2) else 0
        paint(bm, GROOVE, faces[:start])
        for i, f in enumerate(faces[start:start + count]):
            for k, loop in enumerate(f.loops):
                color = GROOVE if i % 2 else mul(RUBBER, 1.95 if k >= 2 else 0.72)
                loop[tint] = (*color, 1)

        if j >= 2:
            # Only these two wheel faces are exposed. Dark through holes
            # and the square axle socket sit just above the enamel.
            face(bm, disk(26, 25.5, 10), [(0, 0)] * 10, CREAM, axis)
            sides = 6 if j == 3 else 4
            for i in range(5):
                a = tau * i / 5
                hole = disk(6, 26, sides, 15 * cos(a), 15 * sin(a))
                face(bm, hole, [(0, 0)] * sides, GROOVE, axis)
            face(bm, disk(5, 26, 4), [(0, 0)] * 4, BLUE, axis)
        if j in (0, 3):
            ends = (-25, 125) if not j else (-25, 25)
            loft(shadow, [disk(radius, z, 8) for z in ends], lambda i, k: (0, 0), True, True)


def books(cloth, pages, shadow):
    for z, angle, w, d, thickness, color in [(RISE, 0.04, 116, 146, 40, SAGE),
                                              (RISE + 40, -0.13, 95, 128, 32, BRICK)]:
        point = place(149, 2, angle)

        def corners(h):
            return [point(u, v, z + h) for u, v in [(-w, -d), (w, -d), (w, d), (-w, d)]]

        rings = [corners(h) for h in (0, 4, thickness - 4, thickness)]
        loft(shadow, rings[::3], lambda i, k: (0, 0), True, True)
        # Bind the long back edge. Pages show on the other three sides.
        for i in range(4):
            j = (i + 1) % 4
            normal = (rings[0][j] - rings[0][i]).cross(UP)
            for k in ([0] if i == 1 else range(3)):
                end = 3 if i == 1 else k + 1
                pts = [rings[k][i], rings[k][j], rings[end][j], rings[end][i]]
                paper = k == 1
                face(pages if paper else cloth, pts, [(p.x + p.y, p.z) for p in pts],
                     CREAM if paper else color, normal)
        face(cloth, rings[3], [(p.x, p.y) for p in rings[3]], color, UP)
        if z == RISE:
            ribbon = [point(u, v, z + h) for u, v, h in
                      [(-116, -78, 24), (-116, -61, 24), (-142, -57, 5), (-134, -67, 11), (-142, -74, 5)]]
            face(cloth, ribbon, [(p.x, p.y) for p in ribbon], BRICK, Vector((-1, 0, 0)))


def cap(wool, shadow):
    # A slouching wool cap, the crown folded down behind the turned cuff.
    base = RISE + 72
    point = place(140, -6, -0.48)
    rings = []
    for r, h, shift in [(91, 0, 0), (92, 22, 0), (92, 30, 0), (81, 35, 0),
                        (74, 72, 12), (38, 99, 51)]:
        row = []
        for i in range(8):
            a = i * tau / 8
            sag = (sin(a * 2 + 0.7) - sin(a)) * min(h, 65) * 0.16
            row.append(point(cos(a) * r, sin(a) * r * 1.09 + shift, base + h + sag))
        rings.append(row)
    faces = loft(wool, rings, lambda i, j: (j * 0.075, rings[i][j % 8].z), cap_end=True)
    for i, f in enumerate(faces):
        tone = (WOOL, BLUE, CREAM, mul(WOOL, 0.84), WOOL, mul(WOOL, 0.89))[i // 8]
        paint(wool, tone, [f])
    loft(shadow, [rings[0], rings[-1]], lambda i, j: (0, 0), True, True)


def build():
    case, rubber, cloth, paper, wool, shadow = (_kit.new_bmesh() for _ in range(6))
    handset(case, cloth, shadow)
    tires(rubber, shadow)
    books(cloth, paper, shadow)
    cap(wool, shadow)
    parts = [part(case, "Transmitter", _kit.coat(0.37)), part(rubber, "Spares", _kit.coat(0.13)),
             part(cloth, "Bindings and grip", _kit.cloth()), part(paper, "Pages", _kit.coat(0.08)),
             part(wool, "Folded cap", _kit.cloth(_kit.CLOTH_BURLAP), 48)]
    return _kit.Model("stair-things", SIZE, 520, parts, shadow, 0.0015, ground=False, cull=False)
