"""The cooper's cask cut at its bilge, with runners down the staves."""

from math import tau
from random import Random

from . import _kit
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._paved_yard import STEM, compost, flower
from ._square import facet, turned
from ._veg import blade

SIZE = (1.0, 0.85, 1.0)
STAVES = 16
LEAF = linear("#7ea88a")
FRESH = linear("#b6d29e")
RIPE = linear("#f0534f")
BLUSH = linear("#fa9991")
UNRIPE = linear("#d9e1b6")
RUST = linear("#846966")


def cask(rng):
    wood, iron = _kit.new_bmesh(), _kit.new_bmesh()
    faces = turned(wood, [(0.388, 0), (0.4, 0.6), (0.369, 0.584)], STAVES, [])
    for j, f in enumerate(faces[:STAVES]):
        tone = mul(linear("#b8aa98"), rng.uniform(0.67, 1.06))
        if j == 6:
            tone = linear("#d1bfa0")
        _kit.paint(wood, tone, [f])
        _kit.paint(wood, mul(tone, 1.24), [faces[j + STAVES]])
    for z in (0.069, 0.463):
        r = 0.39 + z * 0.02
        band = turned(iron, [(r, z), (r + 0.001, z + 0.05)], STAVES, [])
        for f in band:
            _kit.paint(iron, mul(RUST, rng.uniform(0.65, 1.14)), [f])
    earth = compost([f.verts[3].co for f in faces[-STAVES:]])
    return [part(wood, "Oak staves", _kit.timber(0.1524)),
            part(iron, "Iron hoops", _kit.coat(0.28), True),
            earth]


def crown(bm, base, a, top, rim, toothed, rng):
    out = radial(a)
    side = UP.cross(out)
    w = side * 0.012
    facet(bm, [base - w, base + w, top], [LEAF, LEAF, FRESH])
    # A folded terminal leaflet flanked by two shorter, spreading ones.
    # Spend the extra edge teeth on the overhanging leaves.
    pitch = rng.uniform(-1.6, -0.42) if rim else rng.uniform(-0.77, 0.64)
    axis = (out + UP * pitch).normalized()
    color = mix(LEAF, FRESH, rng.uniform(0, 0.57))
    scale = rng.uniform(0.053, 0.06)
    edge = [(0.39, 0.52), (0.54, 0.35), (0.83, 0.48)] if toothed else [(0.69, 0.54)]
    wings = []
    for sign in (-1, 1):
        wings.append([top + (axis * x + side * (sign * y) + UP * (y * 0.36)) * scale
                      for x, y in edge])
    if axis.z > -0.19:
        wings.reverse()
    colors = [mul(color, 0.51), color, mul(color, 1.23)]
    if toothed:
        colors[1:1] = [color, mul(color, 0.69)]
    blade(bm, top, top + axis * scale, wings, colors, fold=True)
    for sign in (-1, 1):
        end = top + side * (sign * scale) + UP * rng.uniform(-0.027, 0.032)
        w = (out + UP * rng.uniform(-0.7, 0.7)).normalized() * 0.03
        if toothed:
            mid = top.lerp(end, 0.62) + UP * 0.012
            blade(bm, top, end, [[mid - w * sign], [mid + w * sign]],
                  [mul(color, 0.49), color, mul(color, 1.2)], fold=True)
        else:
            facet(bm, [top, end - w, end + w], [mul(color, 0.49), color, mul(color, 1.2)],
                  sign < 0)


def strawberry(bm, leaves, top, angle, length, skin, tip, rng):
    out = radial(angle)
    side = UP.cross(out)
    neck = out * rng.uniform(0.431, 0.46) + UP * rng.uniform(0.491, 0.587)
    edge = side * 0.003
    facet(leaves, [top, neck - edge, neck + edge], [STEM] * 3)

    # Tip the calyx outward so it shows above the cheeks from below.
    down = (-UP - out * 0.32 + side * rng.uniform(-0.34, 0.34)).normalized()
    across = out.cross(down).normalized()
    front = down.cross(across)
    width = length * rng.uniform(0.41, 0.47)
    profile = [(-0.69, 0, 0), (0.69, 0, 0),
               (-1, 0, 0.36), (0, 0.95, 0.33), (1, 0, 0.36), (0, -0.95, 0.33),
               (-0.19, 0, 0.97), (0.19, 0, 1)]
    verts = [bm.verts.new(neck + (across * x + front * y) * width + down * (z * length))
             for x, y, z in profile]
    _, tint = _kit.layers(bm)
    calyx = [(0, 3, 1), (1, 5, 0)]
    flesh = [(0, 2, 3), (1, 3, 4), (1, 4, 5), (0, 5, 2),
             (3, 2, 6), (3, 6, 7), (3, 7, 4), (5, 4, 7), (5, 7, 6), (5, 6, 2)]
    colors = [mul(skin, 0.68)] * 2 + [skin] * 4 + [tip] * 2
    for tri in calyx + flesh:
        face = bm.faces.new([verts[i] for i in tri])
        paint = [FRESH, LEAF, FRESH] if tri in calyx else [colors[i] for i in tri]
        for loop, color in zip(face.loops, paint):
            loop[tint] = (*color, 1)


def trail(bm, base, rim, tip, out):
    side = UP.cross(out) * 0.0065
    facet(bm, [base - side, base + side, rim + side, rim - side], [LEAF, LEAF, STEM, STEM])
    facet(bm, [rim + side, rim - side, tip], [STEM, STEM, LEAF])


def build():
    rng = Random(416)
    parts = cask(rng)
    leaves, fruit, shadow = (_kit.new_bmesh() for _ in range(3))
    for count, radius, height in [(3, 0.098, 0.723), (6, 0.239, 0.689),
                                  (10, 0.394, 0.638)]:
        rim = radius > 0.35
        for i in range(count):
            a = tau * (i + rng.uniform(-0.16, 0.16)) / count + radius * 5
            out = radial(a)
            base = out * (radius * 0.71) + UP * 0.584
            top = out * radius + UP * (height + rng.uniform(-0.012, 0.017))
            crown(leaves, base, a, top, rim, rim and i % 3 == 0, rng)
            if count == 6 and i in (1, 4):
                head = top + UP * (0.79 - top.z) + out * 0.036
                edge = UP.cross(out) * 0.005
                facet(leaves, [top - edge, top + edge, head], [STEM] * 3)
                flower(leaves, head, (UP * 0.66 + out).normalized(), 0.031, 5, a)
            if rim:
                skin = mul(RIPE, rng.uniform(0.88, 1.11))
                tip = BLUSH if i in (0, 4, 7) else RIPE
                strawberry(fruit, leaves, top, a + rng.uniform(-0.11, 0.11),
                           rng.uniform(0.034, 0.039), skin, tip, rng)
                if i in (2, 7):
                    strawberry(fruit, leaves, top, a + 0.23, 0.032, UNRIPE, FRESH, rng)

    for a in (0.71, 3.81):
        out = radial(a)
        tip = out * 0.414 + UP * 0.294
        trail(leaves, out * 0.32 + UP * 0.581, out * 0.416 + UP * 0.626, tip, out)
        for j in (-1, 0, 1):
            edge = (UP + UP.cross(out) * (0.36 - j)) * 0.02
            end = tip + UP.cross(out) * (0.063 * j) - UP * (0.073 if not j else 0.024)
            facet(leaves, [tip - edge, tip + edge, end], [LEAF, LEAF, FRESH], j < 0)

    turned(shadow, [(0.387, 0), (0.4, 0.606), (0.357, 0.711), (0.141, 0.772)],
           12, [], closed=True)
    parts += [part(leaves, "Crowns and runners", _kit.coat(0.17), True),
              part(fruit, "Strawberries", _kit.coat(0.28), True)]
    return _kit.Model("half-barrel-strawberries", SIZE, 450, parts, shadow, 0.018, cull=False)
