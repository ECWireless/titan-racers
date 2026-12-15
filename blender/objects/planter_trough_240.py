"""240 cm planter for the market hall's privet."""

from . import _planter

LENGTH = 2.4


def build():
    return _planter.build(LENGTH, cap=220, seed=541)
