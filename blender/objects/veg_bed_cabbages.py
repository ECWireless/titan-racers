"""Drumheads, red cabbage and a last stand of tall kale."""

from math import tau
from random import Random

from mathutils import Vector

from . import _kit
from ._garden import TURN, UP, radial, row_shadow, stem
from ._kit import linear, mix, mul
from ._square import facet
from ._veg import SOIL, bed, blade

HEIGHT = .75
SAVOY, HEART = linear("#78a38b"), linear("#c9dfaa")
RED, CORE = linear("#9a7fa6"), linear("#ad8db3")
PITH = linear("#e2e6c9")


def head(bm, root, scale, phase, leaf, heart, close, rng):
    # The bottom ring sits down inside the outer leaves.
    n = 8 if close else 4
    profile = [(.089, .055), (.142, .16), (.092, .261)] if close else [(.142, .125), (.08, .247)]
    rings = []
    _, tint = _kit.layers(bm)
    for j, (r, h) in enumerate(profile):
        ring = [bm.verts.new(root + (radial(phase + tau * (i + .19 * j) / n) * r +
                                     UP * (h + rng.uniform(-.012, .012))) * scale)
                for i in range(n)]
        if rings:
            for i, v in enumerate(ring):
                f = bm.faces.new([rings[-1][i - 1], rings[-1][i], v, ring[i - 1]])
                for loop, t in zip(f.loops, (.06, .06, .92, .92)):
                    loop[tint] = (*mix(leaf, heart, (j - 1 + t) / (len(profile) - 1)), 1)
        rings.append(ring)
    crown = bm.verts.new(root + UP * (.292 * scale))
    for i, v in enumerate(ring):
        f = bm.faces.new([ring[i - 1], v, crown])
        for loop, k in zip(f.loops, (.94, .94, 1.22)):
            loop[tint] = (*mul(heart, k), 1)


def brassica(bm, root, red, cut, rng):
    leaf, heart = (RED, CORE) if red else (SAVOY, HEART)
    scale = rng.uniform(.9, 1.035)
    start = rng.random() * tau
    close = root.x > .15
    if cut:
        stem(bm, [root, root + UP * .106], [.033, .026], PITH, 4, True)
    else:
        head(bm, root, scale, start, leaf, heart, close, rng)
    count = 2 if cut else 7 if close else 4
    for i in range(count):
        out = radial(start + i * TURN)
        side = UP.cross(out) * (.121 * scale)
        side.z = rng.uniform(-.024, .024)
        low = cut or i < count // 2
        color = mul(leaf, rng.uniform(.84, 1.16))
        if low and i == 0 and rng.random() < .37:
            color = mix(color, linear("#c6c59c"), .52)
        bloom = mix(color, PITH, .27 if red else .38)
        rib = mix(PITH, color, .26)
        # A hollow along the lower wrappers, a bow around the heart
        # on the inner ones. Both turn back at the very edge.
        def point(r, h):
            return root + (out * r + UP * h * (.64 if cut else 1)) * scale

        crease = point(.169, .118) if low else point(.174, .145 if close else .176)
        tip = point(.235, .113) if low else point(.15, .234)
        wings = []
        for k in ((-1, 1) if low else (1, -1)):
            shoulder = point(.109, .104) if low else point(.125, .119)
            lip = point(.193, .149) if low else point(.121, .181)
            curl = point(.22, .14) if low else point(.158, .218)
            wave = UP * rng.uniform(-.019, .021) + out * rng.uniform(-.014, .012)
            wing = [shoulder + side * k, lip + side * (.96 * k) + wave]
            if close:
                wing.append(curl + side * (.61 * k) - wave * .48)
            wings.append(wing)
        if low and out.x > .23:
            wings.reverse()
        shades = [mul(color, .43), mul(color, .73), mix(color, bloom, .22)]
        if close:
            shades.append(mix(color, bloom, .89))
        blade(bm, root, tip, wings, [*shades, bloom], crease=crease, rib=mix(rib, color, .55))
        if close:
            veins(bm, root, crease, tip, wings, rib, bloom)


def veins(bm, base, mid, tip, wings, rib, bloom):
    # Lay the tapered veins on the individual facets of the cup. Each
    # branch sits just proud of the blade and fades out toward its rim.
    for i, wing in enumerate(wings):
        for j, (a, b) in enumerate([(base, wing[0]), (tip, wing[-1])]):
            if i and j and base.x < 1.55:
                continue
            reverse = bool(i) != bool(j)
            normal = (a - mid).cross(b - mid).normalized() * (-1 if reverse else 1)
            p = mid + normal * .0015
            q = p + (a - mid) * ((.63 if not j else .12) + .09 * i)
            end = p + (b - mid) * (.85 if not j else .74)
            facet(bm, [q, q + (a - mid) * .054, end], [rib, rib, bloom], reverse=reverse)
            if i == 0 and (not j or base.x > 1.55):
                start = p + (a - mid) * (.71 if not j else .83)
                wide = (b - mid) * (.084 if not j else .057)
                facet(bm, [p, start, (p if j else start) + wide],
                      [rib, bloom if j else rib, rib], reverse=reverse)


def build():
    plants, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(617)
    for i in range(10):
        x = 2.33 - .55 * min(i, 4) - .464 * max(i - 4, 0)
        row_shadow(shadow, x, 0, .41, 1.04, .56 if i != 9 else .73)
        for j in range(3):
            root = Vector((x - .16 * (j == 1 and i != 9) + rng.uniform(-.016, .016), (j - 1) * .357, SOIL - .015))
            if i != 9:
                brassica(plants, root, j == 1, (i, j) in [(1, 2), (5, 0)], rng)
                continue
            stalk = root + UP * rng.uniform(.242, .284)
            stem(plants, [root, stalk], [.018, .01], HEART)
            for k in range(1, 6):
                out = radial(k * TURN + j)
                base = stalk - UP * (.175 - k * .035)
                mid = base + out * (.145 - k * .014) + UP * .127
                edge = UP.cross(out) * .072
                tip = mid + out * .056 + UP * (.023 * k - .029)
                blade(plants, base, tip, [[mid - edge], [mid + edge]],
                      [HEART, SAVOY, mix(SAVOY, HEART, .43)])
    return bed("cabbages", HEIGHT, (0, 1), plants, shadow, cap=2400)
