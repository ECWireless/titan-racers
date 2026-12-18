"""Packing and running gear shared by the two sides of the picket fence."""

import math

from mathutils import Matrix

from . import _kit
from ._crates import board
from ._hall import elevation, part
from ._kit import linear, mul
from ._scaffold import section, surface
from ._store import crosspiece

PINE = linear("#c6b596")
ASH = linear("#afa99a")
SHADOW = linear("#514b48")
IRON = linear("#737c80")


def ramp(name, size, cap, wood, fittings, shadow, north, extra=()):
    # Both runs are drawn foot to head along X, then turned to face one
    # another. The ground shades the feet, not whole boards at butt joints.
    turn = Matrix.Rotation(math.pi / 2 if north else -math.pi / 2, 4, "Z")
    shadow.transform(turn)
    parts = [part(wood, "Borrowed timber"), part(fittings, "Hardware", _kit.coat(.42)), *extra]
    for piece in parts:
        piece.object.data.transform(turn)
        piece.object.visible_shadow = False
    return _kit.Model(name, size, cap, parts, shadow, .004, ground=True, cull=False)


def case(wood, shadow, a, b, height, count):
    """Apple lugs with proud corner posts and a hand hole in each end."""
    board(shadow, (a, -.6, 0), (b, .6, height), 1, ASH, skip="-z")
    board(wood, (a + .018, -.583, 0), (b - .018, .583, height),
          1, SHADOW, skip="-z +z")
    for tier in range(count):
        low, high = tier * height / count, (tier + 1) * height / count
        for side in (-1, 1):
            for x in (a, b - .04):
                c, d = sorted((side * .6, side * .56))
                board(wood, (x, c, low), (x + .04, d, high - .002), 2,
                      mul(ASH, .73 + .24 * tier),
                      skip="-z +z " + ("+x" if x == a else "-x") + (" -y" if side > 0 else " +y"))
            for end in (True, False):
                # The box on its side shows vertical floorboards at its back.
                reach = .6 if not end else (b if side > 0 else -a)
                l, r = ((-.56, .56) if end else (a + .04, b - .04))

                def rail(x, y, base, top, tone):
                    elevation(wood, side, reach, [(x, base, .007), (y, base, .007),
                              (y, top, .007), (x, top, .007)], tone, end=end)

                if count == 1 and end and side == -1:
                    for j in range(6):
                        x = l + (r - l) * j / 6
                        elevation(wood, side, reach, [(x, low, .007), (x + .177, low, .007),
                                  (x + .177, high, .007), (x, high, .007)],
                                  mul(PINE, .68 + .12 * (j % 3)), True, True)
                    continue
                for row in range(3):
                    base = low + row * (high - low) / 3
                    top = base + (high - low) / 3 - .016
                    tone = mul(PINE if row != tier else ASH, (.76, .95, .87)[(tier + row) % 3])
                    if row == 2 and not end:
                        mid = (l + r) / 2
                        rail(l, mid - .061, base, top, tone)
                        rail(mid + .061, r, base, top, tone)
                        rail(mid - .061, mid + .061, base, base + .021, tone)
                        rail(mid - .061, mid + .061, top - .028, top, tone)
                    else:
                        rail(l, r, base, top, tone)
                    if row != 2 and not end:
                        elevation(wood, side, reach, [(l, top, .007), (r, top, .007),
                                  (r, top, .019), (l, top, .019)], PINE, end=end)
        if tier == count - 1:
            board(wood, (a, -.6, low), (b, .6, high), 1, ASH, skip="-x +x -y +y -z")


def wedge(wood, top, a, b, half, base):
    crosspiece(wood, [(a, base), (b, base), (b, top(b)), (a, top(a))],
               -half, half, PINE, skip=(0, 2))


def rails(wood, foot, head, reach):
    """Rails and rungs are let into the thickened foot of the run."""
    run = head - foot
    depth = .1 * math.hypot(1, 1 / run)
    for sign in (-1, 1):
        y = sign * reach
        section(wood, [(foot + run * (depth / 2 + .004), .004), (foot + run * (depth + .004), .004),
                       (head, 1 - depth), (head, 1 - depth / 2)],
                y - .05, y + .05, mul(PINE, .76), skip=(0, 3))
    return depth


def tire_band(bm, line, a, b, y, tone, *, feather=False, across=False, fade=.45):
    # Keep the wood grain continuous through the rubber. Fade back to the
    # local board color at both ends without narrowing the wheel track.
    uv, tint = _kit.layers(bm)
    spans = [a, a + fade, b - fade, b] if 2 * fade < b - a else [a, (a + b) / 2, b]
    edges = [-.03, 0, .03] if feather else [-.03, .03]
    for start, end in zip(spans, spans[1:]):
        for left, right in zip(edges, edges[1:]):
            points = [(start, y + left), (end, y + left), (end, y + right), (start, y + right)]
            f = surface(bm, line, points, tone, -.0006)
            for loop in f.loops:
                x, v, _ = loop.vert.co
                if across:
                    loop[uv].uv = (v, x)
                if a + .001 < x < b - .001:
                    k = .91 if feather and abs(v - y) > .02 else .85
                    loop[tint] = (*mul(tone, k), 1)


def tire_marks(bm, line, a, b, color):
    # The four doors change color at the joint. The kitchen door's
    # replacement boards also turn the grain across the run.
    from .doors_down import BLUE, CREAM, SAGE

    # On the rough ledged door, fade all the way from the middle.
    tire_band(bm, line, a + .10, -.04, -.15, _kit.mix(ASH, color, .56), fade=.8)
    tire_band(bm, line, a + .10, -.04, .15, mul(CREAM, .95))
    tire_band(bm, line, .04, b - .10, -.15, mul(SAGE, .95))
    tire_band(bm, line, .04, .69, .15, mul(BLUE, .94))
    tire_band(bm, line, .735, 1.60, .15, PINE, across=True)
