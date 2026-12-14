"""Amber preserves and dark red jam under tin lids."""

from . import _crates, _kit

NAME = "crate-jars"
SIZE = (0.52, 0.33, 0.36)
CAP = 700


def build() -> _kit.Model:
    return _crates.build(NAME, SIZE, CAP, seed=54)
