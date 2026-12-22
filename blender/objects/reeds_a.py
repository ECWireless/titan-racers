"""Reeds rooted at the waterline."""

from ._river_landing import reeds


def build():
    return reeds("reeds-a", (1.0, 1.6, 1.0), 300, count=30, heads=7)
