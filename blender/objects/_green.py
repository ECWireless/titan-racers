"""Stone edging, soil and plant forms common to both cottage borders."""

from math import cos, sin, tau
from random import Random

import bmesh
from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import TURN, UP, radial, row_shadow
from ._kit import linear, mix, mul
from ._square import facet

SIZE = (3.5, 0.9, 0.7)
HALF = 1.75
FRONT = Vector((0, -1, 0))
RIGHT = Vector((1, 0, 0))
SOIL = linear("#473427")
LEVEL = 0.089
STEM = linear("#475f36")
LEAF = linear("#415f36")
WHITE = linear("#fff6df")
PINK = linear("#e77498")


def edging(bm, rng):
    # Each length has its own uneven arris. Carry it around the two returns
    # and leave the back open against the privet.
    def course(out, start, end, n, depth):
        along = UP.cross(out)
        cuts = [start] + [start + (end - start) * (i + rng.uniform(-0.24, 0.24)) / n
                          for i in range(1, n)] + [end]
        for left, right in zip(cuts, cuts[1:]):
            color = mul(_kit.CONCRETE_GREY, rng.uniform(0.69, 1.11))
            z = rng.uniform(0.107, 0.133)
            offset = rng.uniform(0.001, 0.012)
            sections = []
            for x, sign in [(left, 1), (right, -1)]:
                h = z + rng.uniform(-0.011, 0.011)
                base = along * (x + sign * 0.002) + out * (depth - offset)
                shoulder = base + along * (sign * rng.uniform(0.004, 0.015))
                sections.append([base, shoulder + UP * (h - rng.uniform(0.009, 0.031)),
                                 shoulder + UP * h - out * rng.uniform(0.013, 0.036),
                                 base - out * 0.087 + UP * (h - 0.006)])
            a, b = sections
            for i, k in enumerate((0.88, 1.05, 1.16)):
                points = [a[i], b[i], b[i + 1], a[i + 1]]
                uv = [(p.dot(along), p.z - p.dot(out)) for p in points]
                face(bm, points, uv, mul(color, k), out + UP)
            if out == FRONT:
                for section, normal, end_x in [(a, -along, left), (b, along, right)]:
                    if abs(end_x) == HALF:
                        points = section + [section[0] - out * 0.087]
                        face(bm, points, [(p.y, p.z) for p in points], color, normal)

    course(FRONT, -HALF, HALF, 15, 0.35)
    for sign in (-1, 1):
        a, b = sorted((-0.252 * sign, 0.35 * sign))
        course(sign * RIGHT, a, b, 3, HALF)


def crown(shadow, x, y, spread, height):
    # One short shadow per clump, leaving gaps between the taller stems.
    row_shadow(shadow, x, y, spread, min(0.7 - 2 * abs(y), spread * 0.8), height)
    return Vector((x, y, LEVEL - 0.002))


def blade(bm, root, out, rise, width, color, shape="pointed"):
    """Fold a blade down its midrib. Broad leaves curl over at the shoulder."""
    side = UP.cross(out).normalized()
    across = (side + UP * (0.41 * sin(17 * out.x + 11 * out.y))) * width
    tip = root + out + UP * rise
    fold = root.lerp(tip, 0.53) + UP * (0.54 * width)
    base = mul(color, 0.48)
    lip = mul(color, 1.14)
    for sign in (-1, 1):
        edge = fold + across * sign + UP * (0.37 * width)
        shade = mul(color, 0.81 if sign < 0 else 1)
        facet(bm, [root, tip, edge], [base, lip, shade], sign < 0)
        if shape != "pointed":
            # A cleft between the outer lobes of a lady's mantle leaf.
            length = 1.08 if shape == "lobed" else 0.88
            corner = root.lerp(tip, length) + across * (0.65 * sign) + UP * (width * 0.36)
            facet(bm, [edge, tip, corner], [shade, lip, color], sign < 0)


def rosette(bm, rng, root, color, count, spread, rise, width, shape="pointed"):
    phase = rng.uniform(0, tau)
    tint = mul(color, rng.uniform(0.85, 1.02))
    for j in range(count):
        age = j / count
        out = radial(phase + j * TURN) * (spread * (1 - 0.55 * age))
        # Shorten blades growing straight into the hedge or over the curb.
        limit = 0.289 if shape == "lobed" else 0.32
        if abs(root.y + out.y) > limit:
            out.y = (limit if out.y > 0 else -limit) - root.y
        h = rise * (0.31 + age * 0.83) * rng.uniform(0.81, 1.16)
        blade(bm, root, out, h, width * rng.uniform(0.77, 1.1),
              mul(tint, rng.uniform(0.79, 1.04)), shape)


def rim(normal, phase, count):
    """Unit vectors in the plane of an open flower."""
    u = UP.cross(normal).normalized()
    v = normal.cross(u)
    return [u * cos(a) + v * sin(a) for a in (phase + tau * i / count for i in range(count))]


def bud(bm, base, tip, radius, color):
    neck = base.lerp(tip, 0.48)
    ring = [neck + d * radius for d in rim((tip - base).normalized(), 0, 3)]
    for j, p in enumerate(ring):
        facet(bm, [base, p, ring[j - 1]], [STEM, color, color])
        facet(bm, [ring[j - 1], p, tip], [color, color, mix(color, WHITE, 0.42)])


def border(name, seed, plant):
    rng = Random(seed)
    rocks, plants, shadow = (_kit.new_bmesh() for _ in range(3))
    edging(rocks, rng)
    board(plants, (-1.719, -0.312, 0), (1.719, 0.349, LEVEL),
          0, SOIL, skip="+y -z")
    plant(plants, rng, shadow)
    bmesh.ops.triangulate(rocks, faces=list(rocks.faces))
    parts = [_kit.Part(_kit.to_object(rocks, "edging", False), _kit.concrete()),
             _kit.Part(_kit.to_object(plants, "herbaceous border", False), _kit.coat(0.08), 0.64)]
    return _kit.Model(name, SIZE, 2000, parts, shadow, 0.005, cull=False)
