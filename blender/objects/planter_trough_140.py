"""140 cm planter for the market hall's privet."""

from . import _planter

LENGTH = 1.4


def build():
    return _planter.build(LENGTH, cap=170, seed=912)
