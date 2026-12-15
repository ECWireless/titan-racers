"""A paler replacement slat on a lug of green apples."""

from . import _kit, _lugs

NAME = "lug-green-apples"


def build() -> _kit.Model:
    return _lugs.build(
        NAME, seed=77, age=0.65, repair=1, color=_kit.linear("#6c903f"), blush="#cbb35d",
        crest=(0.034, 0.039, 0.042, 0.029, 0.037, 0.047, 0.051, 0.044, 0.036, 0.033),
    )
