"""Two sheets by the front door. Paper coordinates and relief in millimeters."""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import face
from ._hall import part
from ._kit import linear, mul

SIZE = (0.85, 0.50, 0.02)
FRONT = Vector((0, -1, 0))
PAPER = linear("#fffdf4")
TAPE = linear("#d9c9a4")
BRASS = linear("#c9b281")
BLACK = linear("#232337")
BLUE = linear("#3769ab")
RED = linear("#cb9295")
GOLD = linear("#edda94")
GREEN = linear("#518a57")


def roundel(x, y, r, n):
    # Each circuit of the crayon closes a little off center.
    points = []
    for i in range(n):
        a = tau * i / n + 0.21 * sin(x)
        radius = r * (1 + 0.1 * sin(i * 4 + y))
        points.append((x + radius * cos(a), y + radius * sin(a)))
    return points


def buggy(draw):
    # Exaggerate the offset of the far wheels so all four show.
    for x, y in [(-18, -35), (108, -24)]:
        draw(BLACK, roundel(x, y, 31, 8))
        draw(GOLD, roundel(x, y, 15, 4), 2)

    draw(BLUE, [(-92, -9), (-67, 8), (-55, 40), (-43, 37), (-7, 42),
                (19, 16), (74, 9), (111, -11), (91, -33), (8, -34), (-67, -25)], 3)
    draw(GOLD, [(-52, 11), (-45, 31), (-13, 34), (8, 14), (-22, 18)], 4)
    draw(RED, [(-74, -18), (-18, 4), (-41, -10), (46, 4), (93, -12),
               (9, -28), (27, -20), (-58, -29)], 4)
    draw(GOLD, [(-26, -30), (5, -6), (1, -15), (40, -6), (0, -34), (9, -22)], 5)
    draw(PAPER, [(-11, 37), (36, 2), (5, 21)], 5)
    draw(BLUE, [(-1, 42), (44, 7), (10, 28)], 5)
    draw(BLUE, [(-75, 1), (-49, 49), (-56, 26)], 4)
    draw(PAPER, [(-65, 14), (-50, 35), (-62, 13)], 5)
    draw(PAPER, [(-55, 5), (-26, 25), (-42, 12)], 5)
    draw(RED, [(-46, -1), (62, 8), (8, 0)], 6)
    # Whip aerial, pennant and a green spring above the back axle.
    draw(BLACK, [(-29, 37), (-34, 68), (-44, 98), (-39, 96), (-29, 71), (-23, 35)], 4)
    draw(RED, [(-40, 96), (-68, 91), (-101, 73), (-79, 76), (-33, 65)], 5)
    draw(PAPER, [(-88, 77), (-52, 82), (-67, 83)], 6)
    draw(GREEN, [(-82, -9), (-98, 9), (-81, 15), (-101, 23), (-83, 30), (-108, 40),
                 (-47, 40), (-88, 38), (-68, 31), (-86, 23), (-69, 14), (-88, 7)], 5)
    for x, y, r in [(-64, -38, 40), (72, -44, 34)]:
        draw(BLACK, roundel(x, y, r, 12), 6)
        draw(GOLD, roundel(x - 1, y + 1, r * 0.56, 8), 7)
        draw(BLUE, [(x + u, y + v + 0.003 * x * u) for u, v in [
            (-20, -2), (3, 16), (-5, 4), (16, 12), (-4, -15), (1, -2), (-12, -9), (-9, 1)]], 8)
        draw(PAPER, [(x - 18, y + 17), (x - 31, y - 1), (x - 24, y + 5)], 8)
        draw(BLACK, [(x + 12, y - 33), (x + 41, y + 5), (x + 31, y - 14)], 7)
        draw(PAPER, [(x + 11, y - 26), (x + 28, y - 9), (x + 18, y - 22)], 8)

    for x, y, w in [(-143, 29, 34), (-150, 8, 50), (-138, -6, 31)]:
        draw(BLUE, [(x, y + 4), (x + w, y - 3), (x + 4, y - 2)])
    draw(linear("#ad9d91"), [(-98, -57), (-112, -46), (-109, -33), (-116, -24), (-127, -25),
                             (-131, -37), (-141, -34), (-148, -42), (-143, -52),
                             (-132, -53), (-129, -49), (-122, -59)])
    draw(GREEN, [(-132, -82), (-68, -78), (15, -86), (59, -78), (133, -84),
                 (54, -84), (17, -92), (-77, -85)])


def race(draw):
    draw(GOLD, roundel(-114, 61, 20, 7))
    for i in range(7):
        a = tau * i / 7 + 0.17
        draw(GOLD, [(-114 + r * cos(a) - s * sin(a), 61 + r * sin(a) + s * cos(a))
                    for r, s in [(23, -4), (24, 3), (33 + i % 3 * 3, 1)]])
    # The green runs past the trunk, with a skip under the first apple.
    draw(linear("#816665"), [(-66, 1), (-53, 41), (-41, 38), (-47, 4)])
    draw(GREEN, [(-86, 41), (-79, 58), (-81, 71), (-62, 84), (-54, 80),
                 (-41, 91), (-21, 83), (-18, 69), (-9, 62), (-15, 38),
                 (-34, 30), (-28, 37), (-51, 24), (-72, 31)], 2)
    draw(PAPER, [(-81, 39), (-54, 55), (-72, 40)], 3)
    for x, y in [(-63, 57), (-42, 71), (-31, 46)]:
        draw(RED, roundel(x, y, 10, 6), 4)

    # A very big open window with blue shutters kicked out to either side.
    draw(GOLD, [(13, 2), (10, 57), (122, 54), (127, 0), (74, 4)])
    draw(RED, [(87, 61), (84, 88), (101, 85), (103, 51)], 2)
    draw(RED, [(-5, 49), (23, 72), (14, 69), (59, 97), (96, 73), (133, 44),
               (89, 51), (106, 46), (31, 54)], 3)
    draw(PAPER, [(26, 62), (66, 84), (49, 71)], 4)
    draw(RED, [(24, 69), (66, 100), (50, 84)], 4)
    draw(PAPER, [(82, 72), (117, 48), (89, 70)], 4)
    draw(BLUE, [(88, 0), (85, 37), (109, 40), (112, 3)], 2)
    draw(GOLD, [(90, 18), (94, 21), (97, 15), (92, 14)], 3)
    draw(linear("#424663"), [(32, 8), (29, 42), (64, 40), (65, 10)], 2)
    draw(BLUE, [(17, 10), (13, 45), (28, 41), (29, 9)], 2)
    draw(BLUE, [(67, 11), (67, 39), (80, 46), (79, 9)], 2)
    draw(GREEN, [(-142, 4), (-48, 9), (12, 3), (143, 7), (129, -4),
                 (6, -1), (-56, 2), (-111, -4)], 3)
    draw(BLUE, [(-146, -83), (-85, -91), (-35, -73), (12, -59), (62, 22),
                (20, -62), (-35, -79), (-85, -98)], 4)
    for x, y, angle, color, flag in [(-85, -63, 0.11, RED, BLUE), (15, -19, 0.64, BLUE, RED)]:
        def kart(tone, points, level):
            draw(tone, [(x + u * cos(angle) - v * sin(angle),
                         y + u * sin(angle) + v * cos(angle)) for u, v in points], level)

        kart(color, [(-48, 4), (-26, 25), (0, 23), (14, 10), (46, 6),
                     (48, -7), (-42, -6)], 5)
        kart(PAPER, [(-39, 17), (-4, 24), (-18, 19)], 8)
        kart(BLACK, [(-18, 22), (-23, 47), (-19, 45), (-13, 20)], 6)
        kart(flag, [(-20, 47), (-49, 38), (-19, 34)], 7)
        kart(GOLD, [(-19, 1), (11, 12), (2, 5), (21, 3), (-5, -5)], 6)
        for offset in (-30, 32):
            kart(BLACK, roundel(offset, -5, 17, 7), 7)
            kart(GOLD, roundel(offset, -6, 8, 5), 8)
        kart(color, [(-67, 13), (-38, 9), (-64, 7)], 6)


def build():
    paper, wax, brass, shadow = (_kit.new_bmesh() for _ in range(4))
    for x, height, angle, picture in [(-199, 293, -0.068, buggy), (199, 207, 0.02, race)]:
        def point(u, v, d):
            return ((x + u * cos(angle) - v * sin(angle)) / 1000, (10 - d) / 1000,
                    (height + u * sin(angle) + v * cos(angle)) / 1000)

        def patch(bm, color, points, normal=FRONT):
            return face(bm, [point(*p) for p in points],
                        [(u / 1000, v / 1000) for u, v, d in points], color, normal)

        def depth(v):
            return 1 if picture == buggy else 1 + (110 - v) * 0.021

        corners = [(-156, -110), (156, -110), (156, 110), (-156, 110)]
        patch(shadow, PAPER, [(u, v, depth(v)) for u, v in corners])
        if picture == buggy:
            # The loose lower corner takes the strip of tape with it.
            patch(paper, PAPER, [(-156, -110, 1), (105, -110, 1), (156, -61, 1),
                                 (156, 110, 1), (-156, 110, 1)])
            for fold in [[(105, -110, 1), (132, -110, 4), (156, -86, 4), (156, -61, 1)],
                         [(132, -110, 4), (153, -107, 12), (156, -86, 4)]]:
                patch(wax, PAPER, fold)
                patch(wax, PAPER, fold, -FRONT)
            for tab in [
                [(-166, 83, 1.4), (-152, 70, 1.4), (-115, 112, 1.4), (-132, 125, 1.4)],
                [(120, 112, 1.4), (154, 76, 1.4), (168, 91, 1.4), (134, 124, 1.4)],
                [(-171, -91, 1.4), (-129, -121, 1.4), (-119, -106, 1.4), (-161, -75, 1.4)],
                [(118, -111, 3.5), (131, -124, 11), (167, -88, 11), (152, -77, 3.5)],
            ]:
                patch(wax, TAPE, tab)
        else:
            patch(paper, PAPER, [(u, v, depth(v)) for u, v in
                                 [(-156, -98), (156, -98), (156, 110), (-156, 110)]])
            # Crease the lower margin toward a low spot between the pins.
            foot = [(-156, -110, 8), (-34, -109, 5.4), (156, -110, 9)]
            for a, b in zip(foot, foot[1:]):
                patch(paper, PAPER, [(a[0], -98, depth(-98)), a, b, (b[0], -98, depth(-98))])
            for u, v in [(-137, 96), (133, 93)]:
                rim = [(u + 7 * cos(i * tau / 6), v + 7 * sin(i * tau / 6), 1.8)
                       for i in range(6)]
                for i in range(6):
                    patch(brass, mul(BRASS, (1.2, 1.62, 1.1, 0.46, 0.35, 0.68)[i]),
                          [rim[i], rim[i - 1], (u, v, 4.8)])

        def draw(color, points, level=1):
            # Separate passes survive the mesh's 0.1 mm rounding. Vary pressure
            # along each stroke, using the fine matte tooth of plain canvas.
            f = patch(wax, color, [(u, v, depth(v) + 0.3 * level) for u, v in points])
            _, tint = _kit.layers(wax)
            for i, loop in enumerate(f.loops):
                pressure = 0.89 + 0.38 * sin(i * 2.4 + points[0][0])
                tone = tuple(min(c * pressure, 1) for c in color)
                if pressure < 0.6 and color != PAPER:
                    tone = _kit.mix(tone, PAPER, (0.6 - pressure) * 1.5)
                loop[tint] = (*tone, 1)

        picture(draw)

    parts = [part(paper, "Drawing paper", _kit.cloth()),
             part(wax, "Crayon, curl and tape", _kit.cloth()),
             part(brass, "Drawing pins", _kit.coat(0.65))]
    # The thin layers and the two sides of the curl would occlude one another.
    parts[1].object.visible_shadow = False
    return _kit.Model("kids-drawings", SIZE, 300, parts, shadow, 0.003, ground=False, cull=False)
