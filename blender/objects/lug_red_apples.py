"""Red apples piled toward one end of an orchard lug."""

from . import _kit, _lugs

NAME = "lug-red-apples"


def build() -> _kit.Model:
    return _lugs.build(
        NAME, seed=14, age=0.45, repair=None, color=_kit.linear("#902d30"), blush="#ad993f",
        crest=(0.036, 0.043, 0.051, 0.041, 0.049, 0.039, 0.029, 0.045, 0.033, 0.038),
    )
