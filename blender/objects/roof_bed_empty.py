"""The last bed, still lined and braced for filling."""

from . import _kit
from ._hall import part
from ._kit import mul, new_bmesh
from ._play import beam
from ._roofs import BAY, BED_LENGTH, BED_WIDTH, PINE, TAR, bed_frame, panel

SIZE = (BED_LENGTH, 0.45, BED_WIDTH)


def build():
    wood, washers, lining, shadow = (new_bmesh() for _ in range(4))
    frame = bed_frame(washers, shadow, False)
    for x in (-BAY, BAY):
        beam(wood, (x, -1.2, 0.306), (x, 1.2, 0.306), 0.085, 0.073, mul(PINE, 0.8), caps=False)

    # Lapped strips of membrane, turned up against the boards.
    for a, b, tone in ((-1.24, -0.47, 0.8), (-0.47, 0.42, 0.62), (0.42, 1.24, 0.72)):
        panel(lining, [(-2.54, a, 0.015), (2.54, a, 0.015), (2.54, b, 0.015),
                       (-2.54, b, 0.015)], mul(TAR, tone))
    for side in (-1, 1):
        panel(lining, [(2.54 * side, 1.18 * side, 0.015), (-2.54 * side, 1.18 * side, 0.015),
                       (-2.54 * side, 1.24 * side, 0.135), (2.54 * side, 1.24 * side, 0.135)], TAR)
    beam(wood, (-2.27, -0.74, 0.039), (1.08, 0.15, 0.039), 0.2, 0.048, PINE)
    beam(wood, (-0.88, 0.23, 0.039), (2.18, 0.74, 0.039), 0.18, 0.048, mul(PINE, 1.31))
    membrane = part(lining, "lining", _kit.cloth())
    # The folds cross the stakes at their feet, below the visible wood.
    membrane.object.visible_shadow = False
    return _kit.Model("roof-bed-empty", SIZE, 260, [
        *frame, part(wood, "boards and ties"), part(washers, "washers", _kit.coat(0.4)),
        membrane,
    ], shadow, 0.32, cull=False)
