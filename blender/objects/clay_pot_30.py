"""An empty terracotta flowerpot, 30 cm across its rim, that a kart knocks about."""

from . import _clay_pot


def build():
    return _clay_pot.build(30)
