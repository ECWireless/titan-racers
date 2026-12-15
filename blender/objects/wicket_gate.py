"""The hall's painted lath wicket, hung on the right and left unlatched.

Two stiles and five thin cedar laths on two ledges and a brace: about 3 kg,
light enough for a 1.85 kg kart to push open."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._shapes import loft, tube
from ._yard import IRON

SIZE = (0.82, 0.96, 0.08)
FOOT = 0.045
# A little more room at the free edge for the front corner to clear the keeper.
LEFT, RIGHT = -0.406, 0.408
FRONT, BACK = -0.019, -0.009
# The ledges' and the brace's backs.
LEDGE, BRACE = 0.011, 0.009
LEDGES = (0.188, 0.802)
LEDGE_HALF = 0.032
STILE, LATH, LATHS = 0.09, 0.07, 5
LATH_TOP = 0.93
# The air between two laths, and how far a ledge's or the brace's face seen
# through it stops short of them: a corner touching a lath bakes black.
GAP = (RIGHT - LEFT - 2 * STILE - LATHS * LATH) / (LATHS + 1)
CLEAR = 0.0015
SPANS = ([(LEFT, LEFT + STILE)]
         + [(LEFT + STILE + GAP + i * (LATH + GAP), LEFT + STILE + (i + 1) * (LATH + GAP))
            for i in range(LATHS)]
         + [(RIGHT - STILE, RIGHT)])
GAPS = [(a[1] + CLEAR, b[0] - CLEAR) for a, b in zip(SPANS, SPANS[1:])]
SAGE = _kit.linear("#70806a")
THIN = _kit.mix(SAGE, _kit.SILVER, 0.54)
LATCH_HEIGHT = 0.635


def between(outline, lo, hi):
    """The part of a convex `outline` (x, z) with x from `lo` to `hi`."""
    for edge, keep in ((lo, 1), (hi, -1)):
        cut = []
        for (ax, az), (bx, bz) in zip(outline, outline[1:] + outline[:1]):
            a_in, b_in = (ax - edge) * keep >= 0, (bx - edge) * keep >= 0
            if a_in:
                cut.append((ax, az))
            if a_in != b_in:
                t = (edge - ax) / (bx - ax)
                cut.append((edge, az + t * (bz - az)))
        outline = cut
    return outline


def seen(bm, outline, color):
    """The face of a ledge or the brace that shows between the laths."""
    for lo, hi in GAPS:
        part = between(outline, lo, hi)
        if len(part) >= 3:
            face(bm, [Vector((x, BACK, z)) for x, z in part], part, color, Vector((0, -1, 0)))


def boarding(paint):
    # Each stile and lath has eased edges. The fifth still has its fresh coat.
    fades = (0.26, 0.14, 0.36, 0.23, 0, 0.31, 0.18)
    for (a, b), fade in zip(SPANS, fades):
        top = SIZE[1] if b - a > LATH + 0.001 else LATH_TOP
        profile = [(a + 0.002, FRONT), (b - 0.002, FRONT),
                   (b, FRONT + 0.002), (b, BACK), (a, BACK), (a, FRONT + 0.002)]
        rings = [[(x, y, z) for x, y in profile] for z in (FOOT, top)]
        faces = loft(paint, rings, lambda i, j: (0, 0), True, True)
        _kit.paint(paint, _kit.mix(SAGE, _kit.SILVER, fade), faces)
        _kit.paint(paint, THIN, [faces[1], faces[5], faces[-1]])

    for z in LEDGES:
        color = _kit.mul(SAGE, 0.91)
        board(paint, (-0.386, BACK, z - LEDGE_HALF), (0.39, LEDGE, z + LEDGE_HALF),
              0, color, top=THIN, skip="-y")
        seen(paint, [(-0.386, z - LEDGE_HALF), (0.39, z - LEDGE_HALF),
                     (0.39, z + LEDGE_HALF), (-0.386, z + LEDGE_HALF)], color)


def straps(iron):
    for z in LEDGES:
        # Each tapered strap lies flat on a ledge and ends in a rolled eye.
        outline = [(0.393, -0.028), (0.108, -0.015), (0.089, 0),
                   (0.108, 0.015), (0.393, 0.028)]
        face(iron, [Vector((x, LEDGE + 0.001, z + dz)) for x, dz in outline],
             outline, IRON, Vector((0, 1, 0)))
        eye = [Vector((0.398, LEDGE + 0.0035, z + dz)) for dz in (-0.046, 0.046)]
        _kit.paint(iron, IRON, tube(iron, eye, 0.012, 6, True, True, hint=Vector((0, 1, 0))))
        for x in (0.125, 0.347):
            board(iron, (x - 0.007, LEDGE + 0.001, z - 0.007), (x + 0.007, LEDGE + 0.003, z + 0.007),
                  1, _kit.SILVER, skip="-y -x +x -z +z")
            board(iron, (x - 0.009, FRONT - 0.001, z - 0.009), (x + 0.009, FRONT, z + 0.009),
                  1, IRON, skip="+y -x +x -z +z")


def latch(iron):
    # The thumb plate is nearly flush on the hall side. Its tongue through
    # the latch stile supports the dropped bar, well below the jamb's keeper.
    # The bar pivots on the first lath.
    plate = [(-0.369, 0.435), (-0.361, 0.427), (-0.329, 0.427), (-0.321, 0.435),
             (-0.321, 0.594), (-0.331, 0.604), (-0.359, 0.604), (-0.369, 0.594)]
    face(iron, [Vector((x, FRONT - 0.001, z)) for x, z in plate], plate, IRON, Vector((0, -1, 0)))
    board(iron, (-0.355, FRONT - 0.004, 0.453), (-0.335, FRONT - 0.001, 0.537),
          2, _kit.STEEL, skip="+y")
    thumb = [(-0.364, 0.55), (-0.326, 0.55), (-0.326, 0.567), (-0.364, 0.567)]
    face(iron, [Vector((x, FRONT - (0.004 if z < 0.56 else 0.001), z)) for x, z in thumb],
         thumb, _kit.mul(_kit.SILVER, 0.48), Vector((0, -1, 0)))
    board(iron, (-0.354, BACK, 0.544), (-0.336, 0.022, 0.552),
          1, IRON, skip="-y")
    pivot = -0.25
    board(iron, (pivot - 0.016, BACK, LATCH_HEIGHT - 0.023),
          (pivot + 0.016, 0.011, LATCH_HEIGHT + 0.023), 2, IRON, skip="-y")
    # A 172 mm arm would reach 12 mm into the jamb if horizontal.
    rings = [[(pivot + 0.8 * x - 0.6 * h, y, LATCH_HEIGHT + 0.6 * x + 0.8 * h)
              for y, h in ((0.011, -0.011), (0.02, -0.011), (0.02, 0.011), (0.011, 0.011))]
             for x in (-0.172, 0.014)]
    _kit.paint(iron, IRON, loft(iron, rings, lambda i, j: (0, 0), True, True))
    board(iron, (pivot - 0.007, 0.02, LATCH_HEIGHT - 0.007),
          (pivot + 0.007, 0.022, LATCH_HEIGHT + 0.007),
          1, _kit.SILVER, skip="-y -x +x -z +z")


def build():
    paint, brace, iron, shadow = (_kit.new_bmesh() for _ in range(4))
    boarding(paint)
    # The lower end of the compression brace bears on the hinge ledge.
    low, high = LEDGES[0] + LEDGE_HALF, LEDGES[1] - LEDGE_HALF
    foot, lean, color = (0.268, 0.343), 0.571, _kit.mix(SAGE, _kit.SILVER, 0.14)
    board(brace, (foot[0], BACK, low), (foot[1], BRACE, high), 0, color, skip="-y -z +z")
    for v in brace.verts:
        v.co.x -= (v.co.z - low) * (lean / (high - low))
    seen(brace, [(foot[0], low), (foot[1], low), (foot[1] - lean, high), (foot[0] - lean, high)], color)
    straps(iron)
    latch(iron)
    for a, b in SPANS:
        board(shadow, (a, FRONT, FOOT), (b, BACK, LATH_TOP), 2, SAGE)
    # The door swings about its box's back edge on the hinge side: the leaf
    # sits back in the box until its strap eyes touch that face, so an open
    # gate still hangs from its eyes.
    back = SIZE[2] / 2 - (LEDGE + 0.0035 + 0.012)
    for bm in (paint, brace, iron, shadow):
        for v in bm.verts:
            v.co.y += back
    parts = [_kit.Part(_kit.to_object(bm, name, False), _kit.coat(gloss))
             for bm, name, gloss in ((paint, "Sage laths and ledges", 0.27),
                                     (brace, "Brace", 0.27), (iron, "Straps and latch", 0.39))]
    return _kit.Model("wicket-gate", SIZE, 340, parts, shadow, 0.05, ground=False, cull=False)
