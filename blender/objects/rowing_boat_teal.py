"""Clinker-built rowing boat, bow toward game +Z."""

from ._river_landing import boat


def build():
    return boat("rowing-boat-teal", (0.10, 0.23, 0.22))
