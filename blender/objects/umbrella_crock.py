"""Salt-glazed stoneware, two tied umbrellas and a bent ash cane."""

from math import cos, pi, sin, tau

from mathutils import Vector

from . import _kit
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mul
from ._shapes import loft, tube

SIZE = (0.3, 0.95, 0.3)
BUFF = linear("#c6bca4")
DIP = linear("#566463")
SCORE = linear("#726d60")
ASH = linear("#d6c398")
WALNUT = linear("#9d866c")
SLATE = linear("#92b4d1")
SAGE = linear("#afc89f")


def crock(bm):
    # Two narrow cuts in the thrown wall collect a darker line of slip.
    profile = [(0, 0.122), (0.027, 0.132), (0.033, 0.13), (0.262, 0.146),
               (0.387, 0.14), (0.394, 0.136), (0.464, 0.13),
               (0.485, 0.148), (0.5, 0.125), (0.428, 0.12)]
    rings = [[radial(tau * j / 12) * r + UP * h for j in range(12)] for h, r in profile]
    faces = loft(bm, rings, lambda i, j: (j * 0.072, profile[i][0]), cap_end=True)
    colors = [mul(BUFF, 0.68), SCORE, BUFF, BUFF, SCORE, DIP, mul(DIP, 0.77),
              mul(BUFF, 1.17), mul(BUFF, 0.61)]
    _, tint = _kit.layers(bm)
    for i, f in enumerate(faces[:-1]):
        row, j = divmod(i, 12)
        for k, loop in enumerate(f.loops):
            # Pooling and pale vertical streaks in the fired glaze.
            angle = tau * ((j + (k in (1, 2))) % 12) / 12
            ring = row + (k >= 2)
            tone = 0.95 + 0.16 * sin(5 * angle + ring) + 0.10 * cos(3 * angle - ring)
            if ring in (2, 6, 9):
                tone *= 0.69
            loop[tint] = (*mul(colors[row], tone), 1)
    _kit.paint(bm, mul(SCORE, 0.46), faces[-1:])

    # Little runs where the dipped glaze crossed the upper score.
    for side, u, length in [(7, 0.6, 0.14), (9, 0.28, 0.24), (9, 0.42, 0.09),
                            (10, 0.6, 0.1), (2, 0.17, 0.21)]:
        def drip(t, drop):
            a = rings[3][side].lerp(rings[3][side + 1], t)
            b = rings[4][side].lerp(rings[4][side + 1], t)
            return bm.verts.new(b.lerp(a, drop) + radial(tau * (side + 0.5) / 12) * 0.0006)

        f = bm.faces.new([drip(u, 0), drip(u + 0.034, length), drip(u + 0.077, 0)])
        _kit.paint(bm, mul(DIP, 1.28), [f])


def umbrella(bm, at, top, dye, twist):
    # Wrap the ridges diagonally around the shaft, draw them tight
    # into the tape and let the uneven ends splay out again.
    profile = [(0.425, 0.038, 0), (top - 0.115, 0.032, 0.71),
               (top - 0.091, 0.032, 0.71), (top - 0.028, 0.048, 1.05),
               (top, 0.01, 1.14)]
    rings = []
    for i, (z, r, phase) in enumerate(profile):
        ring = []
        for j in range(6):
            crease = j % 2 and i in (0, 3)
            point = at(z) + radial(tau * j / 6 + twist * phase) * r * (0.77 if crease else 1)
            if i == 3:
                point.z += 0.016 * sin(2.5 * j)
            ring.append(point)
        rings.append(ring)
    faces = loft(bm, rings, lambda i, j: (j * 0.038, profile[i][0]))
    _, tint = _kit.layers(bm)
    for i, f in enumerate(faces):
        row, j = divmod(i, 6)
        for k, loop in enumerate(f.loops):
            ridge = (j + (k in (1, 2))) % 2 == 0
            value = 1.32 if ridge else 0.64
            if row == 1:
                value = 0.41 if j != 4 else 1.42
            loop[tint] = (*mul(dye, value), 1)


def crook(bm, at, low, spring, direction, wood):
    path = [at(low)]
    for i in range(5):
        angle = pi * i / 4
        path.append(at(spring) + direction * (0.044 * (1 - cos(angle))) + UP * (0.044 * sin(angle)))
    path.append(path[-1] - UP * 0.037)
    faces = tube(bm, path, [0.011, 0.014, 0.016, 0.016, 0.015, 0.013, 0.011],
                 3, cap_end=True, hint=UP.cross(direction))
    _kit.paint(bm, wood, faces)
    _kit.paint(bm, mul(wood, 1.24), faces[6:12])


def build():
    pot, cloth, handles, shadow = (_kit.new_bmesh() for _ in range(4))
    crock(pot)

    def blue(z):
        return Vector((-0.069 - 0.127 * (z - 0.5), -0.043, z))

    def green(z):
        return Vector((0.069 + 0.116 * (z - 0.5), -0.04 - 0.049 * (z - 0.5), z))

    def cane(z):
        return Vector((-0.029 + 0.058 * (z - 0.5), 0.098 + 0.065 * (z - 0.5), z))

    umbrella(cloth, blue, 0.763, SLATE, 1)
    umbrella(cloth, green, 0.701, SAGE, -1)
    crook(handles, blue, 0.76, 0.837, radial(-0.31), WALNUT)
    crook(handles, cane, 0.425, 0.89, radial(-0.83), ASH)
    knob = tube(handles, [green(z) for z in (0.698, 0.762, 0.786, 0.811)],
                [0.011, 0.013, 0.026, 0.016], 3, cap_end=True)
    _kit.paint(handles, WALNUT, knob)
    _kit.paint(handles, ASH, knob[3:])

    tube(shadow, [UP * z for z in (0, 0.5)], 0.143, 8, True, True)
    for at, z, r in [(blue, 0.862, 0.034), (green, 0.803, 0.034), (cane, 0.923, 0.014)]:
        tube(shadow, [at(0.48), at(z)], r, 4, cap_end=True)
    parts = [part(pot, "Salt glaze", _kit.coat(0.68), 54),
             part(cloth, "Furled cloth", _kit.cloth(), 42),
             part(handles, "Ash and walnut", _kit.timber(), True)]
    # Otherwise the buried ends of the wood shade the entire shaft.
    parts[1].object.visible_shadow = False
    return _kit.Model("umbrella-crock", SIZE, 420, parts, shadow, 0.012, cull=False)
