"""The kid's bench, halfway through putting the running gear back on."""

from math import cos, tau

from mathutils import Vector

from . import _kit, _shapes
from ._crates import board
from ._garden import UP, radial, strip
from ._hall import part
from ._kit import linear, mul
from ._orchard import IRON, PINE
from ._square import turned
from ._sunroom import CREAM, FIR, OAK, SHELF, SLATE, bench

SIZE = (2.6, 1.3, 0.6)
TOP = 0.9
TIRE = linear("#24252a")
STEEL = linear("#b0b7ba")
BRASS = linear("#b79b5a")
CORD = linear("#843535")
BACK = Vector((0, 1, 0))


def bar(bm, points, radius, color, sides=4, caps=False, hint=BACK):
    path = [Vector(p) for p in points]
    faces = _shapes.tube(bm, path, radius, sides, caps, caps, hint=hint)
    _kit.paint(bm, color, faces)
    return faces


def wheel(bm, center, mounted):
    # From the inner sidewall across the tread, then down into the wheel dish.
    profile = [(0.063, -0.036), (0.063, 0.036), (0.04, 0.036), (0.013, 0.031)]
    faces = turned(bm, profile, 10 if mounted else 8, [TIRE, mul(TIRE, 1.34), CREAM], closed=True)
    _kit.paint(bm, TIRE, faces[-2:-1])
    _kit.paint(bm, IRON, faces[-1:])
    for v in {v for f in faces for v in f.verts}:
        x, y, z = v.co
        v.co = center + (Vector((x, -z, y)) if mounted else v.co)


def buggy(metal, tires):
    # Raised chassis, rear wing, motor can and both shock towers. The
    # wheels toward the glass have been taken off, leaving the stubs bare.
    board(metal, (-0.051, -0.086, TOP), (0.144, 0.086, 0.971), 0, IRON, skip="-z +z")
    board(metal, (-0.172, -0.093, 0.971), (0.253, 0.093, 0.986), 0, SLATE)
    board(metal, (-0.199, -0.146, 1.068), (-0.134, 0.146, 1.08), 1, SLATE)
    bar(metal, [(-0.011, -0.074, 1.023), (-0.011, 0.051, 1.023)], 0.037, STEEL, 8, True)
    bar(metal, [(-0.011, -0.078, 1.023), (-0.011, -0.058, 1.023)], 0.039, STEEL, 8, True)
    board(metal, (0.043, -0.056, 0.986), (0.151, 0.049, 1.033), 0, IRON, skip="-z")
    bar(metal, [(-0.011, -0.079, 1.023), (-0.011, -0.096, 1.023)], 0.014, IRON, 5, True)
    for x in (-0.116, 0.222):
        wheel(tires, Vector((x, -0.193, 0.989)), True)
        board(metal, (x - 0.022, -0.189, 0.969), (x + 0.022, 0.191, 0.989), 1, IRON)
        board(metal, (x - 0.011, -0.067, 0.989), (x + 0.011, 0.067, 1.068), 1, SLATE)
        for sign in (-1, 1):
            a = Vector((x, sign * 0.157, 0.983))
            b = Vector((x, sign * 0.051, 1.064))
            bar(metal, [a, b], 0.007, STEEL)
            bar(metal, [a.lerp(b, 0.24), a.lerp(b, 0.94)], 0.016, BRASS, 4, True)
            if x < 0:
                bar(metal, [(-0.16, sign * 0.048, 1.071), (x, sign * 0.048, 1.039)], 0.01, IRON)
    for x, y in [(0.441, -0.182), (0.56, -0.086)]:
        wheel(tires, Vector((x, y, TOP + 0.036)), False)


def shell(bm):
    # An inverted open shell. Its two roof corners rest on the bench.
    stations = [(-0.762, 0.081, 0.077), (-0.664, 0.113, 0.064),
                (-0.624, 0.126, 0), (-0.509, 0.119, 0), (-0.43, 0.104, 0.058),
                (-0.331, 0.076, 0.072)]
    sections = []
    for x, width, low in stations:
        sections.append([Vector((x, -0.087 + y * width, TOP + h)) for y, h in
                         [(-1, 0.114), (-0.83, 0.078), (-0.55, low), (0.55, low),
                          (0.83, 0.078), (1, 0.114)]])
    for i, (a, b) in enumerate(zip(sections, sections[1:])):
        for j in range(5):
            glass = (j in (1, 3) and i == 2) or (j == 2 and i in (1, 3))
            color = IRON if glass else SLATE
            if i == 1 and j in (0, 4):
                color = CREAM
            strip(bm, [a[j], b[j], a[j + 1], b[j + 1]], [color] * 4)


def tools(bm):
    # Screw vise, jaw liners and a sliding tommy bar.
    board(bm, (-1.24, -0.235, TOP), (-0.997, -0.039, 0.94), 0, IRON, skip="-z")
    board(bm, (-1.207, -0.276, 0.939), (-1.03, -0.074, 1.018), 1, SLATE)
    for y in (-0.265, -0.15):
        board(bm, (-1.223, y, 1.003), (-1.013, y + 0.053, 1.087), 0, SLATE, top=STEEL)
    bar(bm, [(-1.118, -0.298, 0.973), (-1.118, -0.268, 0.973)], 0.025, STEEL, 6, True)
    bar(bm, [(-1.243, -0.286, 0.916), (-1.075, -0.286, 0.993)], 0.007, STEEL, 4, True)

    center = Vector((-0.875, 0.091, TOP))
    faces = turned(bm, [(0.064, 0), (0.064, 0.134), (0.071, 0.161)],
                   8, [SLATE, STEEL], center, True)
    _kit.paint(bm, IRON, faces[-2:])
    for i, color in enumerate((CORD, FIR, SLATE)):
        start = center + radial(i * 1.61) * 0.032 + UP * 0.158
        end = start + radial(i * 1.61) * 0.061 + UP * (0.134 + i * 0.023)
        neck = start.lerp(end, 0.4)
        bar(bm, [start, neck], 0.006, STEEL, 3)
        bar(bm, [neck, end], [0.014, 0.021], color, 4, True)

    # L keys in a little beech rack and a strapped pack with a loose lead.
    board(bm, (0.726, -0.216, TOP), (0.858, -0.16, 0.954), 0, FIR, skip="-z")
    for i in range(4):
        x = 0.747 + i * 0.03
        z = 1.042 - 0.016 * i
        bar(bm, [(x, -0.19, 0.951), (x, -0.19, z), (x + 0.034, -0.19, z)], 0.005, IRON, 3)
    board(bm, (0.377, 0.074, TOP), (0.594, 0.158, 0.96), 0, SLATE, skip="-z")
    board(bm, (0.464, 0.073, TOP), (0.506, 0.159, 0.961), 0, TIRE, skip="-z")
    bar(bm, [(0.59, 0.103, 0.939), (0.64, 0.091, 0.969), (0.69, 0.028, 0.905),
             (0.769, 0.044, 0.905)], 0.006, CORD, 3)
    board(bm, (0.764, 0.032, TOP), (0.791, 0.054, 0.919), 0, IRON, skip="-z")


def lamp(bm):
    center = Vector((1.093, 0.089, TOP))
    faces = turned(bm, [(0.114, 0), (0.088, 0.034)], 8, [SLATE], center, True)
    _kit.paint(bm, SLATE, faces[-2:])
    for sign in (-1, 1):
        y = 0.089 + sign * 0.019
        bar(bm, [(1.093, y, 0.93), (1.186, y, 1.091), (0.907, y, 1.272)], 0.012, IRON)
    for x, z in [(1.186, 1.091), (0.907, 1.272)]:
        bar(bm, [(x, 0.056, z), (x, 0.122, z)], 0.021, BRASS, 5, True)
    shade = bar(bm, [(0.906, 0.089, 1.269), (0.861, 0.089, 1.23), (0.806, 0.089, 1.17)],
                [0.023, 0.043, 0.106], SLATE, 8, True)
    _kit.paint(bm, CREAM, shade[-1:])


def supplies(wood, metal):
    # Open slat crate and spares on the low rack.
    board(metal, (-0.947, -0.246, SHELF), (-0.434, 0.132, SHELF + 0.004),
          0, OAK, skip="-z")
    for x in (-0.947, -0.456):
        board(wood, (x, -0.221, SHELF + 0.004), (x + 0.022, 0.107, 0.731), 1, OAK, skip="-z")
    for y in (-0.246, 0.112):
        for j in range(3):
            z = SHELF + 0.004 + j * 0.079
            board(wood, (-0.946, y, z), (-0.434, y + 0.02, z + 0.065), 0,
                  PINE if j == 1 else FIR, skip="-z" if j == 0 else "")
    for x in (-0.821, -0.643):
        bar(metal, [(x, -0.076, SHELF), (x + 0.04, -0.08, 0.754)], 0.069, IRON, 5, True)
    # A loose end unwinds from the two turns of cable.
    center = Vector((0.413, -0.043, SHELF + 0.017))
    coil = [center + radial(i * tau / 8) * 0.166 + UP * (i * 0.0041) for i in range(17)]
    coil.extend([center + Vector((0.214, 0.098, 0)), center + Vector((0.36, 0.106, 0))])
    bar(metal, coil, 0.016, CORD, 3, hint=UP)


def build():
    wood, metal, tires, rag, shadow = (_kit.new_bmesh() for _ in range(5))
    bench(wood, shadow, SIZE[0], TOP, staging=False)
    buggy(metal, tires)
    shell(metal)
    tools(metal)
    lamp(metal)
    supplies(wood, metal)
    for i in range(6):
        a, b = (0.934 + j * 0.048 for j in (i, i + 1))
        points = [Vector((x, v, 0.914 + 0.013 * cos(72 * x))) for x, v in
                  [(a, -0.054), (b, -0.054), (a, -0.298), (b, -0.298)]]
        strip(rag, points, [mul(CREAM, 0.83 if i % 2 else 1)] * 4)
    for lo, hi in [((-0.2, -0.23, TOP), (0.3, 0.23, 1.08)),
                   ((-0.947, -0.246, SHELF), (-0.434, 0.13, 0.731)),
                   ((-1.24, -0.273, TOP), (-1.0, -0.039, 1.08)),
                   ((-0.76, -0.21, TOP), (-0.33, 0.03, 1.01))]:
        board(shadow, lo, hi, 0, IRON)
    parts = [part(wood, "Bench and parts crate"), part(metal, "Buggy and tools", _kit.coat(0.47), 39),
             part(tires, "Wheels", _kit.coat(0.16), 43), part(rag, "Wiping rag", _kit.coat(0.09))]
    return _kit.Model("workbench", SIZE, 1500, parts, shadow, 0.005, cull=False)
