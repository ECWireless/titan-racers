"""An empty, stackable crate with hand holes and a slatted floor."""

from . import _crates, _kit

NAME = "crate-empty"
SIZE = (0.52, 0.30, 0.38)
CAP = 260


def build() -> _kit.Model:
    return _crates.build(NAME, SIZE, CAP, seed=76)
