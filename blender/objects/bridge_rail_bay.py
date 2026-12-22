"""One footbridge railing. The deck is on game -Z, the open channel on +Z."""
from mathutils import Vector

from . import _kit
from ._back_road_gate import panel, rod, stud
from ._crates import board, face
from ._hall import part

SIZE = (2.20, 1.30, 0.18)
END = SIZE[0] / 2
POST = 0.05
DECK = 0.20
MID = 0.70
RED = _kit.linear("#994e4c")
FADED = _kit.linear("#af605b")
OXIDE = _kit.linear("#773f41")


def section(bm, profile):
    """Follow the exposed edges of a constant section in Blender Y, Z."""
    for (y, h), (v, k) in zip(profile, profile[1:]):
        face(bm, [(-END, y, h), (END, y, h), (END, v, k), (-END, v, k)],
             [(0, 0)] * 4, RED, Vector((0, k - h, y - v)))


def build():
    steel, bars, shadow = (_kit.new_bmesh() for _ in range(3))
    # The rolled flanges taper to the river. Leave off the underside.
    section(steel, [(0.085, 0), (0.085, DECK), (0.005, DECK),
                    (0.076, 0.186), (0.076, 0.014), (0.005, 0)])
    board(shadow, (-END, 0.005, 0), (END, 0.085, DECK), 0, RED, skip="-x +x")

    for bm in (steel, shadow):
        board(bm, (-END, 0.034, 0), (-END + POST, 0.084, 1.26), 2, RED, skip="+z -z")
        board(bm, (-END, 0.029, 1.26), (END, 0.089, 1.30), 0, RED, top=FADED, skip="-x +x")
        # The angle sits flat on the pickets, its tall leg facing the deck.
        section(bm, [(0.039, MID - 0.02), (0.079, MID - 0.02),
                     (0.079, MID + 0.02), (0.039, MID - 0.02)])
    for i in range(-8, 9):
        # Three smooth sides leave room for the full 120 mm spacing.
        x = POST / 2 + 0.12 * i
        rod(bars, x, -0.059, DECK, MID - 0.02, 0.0092, RED, 3, False)
        rod(shadow, x, -0.059, DECK, MID - 0.02, 0.0092, RED, 3, False)

    bolt = _kit.linear("#625655")
    stud(steel, -END + POST / 2, 0.108, -0.031, 0.014, bolt, 4)
    stud(steel, -END + POST / 2, MID, -0.087, 0.014, bolt, 4, True)
    for x, width, drop in ((-0.56, 0.079, 0.012), (-0.46, 0.033, 0.007)):
        panel(steel, [(x, 1.30), (x + width, 1.30), (x + 0.32 * width, 1.30 - drop)],
              -0.0897, OXIDE, True)
    parts = [part(steel, "Channel, post and rails", _kit.coat(0.31)),
             part(bars, "Round pickets", _kit.coat(0.24), True)]
    return _kit.Model("bridge-rail-bay", SIZE, 140, parts, shadow, 0.028, ground=False, cull=False)
