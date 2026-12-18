"""Head of the workshop stair, with a sheltered landing inside the wall line."""

from mathutils import Vector

from . import _kit
from ._hall import part
from ._kit import STEEL, coat, linear, mul, new_bmesh
from ._play import beam
from ._roofs import EDGE, FELT, IRON, PITCH, STUCCO, TAR, ZINC, box, panel
from ._shapes import tube

SIZE = (3.0, 2.4, 2.6)
WASH = linear("#dad0bc")
SAGE = linear("#70806a")
FRONT = -1.3
RECESS = -0.89
STEP = 0.15
LINTEL = 2.245
FALL = 0.16
CAP = 0.15
LEFT, RIGHT = -1.14, 0.41
SIDE = 1.485  # Leave 15 mm for the vent's projecting blades.


def housing(walls, roof, felt, shadow):
    # The landing spans the doorway and lamp. Its tread meets the tar band.
    for a, b in ((-1.5, LEFT), (RIGHT, SIDE)):
        box(walls, (a, b), (FRONT, 1.3), (0, LINTEL), WASH, "f")
    box(walls, (LEFT - 0.05, LEFT), (FRONT, RECESS), (0, LINTEL), WASH, "r")
    box(walls, (RIGHT, RIGHT + 0.05), (FRONT, RECESS), (0, LINTEL), WASH, "l")
    box(roof, (LEFT, RIGHT), (FRONT, RECESS), (LINTEL, 2.25), TAR, "u")
    box(walls, (LEFT, RIGHT), (RECESS, -0.8), (0, LINTEL), WASH, "f")
    box(walls, (-1.5, SIDE), (FRONT, 1.3), (0, 2.25 - FALL), WASH, "b")

    def level(x, y, drop=0):
        return x, y, SIZE[1] - FALL * (y - FRONT) / SIZE[2] - drop

    rim = [(-1.5, FRONT), (1.5, FRONT), (1.5, 1.3), (-1.5, 1.3)]
    for i, (p, q) in enumerate(zip(rim, rim[1:] + rim[:1])):
        if i % 2:
            x = -1.5 if i == 3 else SIDE
            panel(walls, [(x, p[1], 0), (x, q[1], 0), level(x, q[1], CAP), level(x, p[1], CAP)], WASH)
            if i == 1:
                panel(roof, [level(SIDE, p[1], CAP), level(SIDE, q[1], CAP),
                             level(*q, CAP), level(*p, CAP)], TAR)
        panel(roof, [level(*p, CAP), level(*q, CAP), level(*q), level(*p)], TAR)
        panel(shadow, [(*p, 0), (*q, 0), level(*q), level(*p)], TAR)
    for bm in (felt, shadow):
        panel(bm, [level(*p) for p in rim], TAR)
    box(roof, (-1.5, SIDE), (FRONT, 1.3), (LINTEL, 2.25), TAR, "f")


def doorway(door, iron, stone):
    box(stone, (LEFT, RIGHT), (FRONT, RECESS), (0, STEP), _kit.CONCRETE_GREY, "ft")
    # Planks set in a darker lining, a replaceable plate and a D pull.
    box(iron, (-1.105, -0.135), (-0.935, RECESS), (STEP, LINTEL), mul(SAGE, 0.52), "frl")
    for k, tone in enumerate((1.03, 0.94, 1.09, 0.99, 1.01, 1.16)):
        x = -1.07 + 0.15 * k
        box(door, (x, x + 0.147), (-0.947, -0.935), (0.162, 2.21), mul(SAGE, tone), "frblt", True)
    box(iron, (-1.01, -0.23), (-0.957, -0.947), (0.196, 0.385), ZINC, "frltu")
    box(iron, (-0.303, -0.277), (-1.012, -0.991), (1.07, 1.33), EDGE)
    for z in (1.09, 1.31):
        box(iron, (-0.3, -0.28), (-0.991, -0.945), (z - 0.01, z + 0.01), EDGE, "rltu")


def bracket(iron):
    box(iron, (0.023, 0.123), (-0.915, RECESS), (2.005, 2.205), STEEL, "frltu")
    beam(iron, (0.073, -0.915, 2.136), (0.073, -1.175, 2.136), 0.028, 0.028, STEEL)
    center = Vector((0.073, -1.16, 0))
    for a, b, r, color in ((2.13, 2.073, 0.022, STEEL), (1.95, 2.073, [0.129, 0.04], STEEL),
                            (1.919, 1.962, [0.027, 0.047], linear("#f3e8cc"))):
        path = [center + Vector((0, 0, z)) for z in (a, b)]
        faces = tube(iron, path, r, 9, True, True)
        _kit.paint(iron, color, faces)
        if a == 1.95:
            _kit.paint(iron, linear("#dfdac6"), [faces[-2]])


def vent(iron):
    box(iron, (SIDE, 1.487), (0.32, 0.94), (0.164, 0.508), linear("#1e272a"), "r")
    for y in (0.33, 0.93):
        box(iron, (SIDE, 1.5), (y - 0.017, y + 0.017), (0.15, 0.522), IRON)
    for i in range(5):
        top = 0.234 + i * 0.068
        panel(iron, [(1.498, 0.347, top - 0.051), (1.498, 0.913, top - 0.051),
                     (1.487, 0.913, top), (1.487, 0.347, top)], ZINC)


def build():
    walls, roof, felt, door, stone, iron, shadow = (new_bmesh() for _ in range(7))
    housing(walls, roof, felt, shadow)
    doorway(door, iron, stone)
    bracket(iron)
    vent(iron)
    return _kit.Model("stair-head", SIZE, 340, [
        part(walls, "wash", STUCCO), part(roof, "tar capping", PITCH), part(felt, "roof", FELT),
        part(door, "sage planks", _kit.timber(10.15)), part(stone, "step", _kit.concrete()),
        part(iron, "lamp and ironwork", coat(0.47)),
    ], shadow, 0.34)
