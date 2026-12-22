"""Clinker-built rowing boat, bow toward game +Z."""

from ._river_landing import boat


def build():
    return boat("rowing-boat-ochre", (0.50, 0.25, 0.06))
