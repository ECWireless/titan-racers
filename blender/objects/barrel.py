"""One of the cooper's four-hoop juice barrels, bung uppermost."""

from random import Random

from . import _kit, _square
from ._hall import part
from ._orchard import cask

SIZE = (0.62, 0.92, 0.62)


def build():
    wood, iron, shadow = (_kit.new_bmesh() for _ in range(3))
    cask(wood, iron, Random(728), 0, 0, 0, 0.28)
    _square.turned(shadow, [(0.28, 0), (0.28, 0.9)], 8, [], closed=True)
    parts = [part(wood, "Staves and head", _kit.timber(0.124)),
             part(iron, "Hoops", _kit.coat(0.44))]
    return _kit.Model("barrel", SIZE, 280, parts, shadow, 0.034, cull=False)
