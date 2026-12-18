"""A flared rubber garden boot with a folded rim and a crease at the ankle."""

from . import _kit
from ._footwear import CREAM, Last, cuff, section, sole, vamp
from ._kit import linear, mul

GREEN = linear("#376052")
TREAD = linear("#333f3b")
MUD = linear("#998678")


def shaft(width, length, height, dip=0):
    return section([(x * width - 3, u * width - 3, y * length - 69, height - sag * dip)
                    for x, u, y, sag in [(-0.50, 0.50, -1, 0), (-1, 1, -0.62, 0.4),
                                         (-1, 1, 0.58, 1), (-0.55, 0.55, 1, 0.1)]])


def build():
    last = Last()
    edge = linear("#586255")
    base = sole(last, [27, 27, 27, 22, 19, 19, 22, 28], edge, TREAD)
    # Dried silt clings to the lower edge in broken patches.
    _, tint = _kit.layers(last.bm)
    for f in last.bm.faces:
        if max(v.co.z for v in f.verts) < 0.018:
            continue
        for loop in f.loops:
            x, y, z = loop.vert.co
            if z < 0.012 and (y > 0.032 or x < 0 and y < -0.09):
                loop[tint] = (*MUD, 1)
    mid = section([(-23, 14, -137, 63), (-44, 36, -114, 65), (-45, 34, -58, 68),
                   (-46, 36, -14, 66), (-48, 46, 30, 56), (-48, 50, 79, 50),
                   (-24, 44, 115, 47), (6, 30, 133, 41)])
    top = shaft(43, 59, 101, 8) + section([(-25, 22, 32, 78), (-25, 30, 76, 64),
                                           (-9, 33, 106, 59), (10, 25, 121, 53)])
    vamp(last, base, GREEN, GREEN, top, mid)
    for i in (3, 4):
        a, b = top[i]
        c, d = top[i + 1]
        last.face([a, b, d, c], GREEN)
    prev = top[:4]
    for ring, color in [(shaft(46, 61, 113, 8), GREEN),
                        (shaft(41, 56, 121, 6), mul(GREEN, 0.73)),
                        (shaft(44, 59, 134, 4), GREEN),
                        (shaft(51, 68, 276), GREEN),
                        (shaft(52, 69, 281), mul(GREEN, 0.63)),
                        (shaft(52, 69, 296), CREAM),
                        (shaft(51, 68, 300), mul(CREAM, 0.85))]:
        last.band(prev, ring, color)
        prev = ring
    cuff(last, prev, CREAM, 207)
    return last.finish("boot", 300, 300, 0.41)
