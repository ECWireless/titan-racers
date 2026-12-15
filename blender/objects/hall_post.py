"""Square hall post with a stopped chamfer above the iron shoe."""

from mathutils import Vector

from . import _crates, _hall, _kit, _shapes

NAME = "hall-post"
SIZE = (0.2, 3.0, 0.2)
CAP = 90
CORNERS = [(1, 1), (-1, 1), (-1, -1), (1, -1)]


def build():
    stone, wood, iron = (_kit.new_bmesh() for _ in range(3))
    rings = [[(i * r, j * r, z) for i, j in CORNERS]
             for r, z in [(0.1, 0), (0.1, 0.294), (0.094, 0.3)]]
    _shapes.loft(stone, rings, lambda i, j: (0.2 * j, rings[i][0][2]))
    _kit.paint(stone, _kit.linear("#b8ad9b"))
    shoe = [[(i * r, j * r, z) for i, j in CORNERS] for r, z in [(0.094, 0.3), (0.098, 0.376)]]
    _shapes.loft(iron, shoe, lambda i, j: (0, 0))
    _kit.paint(iron, _kit.STEEL)
    timber = _kit.weathered(0.46, 0.94)
    # A square runs into the octagonal section over a short triangular stop.
    for index, (i, j) in enumerate(CORNERS):
        out = Vector((i, j, 0))
        normal = Vector(((i - j) / 2, (j + i) / 2, 0))
        across = Vector((-normal.y, normal.x, 0))
        corner = Vector((i * 0.098, j * 0.098, 0))
        levels = [(0.376, 0), (0.47, 0), (0.53, 0.016), (2.49, 0.016), (2.55, 0), (3, 0)]
        for (z, d), (top, cut) in zip(levels, levels[1:]):
            points = [corner + across * u + Vector((0, 0, h)) for u, h in
                      [(d, z), (0.196 - d, z), (0.196 - cut, top), (cut, top)]]
            _crates.face(wood, points, [(p.z, p.dot(across) + index * 0.2) for p in points],
                         timber, normal)
        points = [corner + Vector((0, 0, 0.47)), corner + Vector((0, 0, 2.55))]
        for axis in [Vector((i, 0, 0)), Vector((0, j, 0))]:
            points.extend([corner - axis * 0.016 + Vector((0, 0, h)) for h in (0.53, 2.49)])
        bevel = [points[k] for k in [0, 2, 3, 1, 5, 4]]
        _crates.face(wood, bevel, [(p.z, p.dot(across)) for p in bevel], _kit.mul(timber, 1.1), out)
        points = [normal * 0.1 + across * (a * 0.018) + Vector((0, 0, 2.69 + b * 0.018))
                  for a, b in CORNERS]
        _crates.face(iron, points, [(0, 0)] * 4, _kit.STEEL, normal)
        if index % 2:
            continue
        x = -0.036 if index == 0 else 0.021
        points = [normal * 0.099 + across * (x + a) + Vector((0, 0, h)) for a, h in
                  [(0, 0.376), (0.005, 0.376), (0.01, 0.73 + index * 0.082)]]
        _crates.face(wood, points, [(p.z, p.dot(across)) for p in points], _hall.SHADOW, normal)
    shadow = _kit.new_bmesh()
    _crates.board(shadow, (-0.1, -0.1, 0), (0.1, 0.1, 3), 2, timber)
    parts = [_hall.part(stone, "Dressed foot", _kit.concrete()), _hall.part(wood, "Post"),
             _hall.part(iron, "Shoe and pegs", _kit.coat(0.32))]
    return _kit.Model(NAME, SIZE, CAP, parts, shadow, 0.052)
