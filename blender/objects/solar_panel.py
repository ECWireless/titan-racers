"""A rake of four photovoltaic modules on a weighted steel rack."""

from mathutils import Vector

from . import _kit
from ._hall import part
from ._kit import CONCRETE_GREY, coat, linear, mul, new_bmesh
from ._play import beam
from ._roofs import EDGE, IRON, ZINC, box, panel
from ._shapes import tube

SIZE = (1.9, 1.2, 3.4)
LOW = 0.18
RISE = 1.02
DEPTH = 3.4
FRAME = 0.048
GLASS = linear("#172b47")
LEAD = linear("#20232a")


def surface(x, y, drop=0):
    return x, y, LOW + (y + DEPTH / 2) * RISE / DEPTH - drop


def rack(bm):
    rim = [(-0.95, -1.7), (0.95, -1.7), (0.95, 1.7), (-0.95, 1.7)]
    panel(bm, [surface(*p) for p in rim], EDGE)
    panel(bm, [surface(*p, FRAME) for p in reversed(rim)], mul(ZINC, 0.7))
    for p, q in zip(rim, rim[1:] + rim[:1]):
        panel(bm, [surface(*p, FRAME), surface(*q, FRAME), surface(*q), surface(*p)], ZINC)


def modules(glass, lines):
    # The pale rack face shows between modules. The ribbons are printed
    # just above the glass. Keep each direction at its own depth.
    for col in (-1, 1):
        for row in (-1, 1):
            x, y = col * 0.47, row * 0.843
            w, h = 0.45, 0.824

            def patch(bm, a, b, dx, dy, lift, color):
                points = [surface(a + i * dx, b + j * dy, -lift)
                          for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                panel(bm, points, color)

            patch(glass, x, y, w, h, 0.002, mul(GLASS, 1 + row * 0.1 + col * 0.045))
            for k in range(1, 5):
                patch(lines, x - w + k * w * 2 / 5, y, 0.004, h, 0.003, linear("#768b96"))
            for k in range(1, 9):
                patch(lines, x, y - h + k * h * 2 / 9, w, 0.004, 0.004, linear("#607483"))


def build():
    steel, glass, blocks, cable, shadow = (new_bmesh() for _ in range(5))
    rack(steel)
    rack(shadow)
    modules(glass, steel)
    for side in (-1, 1):
        x = side * 0.866
        box(steel, (x - 0.084, x + 0.084), (-1.56, 1.7), (0, 0.08), IRON, "rblt")
        box(steel, (x - 0.036, x + 0.036), (1.53, 1.61), (0.35, 1.109), IRON, "frbl")
        beam(steel, (x, 1.55, 0.37), (x, -0.39, 0.492), 0.045, 0.055, ZINC, caps=False)
        beam(steel, surface(x, -1.69, 0.079), surface(x, 1.67, 0.079), 0.058, 0.066, IRON)
        # Shorter weights at the toe, then full concrete blocks.
        for k, (a, b, top) in enumerate(((-1.555, -1.13, 0.157), (-1.13, -0.69, 0.275),
                                        (-0.69, 0.04, 0.35), (0.04, 0.77, 0.35),
                                        (0.77, 1.704, 0.35))):
            box(blocks, (x - 0.081, x + 0.081), (a, b - 0.008), (0.08, top),
                mul(CONCRETE_GREY, 0.84 + 0.085 * ((k + side) % 4)), "frblt")
        box(shadow, (x - 0.084, x + 0.084), (-1.12, 1.7), (0, 0.32), IRON, "frblt")
        box(shadow, (x - 0.04, x + 0.04), (1.53, 1.61), (0.29, 1.11), IRON, "frbl")

    for bm in (steel, shadow):
        box(bm, (-0.95, 0.95), (-1.7, -1.56), (0, 0.146), IRON, "frblt")
    box(steel, (-0.782, 0.782), (1.52, 1.7), (0, 0.08), IRON, "fbt")
    for k in range(3):
        a = -0.776 + 0.52 * k
        box(blocks, (a, a + 0.512), (1.527, 1.699), (0.08, 0.35),
            mul(CONCRETE_GREY, 1.06 - k * 0.09), "frblt")
    box(shadow, (-0.78, 0.78), (1.52, 1.7), (0, 0.35), IRON, "fbt")

    # Back diagonal, cross channels under the laminate, and a slack DC lead.
    beam(steel, (-0.866, 1.627, 0.382), (0.866, 1.627, 1.07), 0.038, 0.058, ZINC)
    for y in (0, 1.59):
        beam(steel, surface(-0.85, y, 0.085), surface(0.85, y, 0.085),
             0.072, 0.066, IRON, caps=False)
    beam(steel, surface(0, -1.59, 0.068), surface(0, 1.65, 0.068), 0.038, 0.045, ZINC)
    box(cable, (0.72, 0.925), (1.496, 1.674), (0.46, 0.704), IRON)
    box(steel, (0.724, 0.921), (1.674, 1.687), (0.474, 0.69), ZINC, "rbltu")
    path = [Vector(p) for p in ((-0.23, 1.45, 1.077), (-0.18, 1.48, 0.795),
                                 (-0.04, 1.48, 0.572), (0.16, 1.49, 0.486),
                                 (0.4, 1.507, 0.487), (0.73, 1.565, 0.555))]
    _kit.paint(cable, LEAD, tube(cable, path, 0.014, 3, hint=Vector((0, 1, 0))))
    return _kit.Model("solar-panel", SIZE, 450, [
        part(steel, "rack and cell ribbons", coat(0.48)), part(glass, "cells", coat(0.84)),
        part(blocks, "ballast", _kit.concrete()), part(cable, "junction", coat(0.27)),
    ], shadow, 0.29, cull=False)
