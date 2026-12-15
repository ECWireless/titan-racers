"""Salt-glazed water jug with an iron-brown dipped shoulder and pinched lip."""

from . import _kit
from ._crockery import CLAY, loop, turn, ware

SIZE = (0.15, 0.28, 0.15)
CREAM = _kit.linear("#e0c9a3")
BROWN = _kit.linear("#754632")


def build():
    bm = _kit.new_bmesh()
    turn(bm, [(0, 53, 10, CREAM), (55, 71, 12, CREAM), (167, 66, 12, CREAM),
              (216, 37, 8, BROWN), (280, 50, 12, BROWN), (279, 43, 12, BROWN),
              (206, 31, 6, _kit.mul(BROWN, 0.55))], CLAY, sharp=(4, 5), center=5, lip=24)
    loop(bm, [(-36, 248), (-74, 253), (-92, 225), (-92, 185), (-78, 149), (-59, 134)],
         10, BROWN)
    return ware("crock-jug", SIZE, 170, bm, 71, 262, diagonal=True)
