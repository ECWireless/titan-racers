"""Yellow-green pears lying across one another."""

from . import _crates, _kit

NAME = "crate-pears"
SIZE = (0.52, 0.33, 0.36)
CAP = 700


def build() -> _kit.Model:
    return _crates.build(NAME, SIZE, CAP, seed=43)
