"""Brown-gold russets in a silvered lug."""

from . import _kit, _lugs

NAME = "lug-russets"


def build() -> _kit.Model:
    return _lugs.build(
        NAME, seed=38, age=0.78, repair=None, color=_kit.linear("#937848"), blush="#bdab6a",
        russet=True,
        crest=(0.039, 0.033, 0.045, 0.051, 0.037, 0.031, 0.043, 0.035, 0.049, 0.038),
    )
