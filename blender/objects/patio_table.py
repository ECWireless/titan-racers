"""A slatted oak garden table, with a cup and three windfalls."""

from math import tau

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import tube
from ._square import turned

SIZE = (1.46, 0.75, 0.96)
UNDER, TOP = 0.646, 0.677
OAK = linear("#aba395")
SCRUBBED = linear("#cdc5b4")
PEG = linear("#736a61")
CLAY = linear("#c39b94")
ENAMEL = linear("#eee9d8")
BLUE = linear("#405d75")


def joinery(wood, shadow):
    for i, tone in enumerate((0.93, 1, 0.89, 1.08, 1.02, 0.95, 1)):
        y = (i - 3) * 0.13
        board(wood, (-0.6238, y - 0.06, UNDER), (0.6238, y + 0.06, TOP), 0,
              mul(OAK, tone), mul(SCRUBBED, tone), skip="-x +x")
    board(shadow, (-0.7, -0.45, UNDER), (0.7, 0.45, TOP), 0, OAK)
    for side in (-1, 1):
        x = side * 0.6
        board(wood, (side * 0.662 - 0.038, -0.45, UNDER),
              (side * 0.662 + 0.038, 0.45, TOP), 1, OAK, mul(SCRUBBED, 0.91))
        y = side * 0.35
        # Aprons between the posts. Two cross bearers support the middle
        # of the slats. Keep the lower end stretchers above the kart lane.
        board(wood, (-0.55, y - 0.017, 0.589), (0.55, y + 0.017, UNDER - 0.002), 0,
              mul(OAK, 0.93), skip="-x +x +z")
        u = side * 0.313
        board(wood, (u - 0.035, -0.332, 0.603), (u + 0.035, 0.332, UNDER - 0.002),
              1, OAK, skip="-y +y")
        for bm in (wood, shadow):
            board(bm, (x - 0.024, -0.3, 0.427), (x + 0.024, 0.3, 0.5),
                  1, mul(OAK, 0.81), skip="-y +y")
        for end in (-1, 1):
            y = end * 0.35
            for bm in (wood, shadow):
                board(bm, (x - 0.05, y - 0.05, 0), (x + 0.05, y + 0.05, UNDER),
                      2, mul(OAK, 0.87 + side * end * 0.09), skip="-z +z")
            for h, across, normal in [(0.466, Vector((0, 1, 0)), Vector((side, 0, 0))),
                                      (0.614, Vector((1, 0, 0)), Vector((0, end, 0)))]:
                center = Vector((x, y, h)) + normal * 0.051
                pts = [center + d * 0.014 for d in (across, UP, -across, -UP)]
                face(wood, pts, [(v.x + v.y, v.z) for v in pts], PEG, normal)
    mark = Vector((-0.214, -0.125, TOP + 0.0006))
    for i in range(9):
        points = [mark + radial(tau * step / 10) * r for step, r in
                  ((i, 0.034), (i, 0.039), (i + 1, 0.039), (i + 1, 0.034))]
        face(wood, points, [(p.x, p.y) for p in points], mul(OAK, 0.83 + i * 0.032), UP)


def mug(bm):
    center = Vector((0.405, -0.206, TOP))
    faces = turned(bm, [(0.033, 0), (0.039, 0.066), (0.037, 0.073),
                        (0.031, 0.013)], 7, [ENAMEL, BLUE, mul(ENAMEL, 0.79)], center)
    _kit.paint(bm, mul(BLUE, 0.5), [bm.faces.new([f.verts[3] for f in faces[-7:]])])
    path = [center + Vector((x, 0, h)) for x, h in
            ((0.035, 0.056), (0.064, 0.059), (0.062, 0.03), (0.032, 0.014))]
    _kit.paint(bm, BLUE, tube(bm, path, 0.006, 3, hint=Vector((0, 1, 0))))


def windfalls(bm):
    center = Vector((0.139, -0.122, TOP))
    faces = turned(bm, [(0.085, 0), (0.113, 0.026), (0.083, 0.005)], 8,
                   [CLAY, mul(CLAY, 1.16)], center)
    _kit.paint(bm, CLAY, [bm.faces.new([f.verts[3] for f in faces[-8:]])])
    _kit.paint(bm, mul(CLAY, 0.75), [bm.faces.new([f.verts[0] for f in faces[:8]][::-1])])
    _, tint = _kit.layers(bm)
    for i, color in enumerate(("#b65d66", "#aec46e", "#a14955")):
        foot = center + radial(0.42 + i * tau / 3) * 0.045 + UP * 0.005
        # A dimple where the stalk pulls on the blushed shoulders.
        faces = turned(bm, [(0.02, 0), (0.037, 0.031), (0.025, 0.061)], 5, [], foot)
        dip = bm.verts.new(foot + UP * 0.056)
        for f in faces[-5:]:
            bm.faces.new([f.verts[3], f.verts[2], dip])
        for f in faces:
            for v in f.verts:
                p = v.co - foot
                blush = mix(linear(color), linear("#e3d792"), 0.22 + 5 * p.x)
                for loop in v.link_loops:
                    loop[tint] = (*mul(blush, 0.68 + 7 * p.z), 1)
        for loop in dip.link_loops:
            loop[tint] = (*PEG, 1)
        tip = dip.co + radial(i) * 0.006 + UP * 0.012
        for j in (0, 1):
            d = radial(i + j * tau / 4) * 0.004
            face(bm, [dip.co - d, dip.co + d, tip], [(0, 0)] * 3, PEG, d.cross(UP))


def build():
    wood, cup, fruit, shadow = (_kit.new_bmesh() for _ in range(4))
    joinery(wood, shadow)
    mug(cup)
    windfalls(fruit)
    parts = [part(wood, "Silvered oak"), part(cup, "Enamel", _kit.coat(0.61), 64),
             part(fruit, "Windfalls", _kit.coat(0.29), 72)]
    return _kit.Model("patio-table", SIZE, 380, parts, shadow, 0.003, cull=False)
