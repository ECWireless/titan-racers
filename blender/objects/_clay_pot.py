"""Loose flowerpots. build() takes the nominal diameter in centimeters."""

from math import sin

from mathutils import Vector

from . import _kit
from ._crockery import turn
from ._hall import part
from ._kit import linear, mix, mul
from ._paved_yard import DAMP, LIME
from ._square import turned

CLAY = linear("#cfa69e")
PATINA = linear("#a6afa2")


def build(diameter=32):
    bm, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    r, h = diameter * 5, diameter * 11
    inside = mul(CLAY, 0.65)
    # Two matching tapers. Keep the extra clay of the collar on the outside.
    rings = turn(bm, [
        (0, 14, 3, DAMP), (0, r * 0.62, 6, DAMP), (h * 0.79, r - 12, 8, CLAY),
        (h * 0.79 + 3, r, 8, DAMP), (h, r, 8, LIME), (h, r - 12, 8, CLAY),
        (12, r * 0.62 - 10, 6, inside), (12, 14, 3, inside),
    ], DAMP, sharp=(1, 2, 3, 4, 5, 6))
    # Replace the two caps by the bore through the floor.
    lower, upper = rings[0], rings[-1]
    for ring in (lower, upper):
        bm.faces.remove(next(f for f in ring[0].link_faces if set(f.verts) == set(ring)))
    for j in range(len(lower)):
        face = bm.faces.new([lower[j], lower[j - 1], upper[j - 1], upper[j]])
        _kit.paint(bm, mul(DAMP, 0.66), [face])

    _, tint = _kit.layers(bm)
    for row in range(1, 6):
        for j, vert in enumerate(rings[row]):
            phase = diameter * 1.73 + j * 2.53
            salt = 0.5 + 0.5 * sin(phase + row * 0.52)
            for loop in vert.link_loops:
                z = loop.face.calc_center_median().z * 1000
                if z < 1:
                    continue
                if row == 1:
                    color = mix(CLAY, PATINA, 0.04 + 0.14 * salt)
                elif row == 2 and z < h * 0.79:
                    # The overhang shades this edge in the bake.
                    color = mix(CLAY, LIME, 0.29 + 0.41 * salt)
                elif row in (2, 3):
                    color = mul(CLAY, 0.67 if abs(z - h * 0.79) < 4 else 0.98)
                elif row == 5 and z < h - 1:
                    color = inside
                else:
                    color = mix(CLAY, LIME, 0.04 + 0.43 * salt ** 3)
                loop[tint] = (*color, 1)
    turned(shadow, [(r * 0.00062, 0), (r / 1000, h / 1000)], 8, [], closed=True)
    body = part(bm, "Unglazed clay", _kit.coat(0.11), True)
    # The wall joins six corners to eight. Use the cone's exact slope at
    # both rings so the unequal triangles don't scallop the highlights.
    mesh = body.object.data
    normals = [n.vector.copy() for n in mesh.corner_normals]
    for face in mesh.polygons:
        if not 0.05 < abs(face.normal.z) < 0.5:
            continue
        for index in face.loop_indices:
            x, y, _ = mesh.vertices[mesh.loops[index].vertex_index].co
            n = Vector((x, y, 0)).normalized()
            if face.normal.z < 0:
                n.z = -(r - 12 - r * 0.62) / (h * 0.79)
            else:
                n.negate()
                n.z = (r - 12 - (r * 0.62 - 10)) / (h - 12)
            normals[index] = n.normalized()
    # Keep the original bake and change only the exported corner normals.
    kept = mesh.attributes.new("kept_normal", "FLOAT_VECTOR", "CORNER")
    kept.data.foreach_set("vector", [c for n in normals for c in n])
    size = (diameter / 100, h / 1000, diameter / 100)
    return _kit.Model(f"clay-pot-{diameter}", size, 100, [body], shadow, 0.03,
                      ground=False, cull=False)
