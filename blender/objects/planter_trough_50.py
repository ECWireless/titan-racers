"""50 cm planter for the market hall's privet."""

from . import _planter

LENGTH = 0.5


def build():
    return _planter.build(LENGTH, cap=120, seed=125)
