"""A torn orange route marker, ends hanging toward game +Z."""

from mathutils import Vector

from . import _kit
from ._garden import strip
from ._hall import part
from ._kit import linear, mul
from ._shapes import loft, tube

SIZE = (0.24, 0.34, 0.24)
COTTON = linear("#ed873d")
FADE = linear("#ffae61")


def build():
    rag = _kit.new_bmesh()
    # Clipped corners leave the full 150 mm square clear. Let the
    # binding ride up a little on the side opposite the knot.
    path = [(-83, -71), (-71, -83), (71, -83), (83, -71),
            (83, 71), (71, 83), (-71, 83), (-83, 71)]
    rings = [[(x / 1000, y / 1000, (h + x * 0.055 + y * 0.052) / 1000)
              for x, y in path] for h in (281, 331)]
    faces = loft(rag, rings, lambda i, j: (0, 0))
    _, tint = _kit.layers(rag)
    for f in faces:
        for i, loop in enumerate(f.loops):
            loop[tint] = (*(COTTON if i < 2 else FADE), 1)
    # Each diagonal fold rolls back under the other, closing on the post side.
    for sign in (-1, 1):
        a = Vector((-0.028 * sign, -0.098, 0.284))
        b = Vector((0.028 * sign, -0.098, 0.320))
        knot = tube(rag, [a, b], 0.021, 3, True, True, hint=Vector((0, 1, 0)),
                    phase=0.46 * sign)
        for i, f in enumerate(knot):
            _kit.paint(rag, [FADE, mul(COTTON, 0.72), COTTON, COTTON, FADE][i], [f])

    # The two edges of each free end turn independently in the breeze.
    for edge in [
        [(-25, 92, 301), (8, 111, 293), (-65, 116, 218), (-21, 97, 204),
         (-46, 91, 107), (2, 116, 119), (-79, 119, 17), (-32, 98, 23)],
        [(1, 103, 292), (29, 91, 309), (36, 98, 211), (79, 116, 228),
         (71, 119, 134), (112, 88, 153)],
    ]:
        points = [Vector((x, -y, z)) / 1000 for x, y, z in edge]
        colors = [mul(COTTON, k) for k in (0.63, 1, 1.17, 0.82, 0.71, 1.16)] + [FADE, COTTON]
        strip(rag, points, colors)
        a, b = points[-2:]
        for i in (0, 1, 2):
            tip = a.lerp(b, i / 3) - Vector((0, 0, (0.017, 0.008, 0.016)[i]))
            strip(rag, [a.lerp(b, i / 3), tip, a.lerp(b, (i + 1) / 3)],
                  [COTTON, FADE, FADE])
    # Give the two skins a thread's thickness, including the torn ends.
    rag.normal_update()
    for v in rag.verts:
        if v.co.z < 0.28 or v.co.y < -0.087:
            v.co.y += 0.0003 if v.normal.y > 0 else -0.0003
    shadow = rag.copy()
    parts = [part(rag, "Knotted cotton", _kit.coat(0.07))]
    parts[0].shadow_floor = 0.73
    return _kit.Model("rag-tie", SIZE, 64, parts, shadow, 0.006, ground=False, cull=False)
