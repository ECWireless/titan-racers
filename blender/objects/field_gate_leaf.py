"""Silver cedar hurdle. The second half is reflected across the meeting gap."""
from math import cos, sin, tau

import bmesh
from mathutils import Vector

from . import _kit
from ._back_road_gate import IRON, RUST, WORN, panel, rod, stud
from ._crates import board
from ._shapes import loft, tube

SIZE = (1.795, 1.14, 0.10)
EDGE = SIZE[0] / 2
STILE = EDGE - 0.0225
LATH = 0.055
LEVELS = [0.04 + i * (SIZE[1] - 0.04 - LATH) / 4 for i in range(5)]
CEDAR = _kit.linear("#b6ac9e")
LICHEN = _kit.linear("#a5b798")


def carpentry(wood, nails):
    for x in (-STILE, STILE):
        # Split fibres at the end of the wet foot.
        profile = [(-0.0225, -0.0175), (0.0225, -0.0175),
                   (0.0225, 0.0175), (-0.0225, 0.0175)]
        rings = [[(x + dx * scale, y, h) for dx, y in profile]
                 for scale, h in ((0.93, 0), (1, 0.11), (1, SIZE[1]))]
        faces = loft(wood, rings, lambda i, j: (0, 0), True, True)
        _kit.paint(wood, CEDAR, faces)
        _kit.paint(wood, _kit.mul(CEDAR, 0.58), faces[:4])
        for dx, h in ((-0.014, 0.031), (0.006, 0.018), (0.012, 0.037)):
            panel(wood, [(x+dx, 0), (x+dx+0.003, 0), (x+dx+0.001, h)],
                  0.018, _kit.mul(CEDAR, 0.31))

    for i, (h, tint) in enumerate(zip(LEVELS, ("#aa9f90", "#bab2a4", "#aea699",
                                               "#e1c6a2", "#bdb8a9"))):
        color = _kit.linear(tint)
        # Eased sawn edges and a long, uneven band of heartwood.
        section = [(-0.0175, h), (-0.0175, h+LATH), (-0.0275, h+LATH),
                   (-0.0295, h+LATH-0.002), (-0.0295, h+0.002), (-0.0275, h)]
        rings = [[(x, y, z) for y, z in section] for x in (-EDGE, EDGE)]
        faces = loft(wood, rings, lambda i, j: (0, 0), True, True)
        _kit.paint(wood, color, faces)
        _kit.paint(wood, _kit.mul(color, 1.22), faces[1:3])
        _kit.paint(wood, _kit.mul(color, 0.64), faces[-2:])
        for j in range(3):
            a = -0.81 + j*0.55 + 0.07*sin(i*3+j)
            b = h + 0.014 + 0.012*j
            panel(wood, [(a, b), (a+0.22, b+0.005), (a+0.49, b-0.003),
                         (a+0.17, b+0.001)], 0.03, _kit.mul(color, 0.80))
        for x in (-STILE, STILE):
            stud(nails, x, h+0.0275, 0.0305, 0.006, IRON, 4)
            stud(nails, x, h+0.0275, -0.0185, 0.005, IRON, 4, True)

    # Brace across the backs of the two stiles.
    rings = [[(x-0.015*sign, y, z+0.023*sign)
              for y, sign in ((0.0175, -1), (0.0295, -1), (0.0295, 1), (0.0175, 1))]
             for x, z in ((-STILE, 0.023), (STILE, 1.117))]
    _kit.paint(wood, _kit.linear("#a39b91"), loft(wood, rings, lambda i, j: (0, 0), True, True))
    for x in (-STILE, STILE):
        stud(nails, x, 0.57 + x*0.625, -0.0305, 0.007, IRON, back=True)
    for x, width in ((-0.56, 0.12), (-0.405, 0.04), (0.16, 0.075), (0.59, 0.18)):
        panel(wood, [(x, 1.139), (x+width*0.19, 1.125), (x+width*0.44, 1.13),
                     (x+width*0.6, 1.119), (x+width, 1.139)], 0.0302, LICHEN)


def fittings(iron):
    for h in (LEVELS[0]+0.0275, LEVELS[-1]+0.0275):
        panel(iron, [(-0.886, h-0.021), (-0.66, h-0.011), (-0.6475, h),
                     (-0.66, h+0.011), (-0.886, h+0.021)], 0.031, IRON)
        panel(iron, [(-0.886, h-0.021), (-0.66, h-0.011), (-0.886, h-0.017)], 0.0315, RUST)
        rod(iron, -0.8865, 0.039, min(h, 1.096)-0.043, min(h, 1.096)+0.043, 0.011, IRON, 8)
        for x in (-0.842, -0.684):
            stud(iron, x, h, 0.032, 0.007, WORN, 4)
    # Loose oval bail hanging down the back, with the polished keeper scar.
    panel(iron, [(0.854, 0.895), (0.895, 0.882), (0.895, 0.951), (0.86, 0.94)],
          -0.0185, _kit.linear("#d8c5a7"), True)
    board(iron, (0.853, 0.0175, 0.902), (0.894, 0.046, 0.92), 0, IRON, skip="-y")
    path = [Vector((0.836+0.055*cos(i*tau/10), 0.045, 0.851+0.07*sin(i*tau/10)))
            for i in range(11)]
    _kit.paint(iron, _kit.mix(IRON, WORN, 0.35), tube(iron, path, 0.005, 4, hint=Vector((0, 1, 0))))


def build():
    wood, iron = _kit.new_bmesh(), _kit.new_bmesh()
    carpentry(wood, iron)
    fittings(iron)
    shadow = wood.copy()
    # Only the structural wood casts a shadow.
    bmesh.ops.delete(shadow, geom=[f for f in shadow.faces if not any(e.is_manifold for e in f.edges)],
                     context='FACES')
    parts = [_kit.Part(_kit.to_object(wood, "Split cedar", False), _kit.coat(0.16)),
             _kit.Part(_kit.to_object(iron, "Clenched iron", False), _kit.coat(0.38))]
    return _kit.Model("field-gate-leaf", SIZE, 420, parts, shadow, 0.045, ground=False, cull=False)
