"""Sweet peas trained up five hazel sticks tied together with garden twine."""

from math import sin, tau
from random import Random

from . import _kit
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._paved_yard import STEM, planter
from ._shapes import tube
from ._square import facet, turned

SIZE = (0.62, 1.45, 0.62)
HAZEL = linear("#b49684")
TWINE = linear("#e0ceb1")
LEAF = linear("#99bd97")
FLOWERS = ("#efaecb", "#fffaf1", "#be9add", "#e89aba", "#f7edfa")


def floret(bm, stalk, angle, rise, color, scale):
    """A fan-shaped standard, with the paler keel projecting from its fold."""
    out = radial(angle)
    side = UP.cross(out)
    throat = stalk + out * 0.034 + UP * rise
    facet(bm, [stalk - side * 0.003, stalk + side * 0.003, throat], [STEM] * 3)
    w = side * (0.036 * scale)
    tip = throat + UP * (0.039 * scale) - out * 0.009
    pale = mix(color, linear("#fff9fb"), 0.61)
    facet(bm, [throat, tip - w, tip + UP * 0.02 + out * 0.011, tip + w],
          [mul(color, 0.49), color, pale, color], True)
    facet(bm, [throat - w * 0.73, throat + w * 0.73, throat + out * 0.039 + UP * 0.019],
          [color, mul(color, 0.71), pale])


def climber(bm, shadow, rng, index, angle, base, top):
    out = radial(angle)
    side = UP.cross(out)
    # A stem passing alternately in front of and behind its support.
    nodes = []
    for j in range(7):
        p = base.lerp(top, 0.003 + j * 0.146)
        p += radial(angle + j * 2.14) * (0.018 + 0.006 * sin(index + j))
        nodes.append(p)
        if j:
            w = side * 0.004
            q = nodes[j - 1]
            facet(bm, [q - w, q + w, p + w, p - w], [STEM, LEAF, LEAF, STEM])
        if j in (1, 2, 4, 5) and (j != 2 or index != 0):
            for sign in (-1, 1):
                aim = radial(angle + sign * rng.uniform(0.62, 1.45))
                end = p + aim * rng.uniform(0.073, 0.114) + UP * rng.uniform(-0.039, 0.06)
                w = (UP.cross(aim) + UP * rng.uniform(-0.8, 0.8)) * 0.032
                mid = p.lerp(end, 0.57) + UP * 0.017
                green = mul(LEAF, rng.uniform(0.62, 1.09))
                facet(bm, [p, mid - w, end, mid + w], [mul(green, k) for k in (0.51, 1, 1.32, 0.8)])
                facet(shadow, [p, end - w, end + w], [LEAF] * 3)

    grip = base.lerp(top, 0.47)
    curl = [nodes[3], grip + side * 0.023, grip + out * 0.016 + UP * 0.018,
            grip - side * 0.012 + UP * 0.019]
    for a, b in zip(curl, curl[1:]):
        facet(bm, [a - UP * 0.003, a + UP * 0.003, b], [LEAF] * 3)

    # Opposing sprays leave a window through the center of the wigwam.
    groups = ((1, 2), (3, 2), (5, 2)) if index % 2 else ((2, 3), (4, 3))
    for k, (j, count) in enumerate(groups):
        a = angle + (-1) ** (k + index) * rng.uniform(0.4, 1.02)
        axis = radial(a)
        w = UP.cross(axis)
        start = nodes[j]
        end = start + axis * (0.092 + 0.012 * j) + UP * rng.uniform(0.098, 0.149)
        facet(bm, [start - w * 0.006, start + w * 0.006, end], [STEM, LEAF, LEAF])
        color = linear(FLOWERS[(index + k * 2) % len(FLOWERS)])
        for m in range(count):
            stalk = end - (end - start) * (0.24 * m)
            floret(bm, stalk, a + (-1) ** m * (0.44 + 0.33 * m),
                   rng.uniform(-0.011, 0.013), color, rng.uniform(0.84, 1.12))
        facet(shadow, [start, end - w * 0.064, end + w * 0.064 + UP * 0.05], [LEAF] * 3)


def build():
    parts = planter([(0.159, 0), (0.152, 0.029), (0.215, 0.422),
                     (0.24, 0.432), (0.24, 0.523), (0.207, 0.499)],
                    [0, 0.07, 0.12, 0.05, 0.51, 0.14], sharp=(1, 2, 3, 4), sides=8)
    poles, vines, shadow = (_kit.new_bmesh() for _ in range(3))
    rng = Random(621)
    turned(shadow, [(0.157, 0), (0.238, 0.518)], 8, [], closed=True)
    for i in range(5):
        angle = i * tau / 5 + 0.41
        base = radial(angle) * 0.166 + UP * 0.491
        top = radial(angle + 1.87) * 0.022 + UP * rng.uniform(1.398, 1.447)
        faces = tube(poles, [base, top], [0.014, 0.009], 3, cap_end=True)
        _kit.paint(poles, mul(HAZEL, rng.uniform(0.69, 1.17)), faces)
        _kit.paint(poles, TWINE, faces[-1:])
        tube(shadow, [base, top], 0.012, 3)
        climber(vines, shadow, rng, i, angle, base, top)
    turned(poles, [(0.035, 1.331), (0.033, 1.36)], 6, [TWINE])
    knot = radial(-1.16) * 0.034 + UP * 1.344
    for sign in (-1, 1):
        end = knot + radial(-1.16 + sign) * 0.048 - UP * (0.051 + sign * 0.017)
        facet(poles, [knot - UP * 0.006, knot + UP * 0.006, end], [TWINE] * 3, sign > 0)
    parts += [part(poles, "Hazel and twine", _kit.coat(0.11), 64),
              part(vines, "Sweet peas", _kit.coat(0.14), True)]
    return _kit.Model("pot-sweet-peas", SIZE, 420, parts, shadow, 0.019, cull=False)
