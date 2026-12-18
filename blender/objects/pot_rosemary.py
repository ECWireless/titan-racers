"""Old cream crock with a dipped blue band and flowering rosemary."""

from random import Random

from . import _kit
from ._garden import TURN, UP, radial, strip
from ._hall import part
from ._kit import linear, mul
from ._square import turned

SIZE = (0.4, 0.62, 0.4)
RIM, HEIGHT = 0.145, 0.32
CREAM = linear("#ebdfc1")
LEAF = linear("#668469")


def build():
    pot, herb, shadow = (_kit.new_bmesh() for _ in range(3))
    profile = [(0.13, 0), (0.14, 0.244), (RIM, 0.288), (RIM, HEIGHT), (0.126, 0.31)]
    faces = turned(pot, profile, 10, [CREAM, linear("#415974"), CREAM, mul(CREAM, 0.91)])
    soil = pot.faces.new([f.verts[3] for f in faces[-10:]])
    _kit.paint(pot, linear("#49392c"), [soil])
    turned(shadow, [(0.13, 0), (RIM, HEIGHT), (0.131, 0.495), (0.062, 0.579)], 7, [], closed=True)
    rng = Random(529)
    for i in range(15):
        a = i * TURN
        out = radial(a)
        foot = UP * 0.308 + out * (0.006 * i)
        tip = UP * rng.uniform(0.517, 0.604) + out * (0.013 + i * 0.0096)
        width = radial(a + 0.7) * 0.007
        strip(herb, [foot - width, foot + width, tip], [linear("#746343")] * 3)
        for j in range(7):
            node = foot.lerp(tip, 0.12 + j * 0.125)
            aim = radial(a + j * 2.65)
            edge = (UP - aim) * 0.005
            point = node + aim * rng.uniform(0.032, 0.057) + UP * (0.078 - j * 0.006)
            color = mul(LEAF, rng.uniform(0.72, 1.39))
            strip(herb, [node - edge, node + edge, point],
                  [mul(color, 0.49), color, mul(color, 1.6)])
        if i % 3 == 1:
            bud = foot.lerp(tip, 0.94)
            edge = UP.cross(out) * 0.014
            lip = bud + out * 0.017 + UP * 0.009
            strip(herb, [bud, lip - edge, lip + edge, lip + UP * 0.016],
                  [linear("#54689d"), linear("#99b9ec"), linear("#b6cdf8"), linear("#dee1ff")])
    parts = [part(pot, "Dipped glaze", _kit.coat(0.54), 45),
             part(herb, "Rosemary", _kit.coat(0.12), False)]
    return _kit.Model("pot-rosemary", SIZE, 350, parts, shadow, 0.03, cull=False)
