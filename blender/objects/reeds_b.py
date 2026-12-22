"""Reeds rooted at the waterline."""

from ._river_landing import reeds


def build():
    return reeds("reeds-b", (0.8, 1.3, 0.8), 240, count=24, heads=6, cattails=6)
