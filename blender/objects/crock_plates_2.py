"""Two pale celadon dinner plates."""
from . import _crockery, _kit

SIZE = (0.26, 0.04, 0.26)


def build():
    return _crockery.stack(2, SIZE, 90, _kit.linear("#e4ebe1"), _kit.linear("#71938d"))
