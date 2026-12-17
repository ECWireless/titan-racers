"""A three-wire espalier across the path. Riders approach from Blender -Y."""

from math import cos, pi, sin, tau
from random import Random

from mathutils import Vector

from . import _kit
from ._garden import UP, radial, strip
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import loft
from ._square import facet

SIZE = (3.0, 1.8, 0.6)
TIERS = (0.55, 1.0, 1.45)
# West and east spur numbers, from trunk to tip. The last tier carries twins.
CROP = (((4,), (3,)), ((1, 5, 9), (3, 8)), ((2, 5, 9), (1, 4, 7)))
BARK = linear("#998a7e")
GROWTH = linear("#b7d767")
LEAF = linear("#457946")
BACK = linear("#95bb71")
FLUSH = linear("#dc3852")
SKIN = linear("#c3d96b")
CORD = linear("#ded0a4")
WIRE = linear("#63696a")
EAST = Vector((1, 0, 0))


def trunk(wood, shadow):
    # Twist the grain around the graft and back up the leader.
    profile = [(0, 0, 0.087), (0.148, 0.003, 0.069), (0.219, -0.005, 0.084),
               (0.297, -0.007, 0.075), (0.91, 0.009, 0.058), (1.65, -0.006, 0.041)]
    rings = [[UP * h + EAST * x + radial(j * tau / 6 + twist) * r for j in range(6)]
             for (h, x, r), twist in zip(profile, (0.14, 0.3, 0.41, 0.35, 0.09, 0.27))]
    faces = loft(wood, rings, lambda i, j: (profile[i][0], j * 0.071), cap_end=True)
    _, tint = _kit.layers(wood)
    for i, f in enumerate(faces):
        shade = (0.84, 0.69, 1.13, 0.79, 1.11, 0.96)[i % 6]
        for loop in f.loops:
            p = loop.vert.co
            loop[tint] = (*mul(BARK, shade + 0.16 * sin(33 * p.x + 10 * p.z)), 1)
    loft(shadow, [rings[0], rings[-1]], lambda i, j: (0, 0), cap_end=True)


def cordon(wood, sign, height):
    # Start inside even the narrowest part of the leader. The collar flares
    # on the way out, rising into the level run beneath the training wire.
    path = [(0, -0.038, 0.031), (0.064, -0.023, 0.044),
            (0.162, 0.009, 0.029), (1.5, -0.003, 0.014)]
    rings = []
    for x, dz, r in path:
        rings.append([Vector((sign * x, sign * cos(a) * r, height + dz + sin(a) * r))
                      for a in (0, pi / 2, pi, 3 * pi / 2)])
    faces = loft(wood, rings, lambda i, j: (path[i][0], j * 0.05))
    for i, f in enumerate(faces):
        _kit.paint(wood, mul(BARK, (1.13, 1.03, 0.89, 0.8)[i % 4]), [f])


def tier_shadow(shadow, tier, h):
    # Clumps of leaves alternate with narrow gaps along the cordon.
    rings = []
    for i, x in enumerate((-1.5, -1.17, -0.66, -0.18, 0.45, 0.94, 1.5)):
        r = 0.104 if i % 2 else 0.05
        rise = 0.044 if tier == 0 else (0.039 if (tier + i) % 3 else -0.015)
        rings.append([(x, r * cos(a), h + rise + r * sin(a)) for a in (pi / 2, 7 * pi / 6, 11 * pi / 6)])
    loft(shadow, rings, lambda i, j: (0, 0))


def wire(bm, h, tier):
    # The wire runs on the row's center line: the trees stand turned by turns,
    # and a wire set to one side would step where two trees meet.
    strip(bm, [Vector((x, 0, h + z)) for x in (-1.5, 1.5) for z in (0.047, 0.053)],
          [WIRE] * 4)
    for x in (-1.083, -0.332 if tier == 1 else 0.38, 1.18):
        for side in (-1, 1):
            bottom = Vector((x, side * (0.036 - abs(x) * 0.014), h - 0.023))
            top = Vector((x + side * 0.019, 0, h + 0.055))
            w = EAST * 0.008
            facet(bm, [bottom - w, bottom + w, top], [CORD] * 3, side > 0)


def apple(fruit, twigs, node, side, dx, rng):
    # Hang clear of the arm. Twins splay apart from one spur.
    r = rng.uniform(0.033, 0.037)
    center = node + Vector((dx, side * 0.027, -0.052))
    dimple = center + UP * (0.57 * r)
    strip(twigs, [dimple - EAST * 0.004, dimple + EAST * 0.004, node], [BARK, BARK, LEAF])
    phase = rng.uniform(-0.32, 0.32)
    directions = [radial(phase + j * tau / 6) for j in range(6)]
    profile = [(-0.78, 0.55), (0.09, 1), (0.79, 0.73)]
    rings = [[fruit.verts.new(center + (UP * z + d * width) * r) for d in directions]
             for z, width in profile]
    fruit.faces.new(list(reversed(rings[0])))
    eye = fruit.verts.new(dimple)
    _, tint = _kit.layers(fruit)
    for j in range(6):
        k = (j + 1) % 6
        for a, b in zip(rings, rings[1:]):
            fruit.faces.new([a[j], a[k], b[k], b[j]])
        fruit.faces.new([rings[-1][j], rings[-1][k], eye])
    # The south cheek is red. Green shows at the foot and on the shady side.
    for row, green in zip(rings, (0.065, 0, 0.035)):
        for v, d in zip(row, directions):
            color = mix(FLUSH, SKIN, min(1, green + max(0, d.y - d.x * 0.63) ** 2))
            for loop in v.link_loops:
                loop[tint] = (*color, 1)
    for loop in eye.link_loops:
        loop[tint] = (*mul(FLUSH, 0.54), 1)


def leaf(bm, node, angle, side, green, folded, rng):
    # Roll each blade about its midrib. Alternate which face of the row
    # the blades present to, including pale backs turned toward the kart.
    axis = Vector((cos(angle), side * rng.uniform(0.1, 0.49), sin(angle))).normalized()
    edge = Vector((-sin(angle), 0, cos(angle)))
    normal = edge.cross(axis) * side
    edge = (edge + normal * rng.uniform(-0.55, 0.55)).normalized()
    length = 0.1 - 0.032 * rng.random() ** 4
    tip = node + axis * length
    wing = edge * (length * rng.uniform(0.33, 0.4))
    color = mix(green, BACK, 0.31) if normal.z < 0 else green
    fresh = mix(color, GROWTH, 0.46)
    if folded:
        shoulder = node + axis * (0.44 * length) - normal * 0.011
        for s in (-1, 1):
            facet(bm, [node, tip, shoulder + wing * s],
                  [mul(color, 0.78), fresh, mul(color, 0.8 + s * 0.17)], side * s > 0)
    else:
        facet(bm, [node - wing, tip, node + wing],
              [mul(color, 0.59), fresh, color], side > 0)


def rosette(leaves, node, tilt, rng, paired=True):
    # A fan on either side of the spur, with folds on the approach side first.
    low = node.z < 0.8
    for side in (-1, 1):
        fold = rng.randrange(3) if paired or side < 0 else -1
        for k in range(3):
            angle = tilt + (k - 1) * (1.36 if low else 1.81) + rng.uniform(-0.32, 0.32)
            green = mix(LEAF, GROWTH, rng.uniform(0, 0.42))
            leaf(leaves, node, angle, side, green, k == fold, rng)


def shoot(twigs, leaves, base, sign, rng):
    top = base + Vector((sign * 0.066, 0.01, 0.258))
    strip(twigs, [base - EAST * 0.011, base + EAST * 0.011, top], [BARK, BARK, GROWTH])
    for k in range(6):
        node = base.lerp(top, 0.4 + 0.12 * k)
        angle = 0.74 if k % 2 else 2.48
        leaf(leaves, node, angle, 1 if k in (0, 3, 4) else -1, GROWTH, k >= 4, rng)


def spurs(twigs, leaves, fruit, tier, sign, rng):
    # Eleven short spurs per arm, pitched alternately out of the training
    # plane. Leave the underside of the first arm clear for passing karts.
    for i in range(11):
        x = sign * (0.134 + i * 0.125 + rng.uniform(-0.009, 0.009))
        base = Vector((x, 0, TIERS[tier] + 0.01 - 0.009 * abs(x)))
        side = sign if (i + tier) % 2 == 0 else -sign
        bearing = i in CROP[tier][0 if sign < 0 else 1]
        hang = tier and not bearing and rng.random() < 0.24
        pitch = 0.59 if bearing else rng.uniform(0.53 if tier == 0 else 0.16, 1.03)
        radius = 0.04 if i == 0 else 0.029 - (abs(x) - 0.162) * 0.011
        out = Vector((0, side * cos(pitch), sin(pitch) * (-1 if hang else 1)))
        node = base + out * (radius * 0.76 + rng.uniform(0.038, 0.049))
        node.x += rng.uniform(-0.016, 0.016)

        strip(twigs, [base, node - EAST * 0.011, node + EAST * 0.011],
              [mul(BARK, 0.67), BARK, mul(BARK, 1.24)])
        if bearing:
            for dx in ((-0.035, 0.035) if tier == 2 and i == 7 else (0,)):
                apple(fruit, twigs, node, side, dx, rng)
        spread = 0.22 if tier == 0 else 0.64
        tilt = pi / 2 + rng.uniform(-spread, spread)
        rosette(leaves, node, -tilt if hang else tilt, rng, paired=i % 2 == 0)
        if tier == 2 and i == (1 if sign > 0 else 6):
            shoot(twigs, leaves, base, sign, rng)


def build():
    wood, twigs, leaves, fruit, ties, shadow = (_kit.new_bmesh() for _ in range(6))
    rng = Random(3167)
    trunk(wood, shadow)
    for tier, height in enumerate(TIERS):
        wire(ties, height, tier)
        tier_shadow(shadow, tier, height)
        for sign in (-1, 1):
            cordon(wood, sign, height)
            spurs(twigs, leaves, fruit, tier, sign, rng)
    rosette(leaves, Vector((-0.006, 0, 1.644)), pi / 2, rng)
    parts = [part(wood, "Graft and arms", _kit.timber(), True),
             part(twigs, "Spurs", _kit.coat(0.09)), part(leaves, "Leaf folds", _kit.coat(0.21)),
             part(fruit, "Dessert apples", _kit.coat(0.43), True),
             part(ties, "Wires and twine", _kit.coat(0.2))]
    # The buried ends of the arms would darken the exposed elbows.
    parts[0].object.visible_shadow = False
    return _kit.Model("espalier-apple", SIZE, 1400, parts, shadow, 0.023, cull=False)
