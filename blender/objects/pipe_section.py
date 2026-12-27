"""Inside of the orchard drain. The socket starts at game -Z."""
from math import acos, cos, sin

from . import _kit

SIZE = (1.24, 1.22, 2.40)
RADIUS, AXIS, BED = 0.60, 0.60, 0.10
ARC = 50
CAST = _kit.linear("#b7b5ae")
LOW = _kit.linear("#979185")
SEAL = _kit.linear("#64635f")
POUR = _kit.linear("#c5c1b6")


def strip(bm, rows):
    """Each sample across the strip has a position, UV, tint and contact shade."""
    uv, tint = _kit.layers(bm)
    shade = []
    previous = None
    for row in rows:
        vertices = []
        for position, _, _, occlusion in row:
            vertices.append(bm.verts.new(position))
            shade.append(occlusion)
        if previous:
            for i in range(len(row) - 1):
                face = bm.faces.new((previous[i], previous[i+1], vertices[i+1], vertices[i]))
                for loop, sample in zip(face.loops, (last[i], last[i+1], row[i+1], row[i])):
                    loop[uv].uv = sample[1]
                    loop[tint] = (*sample[2], 1.0)
        previous, last = vertices, row
    return shade


def scan(distance, across):
    # The headwall maps 0.4 m of scan to each 15-degree bore segment.
    # Rotate to advance six tiles by one per bay, with no UV seam.
    return ((6*distance-across)/SIZE[2], (distance+6*across)/SIZE[2])


def ring(distance, depth, shift):
    radius = RADIUS + depth
    limit = acos((BED - AXIS) / radius)
    row = []
    for i in range(ARC + 1):
        angle = limit * (2*i/ARC - 1)
        height = AXIS + radius*cos(angle)
        # A slight lateral mismatch at the lip dies away at the benching.
        x = radius*sin(angle) + shift*min(1, (height-BED)/0.25)
        color = _kit.mix(LOW, CAST, min(1, (height-BED)/0.32))
        contact = 0.54 if i in (0, ARC) else 1
        if depth:
            color = SEAL
            contact = 0.58
        row.append(((x, SIZE[2]/2-distance, height), scan(distance, RADIUS*angle), color, contact))
    return row


def bench(distance):
    # Continue under the lips to the back of the socket.
    row = []
    for i in range(-5, 6):
        x, shade = [(0, 0.92), (0.095, 0.97), (0.24, 1), (0.315, 0.93),
                    (0.328, 0.54), (0.355, 0.47)][abs(i)]
        if i < 0:
            x = -x
        uv = scan(distance, x)
        row.append(((x, SIZE[2]/2-distance, BED), uv, POUR, shade))
    return row


def build():
    wall, bed = _kit.new_bmesh(), _kit.new_bmesh()
    # Two short sloping returns enclose the recessed gasket.
    wall_shade = strip(wall, [ring(0, 0, 0), ring(0.004, 0.012, 0),
                              ring(0.011, 0.012, 0), ring(0.015, 0, 0.002),
                              ring(SIZE[2], 0, 0)])
    bed_shade = strip(bed, [bench(SIZE[2]), bench(0)])
    parts = []
    for mesh, name, shade in ((wall, "Spun concrete and seal", wall_shade),
                              (bed, "Continuous benching", bed_shade)):
        ob = _kit.to_object(mesh, name, 30)
        _kit.set_shade(ob, shade)
        parts.append(_kit.Part(ob, _kit.concrete()))
    # Use local contact shade above. A long AO bake on an isolated bay
    # would carry socket shadows across the full length of each wall face.
    return _kit.Model("pipe-section", SIZE, 420, parts, _kit.new_bmesh(), 0.000001,
                      ground=False, cull=False)
