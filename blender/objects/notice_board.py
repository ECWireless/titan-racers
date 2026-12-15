"""A pegged public board with a pent cap and a child's drawing."""

from math import cos, sin, tau

from mathutils import Vector

from . import _kit
from ._crates import board
from ._kit import linear, weathered
from ._square import facet

SIZE = (1.1, 1.9, 0.16)
PANEL = (-0.407, -0.013, 0.941), (0.407, 0.035, 1.781)
POST = 0.089
ROOF = (-0.55, -0.08, 1.828), (0.55, 0.08, 1.863)


def sheet(bm, x, z, width, height, tilt, tone, depth, curl=False, picture=False):
    def point(u, v, lift=0):
        return Vector((x + u * cos(tilt) - v * sin(tilt), -depth - lift,
                       z + v * cos(tilt) + u * sin(tilt)))

    def patch(outline, color, lift):
        facet(bm, [point(u, v, lift) for u, v in outline], [linear(color)] * len(outline))

    w, h = width / 2, height / 2
    outline = [(-w, -h), (w, -h), (w, h), (-w, h)]
    if curl:
        outline[1:2] = [(w - 0.078, -h), (w, 0.081 - h)]
        bend = [point(*outline[1]), point(w - 0.029, -h, 0.021),
                point(w, 0.032 - h, 0.021), point(*outline[2])]
        tip = point(w - 0.012, 0.015 - h, 0.05)
        for reverse in (False, True):
            facet(bm, bend, [linear(tone)] * 4, reverse)
            facet(bm, [bend[1], tip, bend[2]], [linear("#e1d7bc")] * 3, reverse)
    patch(outline, tone, 0)
    for u in (-w * 0.79, w * 0.79):
        pin = [(u + 0.009 * cos(i * tau / 5), h - 0.017 + 0.009 * sin(i * tau / 5))
               for i in range(5)]
        patch(pin, "#403e36", 0.002)
    if picture:
        patch([(-0.11, -0.041), (-0.015, 0.047), (0.056, -0.034),
               (0.098, 0.004), (0.115, -0.066), (-0.1, -0.071)], "#849d72", 0.001)
        patch([(-0.038, -0.055), (0.05, -0.054), (0.049, 0.004), (-0.04, 0.002)],
              "#d6bc82", 0.002)
        patch([(-0.054, -0.001), (0.067, -0.004), (0.001, 0.048)], "#954d43", 0.003)
        patch([(-0.014, -0.056), (0.006, -0.055), (0.004, -0.017), (-0.014, -0.016)],
              "#405a6e", 0.003)
        patch([(-0.086 + 0.021 * cos(i * tau / 7), 0.051 + 0.023 * sin(i * tau / 7))
               for i in range(7)], "#d7af58", 0.002)


def build():
    wood, paper, shadow = (_kit.new_bmesh() for _ in range(3))
    for bm in (wood, shadow):
        for x in (-0.407 - POST, 0.407):
            board(bm, (x, -0.041, 0), (x + POST, 0.055, 1.841), 2, weathered(0.68),
                  skip="-z +z")
        board(bm, *PANEL, 0, weathered(0.39, 0.54), skip="-x +x")
        for z in (0.884, 1.769):
            board(bm, (-0.407, -0.049, z), (0.407, 0.044, z + 0.066), 0,
                  weathered(0.41, 1.23) if z < 1 else weathered(0.72), skip="-x +x")
        roof = len(bm.verts)
        board(bm, *ROOF, 0, weathered(0.84, 0.67))
        for v in list(bm.verts)[roof:]:
            v.co.z += 0.037 * v.co.y / 0.08
    for x in (-0.45, 0.45):
        for z in (0.916, 1.798):
            board(wood, (x - 0.011, -0.046, z - 0.011), (x + 0.011, -0.041, z + 0.011),
                  1, weathered(0.43, 0.68), skip="+y")
    sheet(paper, -0.215, 1.532, 0.291, 0.352, -0.065, "#d6c6a2", 0.016)
    sheet(paper, 0.029, 1.538, 0.163, 0.234, 0.084, "#adc3c2", 0.019)
    sheet(paper, 0.228, 1.486, 0.249, 0.356, 0.041, "#f1e9cf", 0.022, curl=True)
    sheet(paper, -0.23, 1.184, 0.222, 0.267, 0.063, "#dedaca", 0.017)
    sheet(paper, 0.026, 1.224, 0.282, 0.212, -0.09, "#f2edda", 0.026, picture=True)
    sheet(paper, 0.278, 1.111, 0.157, 0.202, -0.021, "#ccaa97", 0.018)
    parts = [_kit.Part(_kit.to_object(wood, "pinned frame", False), _kit.timber()),
             _kit.Part(_kit.to_object(paper, "notices", False), _kit.coat(0.11))]
    return _kit.Model("notice-board", SIZE, 260, parts, shadow, 0.083, cull=False)
