"""A child's ash wagon with its drawbar down, pointing along +X."""

from math import pi, sqrt

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._crockery import turn
from ._hall import part
from ._kit import linear, mul
from ._play import beam
from ._shapes import tube

SIZE = (.7, .3, .4)
RED = linear("#b98a86")
CREAM = linear("#e7ddc8")
ASH = linear("#ceb99f")
IRON = linear("#626c72")
TREAD = linear("#495259")
BACK, FRONT = -.35, .15
REAR_AXLE, FRONT_AXLE = BACK + .085, FRONT - .085
RADIUS = .075
BOTTOM, BED = .089, .112


def tray(wood):
    # Four boards seen from underneath as the wagon goes over.
    for i, tone in enumerate((.91, 1.06, .83, 1)):
        y = -.14 + i * .07
        board(wood, (BACK+.022, y, BOTTOM), (FRONT-.022, y+.07, BED), 0,
              mul(RED, tone), skip="-x +x -y +y")
    for s, end in [(-1, BACK), (1, FRONT)]:
        x, y = end - s*.011, s*.15
        board(wood, (x-.011, -.14, BOTTOM), (x+.011, .14, .163),
              1, mul(RED, .94), ASH, skip="-y +y")
        board(wood, (BACK, y-.01, BOTTOM), (FRONT, y+.01, .163), 0, RED, mul(RED, 1.2))
        for t in (-1, 1):
            u, v = end - s*.038, t*.124
            board(wood, (u-.016, v-.016, BED), (u+.016, v+.016, .3), 2,
                  mul(RED, .88 + .1*s*t), ASH, skip="-z")
        # The rails overhang the tires and butt against the full-width ends.
        y = s * .156
        for h in (.178, .237):
            board(wood, (BACK+.022, y-.016, h), (FRONT-.022, y+.016, h+.04), 0,
                  mul(CREAM, 1 if h > .2 else .89), skip="-x +x")
        board(wood, (x-.011, -.172, .178), (x+.011, .172, .277), 1, CREAM)
        # Thin scuffs at the ends where the red has rubbed off.
        points = [(end-s*u, s*.1605, z) for u, z in
                  ((.155, .162), (.004, .145), (.004, .162))]
        face(wood, points, [(u, z) for u, _, z in points], ASH, Vector((0, s, 0)))


def wheel(wheels, shadow, x, side):
    # Turn the profile in millimeters, then tip it onto the axle. The rubber
    # wraps over the outer edge of the cream disc. Its back is painted red.
    r = RADIUS * 1000
    rings = turn(wheels, [(164, r, 10, TREAD), (192, r, 10, TREAD),
                          (196, 53, 8, TREAD)], RED, sharp=(1,))
    _kit.paint(wheels, CREAM, [wheels.faces.get(rings[-1])])
    for ring in rings:
        for vertex in ring:
            u, v, depth = vertex.co
            vertex.co = (x + v, side * depth, RADIUS + side * u)
    tube(shadow, [Vector((x, side*y, RADIUS)) for y in (.164, .196)],
         RADIUS, 6, True, True, phase=pi/2)


def build():
    wood, metal, wheels, shadow = (_kit.new_bmesh() for _ in range(4))
    tray(wood)
    board(shadow, (BACK, -.16, BOTTOM), (FRONT, .16, .163), 0, RED)
    for s, end in [(-1, BACK), (1, FRONT)]:
        x, y = end - s*.011, s*.156
        board(shadow, (BACK, y-.016, .163), (FRONT, y+.016, .277), 0, CREAM, skip="-z")
        board(shadow, (x-.011, -.14, .163), (x+.011, .14, .277), 1, CREAM, skip="-y +y -z")

    for x in (REAR_AXLE, FRONT_AXLE):
        # The ends of the spindles stand proud as dark hub caps.
        axle = [Vector((x, y, RADIUS)) for y in (-.2, .2)]
        _kit.paint(metal, IRON, tube(metal, axle, .018, 5, True, True))
        board(shadow, (x-.014, -.17, .061), (x+.014, .17, BOTTOM), 1, IRON, skip="-y +y +z")
        for side in (-1, 1):
            wheel(wheels, shadow, x, side)

    pivot = [Vector((FRONT_AXLE, y, RADIUS)) for y in (-.03, .03)]
    _kit.paint(metal, IRON, tube(metal, pivot, .026, 5, True, True))
    # One flat of the hexagonal grip rests on the lawn.
    grip = [Vector((.33, y, .01*sqrt(3))) for y in (-.09, .09)]
    for bm in (wood, shadow):
        beam(bm, (FRONT_AXLE, 0, RADIUS), (.33, 0, grip[0].z), .036, .024, ASH, caps=False)
    _kit.paint(wood, RED, tube(wood, grip, .02, 6, True, True))
    board(shadow, (.31, -.09, 0), (.35, .09, .035), 1, RED)

    parts = [part(wood, "Painted ash", _kit.coat(.18)),
             part(wheels, "Disc wheels and tires", _kit.coat(.18), 55),
             part(metal, "Axles and pivot", _kit.coat(.34))]
    return _kit.Model("toy-wagon", SIZE, 440, parts, shadow, .017, ground=False, cull=False)
