"""A low front rail shows the apples beneath the youth's phone."""

from . import _crates, _kit

NAME = "apple-crate"
SIZE = (0.52, 0.30, 0.36)
CAP = 700


def build() -> _kit.Model:
    return _crates.build(NAME, SIZE, CAP, seed=11)
