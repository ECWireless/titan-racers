"""Reeds rooted at the waterline."""

from ._river_landing import reeds


def build():
    return reeds("reeds-c", (0.7, 0.8, 0.7), 160, count=19, heads=2, cattails=1)
