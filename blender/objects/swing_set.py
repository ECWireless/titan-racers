"""Three plank swings on a pair of bolted A-frames."""

from . import _kit, _shapes
from ._play import IRON, NEW, OLD, beam, bolt

SIZE = (3.3, 2.25, 2.3)
APEX = 2.1
LEG = 0.14
SEATS = (-0.8, 0, 0.8)
SAGE = _kit.linear("#709073")
LINKS = 23


def supports(wood, iron, shadow):
    for bm in (wood, shadow):
        beam(bm, (-1.63, 0, APEX), (1.63, 0, APEX), 0.18, 0.19,
             _kit.weathered(0.32), 0.012 if bm == wood else 0)
    for side in (-1, 1):
        x = side * 1.5
        for sign in (-1, 1):
            for bm in (wood, shadow):
                beam(bm, (x, sign, 0), (x, 0, APEX), LEG, LEG,
                     _kit.weathered(0.53, 0.87 + sign * 0.06),
                     0.009 if bm == wood else 0, level=True)
        # Collar outside the legs, knee rising inboard from its center.
        face = x + side * 0.092
        beam(wood, (face, -0.426, 1.45), (face, 0.426, 1.45), 0.05, 0.13)
        beam(shadow, (face, -0.426, 1.45), (face, 0.426, 1.45), 0.05, 0.13)
        for sign in (-1, 1):
            bolt(iron, face + side * 0.025, sign * 0.31, 1.45, side, 0.027)
        beam(wood, (x + side * 0.095, 0, 1.45), (side * 1.115, 0, 2.06),
             0.094, 0.105, _kit.weathered(0.39))
        # Iron cheeks under the overhanging end of the beam.
        plate = x + side * 0.076
        beam(iron, (plate, -0.19, 1.902), (plate, 0.19, 1.902), 0.017, 0.175, IRON)
        for sign in (-1, 1):
            bolt(iron, plate + side * 0.0085, sign * 0.095, 1.902, side, 0.028)


def chain(iron, x):
    # Successive links present their broad faces across and along the beam.
    # A narrow triangular section keeps a changing silhouette in both views.
    rings = []
    for i in range(LINKS + 1):
        z = 0.502 + i * (1.951 - 0.502) / LINKS
        a, b = (0.019, 0.005) if i % 2 else (0.005, 0.019)
        rings.append([(x + a, 0, z), (x - a, b, z), (x - a, -b, z)])
    faces = _shapes.loft(iron, rings, lambda i, j: (0, 0))
    for i in range(LINKS):
        color = _kit.linear("#64696a") if i % 2 else IRON
        _kit.paint(iron, color, faces[i * 3:i * 3 + 3])


def build():
    wood, iron, shadow = [_kit.new_bmesh() for _ in range(3)]
    supports(wood, iron, shadow)
    for x, color in zip(SEATS, (OLD, SAGE, NEW)):
        beam(wood, (x - 0.225, 0, 0.47), (x + 0.225, 0, 0.47), 0.184, 0.04, color, 0.007)
        beam(shadow, (x - 0.225, 0, 0.47), (x + 0.225, 0, 0.47), 0.184, 0.04)
        for offset in (-0.194, 0.194):
            anchor = x + offset
            chain(iron, anchor)
            beam(iron, (anchor, 0, 1.935), (anchor, 0, 2.018), 0.074, 0.052, IRON)
            beam(iron, (anchor, 0, 0.486), (anchor, 0, 0.516), 0.058, 0.047, IRON)
    parts = [
        _kit.Part(_kit.to_object(wood, "joinery", False), _kit.timber()),
        _kit.Part(_kit.to_object(iron, "suspension", False), _kit.coat(0.46)),
    ]
    return _kit.Model("swing-set", SIZE, 1400, parts, shadow, 0.19, cull=False)
