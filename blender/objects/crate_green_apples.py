"""Two tiers of green apples in a shallow display crate."""

from . import _crates, _kit

NAME = "crate-green-apples"
SIZE = (0.52, 0.33, 0.36)
CAP = 700


def build() -> _kit.Model:
    return _crates.build(NAME, SIZE, CAP, seed=32)
