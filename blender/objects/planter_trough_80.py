"""80 cm planter for the market hall's privet."""

from . import _planter

LENGTH = 0.8


def build():
    return _planter.build(LENGTH, cap=140, seed=597)
