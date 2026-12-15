"""The wicket's fixed latch post, flush with the hedge on the hall side."""

from . import _kit
from ._crates import board
from ._shapes import loft
from ._yard import IRON
from .wicket_gate import LATCH_HEIGHT

SIZE = (0.06, 1.0, 0.1)


def build():
    post, iron, shadow = (_kit.new_bmesh() for _ in range(3))
    # Leave 10 mm of the box on the gate side for the keeper. The sawn
    # head sheds water toward the square, away from the hall.
    section = [(-0.027, -0.05), (0.017, -0.05), (0.02, -0.047), (0.02, 0.047),
               (0.017, 0.05), (-0.027, 0.05), (-0.03, 0.047), (-0.03, -0.047)]
    rings = [[(x, y, 1 - 0.15 * (y + 0.05) if i else 0) for x, y in section] for i in range(2)]
    around = [0, 0.044, 0.048, 0.142, 0.146, 0.19, 0.194, 0.288, 0.292]
    faces = loft(post, rings, lambda i, j: (rings[i][j % 8][2], around[j]), True, True)
    _kit.paint(post, _kit.weathered(0.63, 0.78), faces)
    _kit.paint(post, _kit.weathered(0.73, 0.96), faces[1:8:2])
    _kit.paint(post, _kit.weathered(0.54, 0.89), [faces[-1]])

    # The fronts line up, putting the bar 10 mm nearer the jamb's center
    # than the leaf's. Its underside would rest on this upturned hook.
    z = LATCH_HEIGHT
    board(iron, (0.02, -0.012, z - 0.047), (0.023, 0.025, z + 0.038),
          2, IRON, skip="-x")
    hook = [(-0.004, -0.019), (0.021, -0.019), (0.021, 0.01),
            (0.014, 0.01), (0.014, -0.011), (-0.004, -0.011)]
    rings = [[(x, y, z + dz) for y, dz in hook] for x in (0.023, 0.03)]
    _kit.paint(iron, _kit.mul(IRON, 1.65), loft(iron, rings, lambda i, j: (0, 0), False, True))
    for h in (z - 0.032, z + 0.026):
        board(iron, (0.023, 0.001, h - 0.005), (0.024, 0.011, h + 0.005),
              0, _kit.SILVER, skip="-x -y +y -z +z")
    board(shadow, (-0.03, -0.05, 0), (0.03, 0.05, 1), 2, IRON)
    parts = [_kit.Part(_kit.to_object(post, "Sawn jamb", False), _kit.timber()),
             _kit.Part(_kit.to_object(iron, "Keeper", False), _kit.coat(0.39))]
    return _kit.Model("wicket-jamb", SIZE, 60, parts, shadow, 0.045, cull=False)
