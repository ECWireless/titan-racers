"""A small boarded store with a felt roof draining to the rear."""

from . import _kit
from ._crates import board
from ._yard import IRON, NEW, hinge

NAME = "games-shed"
SIZE = (1.4, 2.0, 1.2)
CAP = 500
EAVES = 1.84
PITCH = 0.14
TAR = _kit.linear("#50555c")


def build():
    wood, iron, roof, shadow = (_kit.new_bmesh() for _ in range(4))
    board(shadow, (-0.67, -0.57, 0), (0.67, 0.57, EAVES), 2, TAR, skip="-z")
    for bm in (roof, shadow):
        board(bm, (-0.7, -0.6, EAVES), (0.7, 0.6, 1.916), 0, TAR)
    # Recessed dark seams behind the boards, and a timber fascia under the felt.
    board(wood, (-0.639, -0.522, 0.08), (0.639, 0.522, EAVES), 2,
          _kit.weathered(0.5, 0.23), skip="+z -z")
    board(wood, (-0.685, -0.582, EAVES - 0.075), (0.685, 0.582, EAVES),
          0, _kit.weathered(0.49, 0.69), skip="+z")
    tones = (0.82, 1.02, 0.89, 0.97, 0.78, 0.92, 1.06, 0.87, 0.94, 0.84)
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.639, side * 0.672))
        y0, y1 = sorted((side * 0.522, side * 0.552))
        for i in range(8):
            y = -0.522 + i * 0.1305
            board(wood, (x0, y, 0.092), (x1, y + 0.126, EAVES - 0.075), 2,
                  NEW if i == 2 else _kit.weathered(0.54, tones[i]),
                  skip="-z +z " + ("-x" if side > 0 else "+x"))
        for i, tone in enumerate(tones):
            if side < 0 and 2 <= i <= 7:
                continue
            x = -0.672 + i * 0.1344
            board(wood, (x, y0, 0.092), (x + 0.13, y1, EAVES - 0.075), 2,
                  _kit.weathered(0.54, tone), skip="-z +z " + ("-y" if side > 0 else "+y"))
    for bm in (wood, roof, shadow):
        for v in bm.verts:
            if v.co.z > 1:
                v.co.z -= PITCH * v.co.y

    board(wood, (-0.68, -0.575, 0), (0.68, 0.575, 0.092), 0,
          _kit.weathered(0.69, 0.58), skip="-z")
    for x in (-0.472, 0.404):
        board(wood, (x, -0.575, 0.092), (x + 0.068, -0.522, 1.74),
              2, _kit.weathered(0.39, 0.72), skip="+y -z +z")
    board(wood, (-0.472, -0.575, 1.74), (0.472, -0.522, 1.816),
          0, _kit.weathered(0.39, 0.9), skip="+y")
    for i, tone in enumerate(tones[:6]):
        x = -0.393 + i * 0.131
        board(wood, (x, -0.56, 0.106), (x + 0.126, -0.522, 1.73),
              2, NEW if i == 1 else _kit.weathered(0.39, tone), skip="+y")
    for z in (0.304, 1.52):
        board(wood, (-0.394, -0.585, z - 0.054), (0.39, -0.56, z + 0.054),
              0, _kit.weathered(0.45, 0.71), skip="+y")
        hinge(iron, -0.401, -0.585, z)
    board(iron, (0.261, -0.581, 0.87), (0.45, -0.556, 0.924), 0, IRON, skip="+y")
    board(iron, (0.323, -0.6, 0.834), (0.361, -0.581, 0.914), 2, _kit.STEEL, skip="+y")
    parts = [_kit.Part(_kit.to_object(wood, "boards and ledges", False), _kit.timber()),
             _kit.Part(_kit.to_object(iron, "hinges and hasp", False), _kit.coat(0.4)),
             _kit.Part(_kit.to_object(roof, "felt", False), _kit.Finish("mineral", 5))]
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.18, cull=False)
