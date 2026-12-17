"""A car tire slung from the fork of the yard's apple tree."""

from math import cos, pi, sin, sqrt, tau

from mathutils import Matrix, Vector

from . import _kit
from ._hall import part
from ._kit import linear, mix
from ._shapes import loft, tube

SIZE = (0.62, 1.62, 0.30)
TURN = Matrix.Rotation(0.044, 3, "Z")
UP = Vector((0, 0, 1))
# Blender +Y is game -Z. Heights here are above the tire's foot.
LIMB = Vector((0.361, -0.482, 0.798)).normalized()
FORK = UP * 1.556
CORD = 0.025
ROPE_RADIUS = CORD / sqrt(3)  # A 25 mm side on the three-ply section.
BORE = 0.063
RUBBER = linear("#5a5d60")
WORN = linear("#777a7b")
MOSS = linear("#687456")
HEMP = linear("#f1e4bc")
TWIST = linear("#746553")


def circle(bm, radius, depth, count):
    ring = []
    for j in range(count):
        a = -tau * j / count
        p = Vector((radius * cos(a), depth, 0.3 + radius * sin(a)))
        ring.append(bm.verts.new(TURN @ p))
    return ring


def tire(bm):
    # The recessed strip between the bead and the raised lettering band
    # needs fewer points than the two silhouettes on either side of it.
    side = [(0.163, -0.088, 16), (0.201, -0.085, 8),
            (0.246, -0.100, 16), (0.30, -0.072, 16)]
    profile = side + [(r, -y, n) for r, y, n in reversed(side)]
    rings = [circle(bm, r, y, n) for r, y, n in profile]
    _, tint = _kit.layers(bm)
    normals = []
    for i, a in enumerate(rings):
        b = rings[(i + 1) % len(rings)]
        for j in range(16):
            quad = [a[(j - 1) * len(a) // 16], a[j * len(a) // 16],
                    b[j * len(b) // 16], b[(j - 1) * len(b) // 16]]
            f = bm.faces.new(list(dict.fromkeys(quad)))
            for loop in f.loops:
                k = quad.index(loop.vert)
                p = TURN.transposed() @ loop.vert.co
                out = Vector((p.x, 0, p.z - 0.3)).normalized()
                if i == 7:
                    normal = -out
                    color = mix(RUBBER, MOSS, max(0, 1 - (p.z - 0.137) / 0.052))
                elif i == 3:
                    normal = out + out.cross(Vector((0, 1, 0))) * (0.07 if k in (1, 2) else -0.07)
                    color = mix(RUBBER, WORN, (0.24, 0.93, 0.81, 0.17)[k])
                else:
                    front = i < 3
                    band = min(i, 6 - i)
                    outer = (k >= 2) == front
                    # Radial tilt of the normal and sun bleaching at
                    # each edge of the bead, band and shoulder.
                    slope, fade = [
                        [(-0.79, 0.74), (0.18, 0.25)],
                        [(-0.28, 0.18), (0.02, 0.99)],
                        [(0.08, 0.47), (1.62, 0.04)],
                    ][band][outer]
                    normal = Vector((0, -1 if front else 1, 0)) + out * slope
                    color = mix(RUBBER, WORN, fade * 0.73 + p.z * 0.44)
                normals.append(tuple(TURN @ normal.normalized()))
                loop[tint] = (*color, 1)
    # Tapered transverse cuts lie just proud of the flat tread bars.
    body_count = len(bm.verts)
    for j, end in enumerate(rings[3]):
        across = rings[4][j].co - end.co
        along = end.co - rings[3][j - 1].co
        normal = along.cross(across).normalized()
        root = end.co - along * 0.72 + normal * 0.0008
        f = bm.faces.new([bm.verts.new(p) for p in
                          (root, root + along * 0.105, root + along * 0.44 + across)])
        _kit.paint(bm, RUBBER, [f])
        normals.extend([tuple(normal)] * 3)
    rubber = part(bm, "Worn tire", _kit.coat(0.16), True)
    rubber.object.data.normals_split_custom_set(normals)
    cuts = len(rubber.object.data.vertices) - body_count
    _kit.set_shade(rubber.object, [1] * body_count + [0.08] * cuts)
    return rubber


def lay(bm, faces):
    # A bright crest and shaded groove across each face. The diagonal
    # advances one ply as it crosses from one section to the next.
    _, tint = _kit.layers(bm)
    for face in faces:
        a, b, c, d = face.verts
        bm.faces.remove(face)
        for verts, colors in [((a, b, c), (HEMP, TWIST, HEMP)),
                              ((c, d, a), (TWIST, HEMP, TWIST))]:
            tri = bm.faces.new(verts)
            for loop, color in zip(tri.loops, colors):
                loop[tint] = (*color, 1)


def wraps(bm, rings):
    # A pair of tight wraps. Split the normal at their meeting line.
    faces = loft(bm, rings, lambda i, j: (0, 0))
    _, tint = _kit.layers(bm)
    for i, f in enumerate(faces):
        band = i // len(rings[0])
        if band == 2:
            f.edges[0].smooth = False
        for k, loop in enumerate(f.loops):
            crest = (band + (k >= 2)) % 2
            fiber = 0.14 + 0.7 * crest + (0.14 if k in (0, 2) else 0)
            loop[tint] = (*mix(TWIST, HEMP, fiber), 1)


def turns(bm):
    # Both turns share their pinched seam. Size the bore across the flats
    # of the heptagon so the cord just clears the bark.
    side = UP.cross(LIMB).normalized()
    down = side.cross(LIMB)
    bore = BORE / (2 * cos(pi / 7))
    rings = []
    for offset, radius in [(-1, bore), (-0.5, bore + CORD), (0, bore + 0.017),
                           (0.5, bore + CORD), (1, bore)]:
        center = FORK + LIMB * (offset * CORD)
        rings.append([center + radius * (down * cos(a) + side * sin(a))
                      for a in (tau * j / 7 for j in range(7))])
    wraps(bm, rings)
    # The rope tucks into the hitches below the downhill turn.
    top = FORK + down * 0.048 - LIMB * 0.014
    lay(bm, tube(bm, [top, UP * 1.453], 0.018, 3, hint=side))
    rings = []
    for i, r in enumerate((0.017, 0.034, 0.027, 0.035, 0.018)):
        rings.append([(r * cos(a), r * sin(a), 1.416 + i * 0.014 + 0.008 * sin(a + i * 0.43))
                      for a in (tau * j / 4 for j in range(4))])
    wraps(bm, rings)
    tail = tube(bm, [Vector((-0.016, -0.008, 1.446)), Vector((-0.041, -0.023, 1.337))],
                ROPE_RADIUS, 3, cap_end=True, hint=Vector((0, 1, 0)))
    lay(bm, tail[:-1])
    _kit.paint(bm, TWIST, tail[-1:])


def build():
    rubber, rope, shadow = (_kit.new_bmesh() for _ in range(3))
    # The eye hugs both cheeks and passes through the top of the hole.
    eye = [(0, 0.66), (-0.11, 0.57), (-0.108, 0.449),
           (0.108, 0.449), (0.11, 0.57), (0, 0.66)]
    lay(rope, tube(rope, [TURN @ Vector((0, y, h)) for y, h in eye],
                   ROPE_RADIUS, 3, hint=TURN @ Vector((1, 0, 0))))
    # Cant the crossed binding above the eye toward the loaded strand.
    rings = []
    for x, h, r in [(-0.004, 0.629, 0.025), (0.004, 0.651, 0.044),
                    (-0.006, 0.673, 0.045), (0, 0.698, 0.016)]:
        rings.append([(x + r * cos(a), r * sin(a), h + 0.012 * cos(a + h * 34))
                      for a in (tau * j / 3 for j in range(3))])
    lay(rope, loft(rope, rings, lambda i, j: (0, 0)))
    standing = [UP * (0.69 + i * 0.146) for i in range(6)]
    lay(rope, tube(rope, standing, ROPE_RADIUS, 3, hint=Vector((0, 1, 0))))
    turns(rope)
    # A ring and a narrow strip cast the shadow.
    inner, outer = [circle(shadow, r, 0, 10) for r in (0.163, 0.30)]
    for i in range(10):
        shadow.faces.new([inner[i - 1], inner[i], outer[i], outer[i - 1]])
    shadow.faces.new([shadow.verts.new((x, 0, h)) for x, h in
                      [(-0.013, 0.54), (0.013, 0.54), (0.013, 1.57), (-0.013, 1.57)]])
    parts = [tire(rubber), part(rope, "Hemp", _kit.coat(0.09), True)]
    return _kit.Model("tire-swing", SIZE, 420, parts, shadow, 0.018, ground=False, cull=False)
