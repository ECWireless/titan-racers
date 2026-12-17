"""Overturned earthenware course marker, mouth down."""

from math import sin

from . import _kit
from ._crockery import turn
from ._hall import part
from ._kit import linear, mix, mul
from ._square import turned

SIZE = (0.26, 0.18, 0.26)
CLAY = linear("#c29994")
LIME = linear("#e4d3bf")
EARTH = linear("#726363")


def build():
    pot, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    # Wind from the dark inside out over the lip. Let the roll project
    # beyond the tapered wall and chip one facet back to the fired body.
    inner, mouth, roll, base = turn(pot, [
        (161, 66, 6, EARTH), (0, 126, 12, EARTH),
        (38, 130, 12, LIME), (180, 78, 12, CLAY),
    ], mul(EARTH, 0.65), sharp=(1, 2))
    mouth[10].co *= 0.935
    mouth[10].co.z = 0.013
    _, tint = _kit.layers(pot)
    for j, (a, b) in enumerate(zip(mouth, roll)):
        for v in (a, b):
            for loop in v.link_loops:
                outer = loop.face.calc_center_median().z < 0.04
                if outer:
                    bloom = (0.16 if v == a else 0.72) + 0.28 * sin(j * 1.79)
                    color = mix(CLAY, LIME, bloom)
                    if v == a and j == 10:
                        color = linear("#986f6a")
                elif v == b:
                    color = mul(CLAY, 0.56 + 0.22 * sin(j * 2))
                else:
                    color = mix(EARTH, CLAY, 0.52)
                loop[tint] = (*color, 1)
    for v in base:
        for loop in v.link_loops:
            if len(loop.face.verts) == 12:
                loop[tint] = (*mix(CLAY, LIME, 0.3), 1)
    hole = pot.faces.new([pot.verts.new((v.co.x * 0.18, v.co.y * 0.18, 0.180))
                          for v in inner])
    # Sink the surrounding base just far enough to keep the drain dot clear.
    for v in base:
        v.co.z -= 0.0006
    _kit.paint(pot, linear("#51484a"), [hole])
    turned(shadow, [(0.13, 0), (0.078, 0.18)], 6, [], closed=True)
    parts = [part(pot, "Lime on fired clay", _kit.coat(0.11), True)]
    return _kit.Model("nursery-pot", SIZE, 84, parts, shadow, 0.024, ground=False, cull=False)
