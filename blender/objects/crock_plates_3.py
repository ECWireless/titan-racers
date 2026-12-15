"""Three cream plates with honey-colored edges."""
from . import _crockery, _kit

SIZE = (0.26, 0.06, 0.26)


def build():
    return _crockery.stack(3, SIZE, 120, _crockery.MILK, _kit.linear("#b4956d"))
