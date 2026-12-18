"""Seamed zinc rain barrel, gravity fed to a bib tap on the nearest leg."""

from math import pi, tau

from mathutils import Vector

from . import _kit
from ._garden import UP, radial
from ._hall import part
from ._kit import coat, linear, mul, new_bmesh
from ._play import beam
from ._roofs import EDGE, IRON, ZINC, box, panel
from ._shapes import tube
from ._square import turned

SIZE = (2.2, 2.8, 2.2)
DECK = 0.9
RADIUS = 0.99
EAVES = 2.5
SIDES = 20
POST = 0.99
OAK = _kit.weathered(0.42, 0.83)
BAND = linear("#65737a")


def stand(wood, iron, blocks, shadow):
    for bm in (wood, shadow):
        box(bm, (-1.1, 1.1), (-1.1, 1.1), (0.767, DECK), OAK)
        for a in (-POST, POST):
            for b in (-POST, POST):
                box(bm, (a - 0.095, a + 0.095), (b - 0.095, b + 0.095), (0, 0.767),
                    mul(OAK, 1 + b * 0.07), "frbl", True)

    for direction in range(4):
        along, away = radial(direction * pi / 2), radial((direction - 1) * pi / 2)

        def at(x, y, z):
            return x * along + y * away + z * UP

        # Sills and rails are let into the four uprights.
        for z, height, tone in ((0.073, 0.146, 0.8), (0.284, 0.158, 1.2)):
            end = 0.978 if direction % 2 else 1.098
            beam(wood, at(-end, 1.038, z), at(end, 1.038, z), 0.12, height,
                 mul(OAK, tone), caps=direction % 2 == 0)
        for sign in (-1, 1):
            beam(wood, at(sign * 0.89, 0.947, 0.35), at(sign * 0.44, 0.947, 0.785),
                 0.112, 0.103, mul(OAK, 1.1), caps=False)
            # Square bolt plates sit on the top rail.
            x = sign * POST
            panel(iron, [at(x + i * 0.028, 1.1, 0.284 + j * 0.028)
                         for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], IRON)

    # Leftover ballast stowed on the roof under the decking.
    for row in range(3):
        for j in range(2 if row < 2 else 1):
            x = 0.205 + j * 0.255 - row * 0.02
            box(blocks, (x, x + 0.245), (-0.59, -0.08), (row * 0.18, (row + 1) * 0.18),
                mul(_kit.CONCRETE_GREY, 0.92 + 0.09 * j), "frblt")
    box(shadow, (-1.1, 1.1), (-1.1, 1.1), (0, 0.35), OAK, "frblt")


def tank(shell, iron, shadow):
    # Rolled sheets. Thin bands follow the same facets as the barrel.
    faces = turned(shell, [(RADIUS, DECK), (RADIUS, EAVES)], SIDES, [ZINC])
    for j, face in enumerate(faces):
        _kit.paint(shell, mul(ZINC, (1, 0.87, 1.06, 0.92, 0.97)[j // 4]), [face])
        if j % 4 == 0:
            a = j * tau / SIDES
            p = radial(a) * (RADIUS + 0.002)
            q = p + (radial(a + tau / SIDES) - radial(a)) * 0.063
            panel(iron, [p + UP * DECK, q + UP * DECK, q + UP * EAVES, p + UP * EAVES], BAND)
    for z in (0.96, 1.65, 2.4):
        turned(shell, [(0.995, z - 0.026), (0.995, z + 0.026)], SIDES, [BAND])
    turned(shell, [(1.023, 2.473), (1.023, EAVES), (0.251, 2.71)],
           SIDES, [IRON, mul(ZINC, 0.84)])
    turned(shell, [(RADIUS, 2.473), (1.023, 2.473)], SIDES, [BAND])
    hatch = turned(iron, [(0.273, 2.698), (0.269, 2.76)], 10, [BAND], closed=True)
    _kit.paint(iron, EDGE, hatch[-2:])
    beam(iron, (-0.12, 0, 2.78), (0.12, 0, 2.78), 0.041, 0.04, IRON)
    turned(shadow, [(RADIUS, DECK), (RADIUS, EAVES), (0.25, 2.74)], 12, [ZINC, BAND], closed=True)


def plumbing(iron):
    def pipe(points, radius, color, sides=5, mouth=False):
        path = [Vector(p) for p in points]
        faces = tube(iron, path, radius, sides, cap_end=mouth, hint=Vector((0, 1, 0)))
        _kit.paint(iron, color, faces)
        if mouth:
            _kit.paint(iron, linear("#1e2327"), faces[-1:])

    # Overflow elbow at the shoulder, dark mouth beneath the lip.
    pipe([(0.91, 0, 2.29), (1.023, 0, 2.29), (1.057, 0, 2.25), (1.057, 0, 2.11)],
         0.041, BAND, 7, True)
    # Feed through the deck by the post. The cock faces into the clear bay.
    pipe([(-0.57, -0.76, 1.135), (-0.75, -0.968, 1.135), (-0.827, -1.01, 1.065),
          (-0.827, -1.01, 0.559), (-0.703, -1.01, 0.559), (-0.644, -1.01, 0.512),
          (-0.644, -1.01, 0.452)], 0.025, BAND, mouth=True)
    box(iron, (-0.925, -0.798), (-1.049, -0.969), (0.638, 0.673), ZINC, "frbtu")
    pipe([(-0.723, -1.01, 0.54), (-0.723, -1.01, 0.644)], [0.038, 0.021], EDGE)
    beam(iron, (-0.797, -1.01, 0.649), (-0.649, -1.01, 0.649), 0.025, 0.022, IRON)


def build():
    wood, iron, shell, blocks, shadow = (new_bmesh() for _ in range(5))
    stand(wood, iron, blocks, shadow)
    tank(shell, iron, shadow)
    plumbing(iron)
    return _kit.Model("water-tank", SIZE, 750, [
        part(wood, "stand"), part(shell, "rolled zinc", coat(0.51), 32),
        part(iron, "fittings", coat(0.44)), part(blocks, "blocks", _kit.concrete()),
    ], shadow, 0.31, cull=False)
