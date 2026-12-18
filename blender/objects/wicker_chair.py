"""A tub chair with a bound rim, a box cushion and a loose mustard pillow."""

from mathutils import Vector

from . import _kit, _shapes
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mul
from ._sunroom import SLATE

SIZE = (0.7, 0.85, 0.7)
CANE = linear("#ae8050")
BIND = linear("#d1a973")
SHADOW = linear("#754b2e")
MUSTARD = linear("#d7a441")


def weave(bm):
    # Narrow dark rows in the skirt and a wider band at each binding.
    edge = [(-0.32, -0.35), (0.32, -0.35), (0.35, -0.32), (0.35, 0.32),
            (0.32, 0.35), (-0.32, 0.35), (-0.35, 0.32), (-0.35, -0.32)]
    rows = [(0, 0.98, SHADOW), (0.028, 1, CANE), (0.046, 1, BIND), (0.055, 0.97, SHADOW)]
    for j in range(6):
        rows.extend([(0.092 + j * 0.047, 0.97, mul(CANE, 1 - 0.15 * (j % 2))),
                     (0.102 + j * 0.047, 0.965, SHADOW)])
    rows.extend([(0.352, 1, BIND), (0.372, 1, CANE), (0.379, 0.98, SHADOW)])
    rings = [[(x * scale, y * scale, z) for x, y in edge] for z, scale, _ in rows]
    faces = _shapes.loft(bm, rings, lambda i, j: (0, 0), cap_end=True)
    for i, (_, _, color) in enumerate(rows[1:]):
        _kit.paint(bm, color, faces[i * 8:i * 8 + 8])
    _kit.paint(bm, SHADOW, faces[-1:])
    # Splints over alternate courses in the three broad exposed panels.
    for normal in (Vector((0, -1, 0)), Vector((1, 0, 0)), Vector((-1, 0, 0))):
        along = UP.cross(normal)
        for j in range(-4, 5):
            for k in range(3):
                base = normal * 0.341 + along * (0.066 * j) + UP * (0.056 + k * 0.094 + (j % 2) * 0.047)
                points = [base + along * x + UP * z for x, z in
                          [(-0.017, -0.004), (0.006, -0.004), (0.017, 0.046), (-0.006, 0.046)]]
                face(bm, points, [(0, 0)] * 4, mul(BIND, 0.87), normal)


def rim(bm, path, hint):
    faces = _shapes.tube(bm, path, 0.019, 4, True, True, hint=hint)
    for i, f in enumerate(faces):
        _kit.paint(bm, BIND if (i // 4 + i % 4) % 2 else CANE, [f])


def rails(bm):
    # The arm bindings turn up from the seat and meet the taller back.
    for sign in (-1, 1):
        path = [Vector((sign * 0.33, y, h)) for y, h in
                [(-0.31, 0.528), (-0.26, 0.562), (-0.09, 0.568),
                 (0.085, 0.586), (0.19, 0.623), (0.27, 0.63)]]
        rings = []
        for x, y, h in path:
            rings.append([(-0.016 + x, y, 0.367), (-0.016 + x, y, h),
                          (0.016 + x, y, h), (0.016 + x, y, 0.367)])
        faces = _shapes.loft(bm, rings, lambda i, j: (0, 0), True, True)
        _kit.paint(bm, mul(CANE, 0.87), faces)
        rim(bm, [Vector((sign * 0.33, -0.32, 0.365)), *path], Vector((1, 0, 0)))
        for p in path[1:-1]:
            a = Vector((sign * 0.348, p.y, 0.37))
            b = Vector((a.x, a.y, p.z))
            face(bm, [a, a + Vector((0, 0.018, 0)), b, b - Vector((0, 0.018, 0))],
                 [(0, 0)] * 4, BIND, Vector((sign, 0, 0)))

    rings, path = [], []
    for j in range(-4, 5):
        t = j / 4
        x = 0.33 * t
        h = 0.83 - 0.125 * t ** 2
        y = 0.328 - 0.048 * t * t
        path.append(Vector((x, y, h)))
        rings.append([(x, 0.251, 0.374), (x, 0.349, 0.374),
                      (x, y + 0.02, h), (x, y - 0.024, h)])
    faces = _shapes.loft(bm, rings, lambda i, j: (0, 0), True, True)
    _kit.paint(bm, CANE, faces)
    for j in range(8):
        _kit.paint(bm, mul(CANE, 0.77 + 0.28 * (j % 2)), faces[j * 4 + 3:j * 4 + 4])
    rim(bm, [Vector((-0.33, 0.28, 0.62)), *path, Vector((0.33, 0.28, 0.62))],
        Vector((0, 1, 0)))


def cushions(bm):
    def outline(a, b, r):
        return [(-a + r, -b), (a - r, -b), (a, -b + r), (a, b - r),
                (a - r, b), (-a + r, b), (-a, b - r), (-a, -b + r)]

    rings = [[(x, y - 0.047, z) for x, y in outline(r, r, 0.05)]
             for z, r in [(0.382, 0.279), (0.399, 0.302), (0.418, 0.302),
                          (0.424, 0.302), (0.448, 0.278), (0.456, 0.196)]]
    faces = _shapes.loft(bm, rings, lambda i, j: (j * 0.26, rings[i][0][2]), cap_end=True)
    _kit.paint(bm, SLATE, faces)
    _kit.paint(bm, linear("#96acb9"), faces[16:24])
    # Pinched corners, a dished center and a little roll to one side.
    rings = []
    for depth, scale in [(0.079, 0.58), (0, 1), (-0.073, 0.76), (-0.091, 0.3), (-0.077, 0.09)]:
        ring = []
        for u, v in outline(0.206, 0.146, 0.022):
            x, z = u * scale, v * scale
            ring.append((x + 0.04 - z * 0.15, depth + 0.138 + z * 0.32, 0.602 + z + x * 0.15))
        rings.append(ring)
    faces = _shapes.loft(bm, rings, lambda i, j: (rings[i][j % 8][0], rings[i][j % 8][2]), True, True)
    _kit.paint(bm, MUSTARD, faces)
    _kit.paint(bm, mul(MUSTARD, 0.58), faces[-1:])


def build():
    cane, cloth, shadow = (_kit.new_bmesh() for _ in range(3))
    weave(cane)
    rails(cane)
    cushions(cloth)
    board(shadow, (-0.35, -0.35, 0), (0.35, 0.35, 0.45), 0, CANE)
    board(shadow, (-0.34, 0.25, 0.45), (0.34, 0.35, 0.805), 0, CANE)
    for x in (-0.33, 0.33):
        board(shadow, (x - 0.02, -0.32, 0.45), (x + 0.02, 0.25, 0.565), 0, CANE)
    parts = [part(cane, "Woven cane", _kit.coat(0.24), 38),
             part(cloth, "Linen cushions", _kit.cloth(), True)]
    return _kit.Model("wicker-chair", SIZE, 900, parts, shadow, 0.006)
