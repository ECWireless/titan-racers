"""An enamel mug with a rolled navy rim and bent strip handle."""

from . import _kit
from ._crockery import INK, MILK, loop, turn, ware

SIZE = (0.08, 0.09, 0.08)


def build():
    bm = _kit.new_bmesh()
    rings = turn(bm, [(0, 32, 8, MILK), (85, 33, 9, MILK), (90, 35, 12, INK),
                      (89, 31, 10, INK), (5, 29, 6, MILK)], MILK, center=7, sharp=(2, 3))
    # A chip through the blue enamel at the rolled edge.
    _, tint = _kit.layers(bm)
    for corner in rings[2][8].link_loops:
        corner[tint] = (*_kit.STEEL, 1)
    loop(bm, [(-24, 72), (-46, 73), (-50, 54), (-47, 31), (-24, 22)], 4.4, MILK)
    return ware("crock-cup", SIZE, 110, bm, 35, 90, diagonal=True)
