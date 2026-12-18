"""Six rubber gores joined under the two circular pole patches."""

from math import atan2, floor, pi

from . import _kit
from ._crockery import turn
from ._hall import part
from ._kit import linear
from ._square import turned

SIZE = (.22, .22, .22)
CREAM = linear("#e8deca")
BLUE = linear("#8fa3b5")
PATCH = linear("#627b91")


def build():
    ball, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    # Six vertices at each patch meet twelve around the belly. Every
    # other meridian runs uninterrupted from one patch to the other.
    rings = turn(ball, [(z, r, n, PATCH) for z, r, n in
                       [(0, 21, 6), (17, 59, 12), (55, 95, 12), (110, 110, 12),
                        (165, 95, 12), (203, 59, 12), (220, 21, 6)]], PATCH)
    for ring in (rings[0], rings[-1]):
        for a, b in zip(ring, ring[1:] + ring[:1]):
            ball.edges.get((a, b)).smooth = True
    for f in ball.faces:
        if len(f.verts) < 6:
            p = f.calc_center_median()
            _kit.paint(ball, BLUE if floor(atan2(p.y, p.x) * 3 / pi) % 2 else CREAM, [f])
    turned(shadow, [(.041, 0), (.11, .11), (.041, .22)], 8, [], closed=True)
    return _kit.Model("play-ball", SIZE, 140, [part(ball, "Rubber", _kit.coat(.29), True)],
                      shadow, .01, ground=False, cull=False)
