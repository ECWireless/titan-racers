"""Butterhead, oakleaf and Swiss chard. Bell jars protect the last sowing."""

from random import Random

from mathutils import Vector

from . import _kit
from ._garden import TURN, UP, radial, row_shadow, strip
from ._hall import part
from ._kit import linear, mix, mul
from ._square import facet, turned
from ._veg import SOIL, bed, blade

HEIGHT = .7
LIME, BRONZE = linear("#b4d3a4"), linear("#a8708c")
CHARD = linear("#7fa58d")
IVORY, RUBY = linear("#f3e8c2"), linear("#c84961")
GLASS = linear("#91b4b7")


def lettuce(bm, root, bronze, rng):
    phase = rng.random() * 6
    close = root.x > .15
    scale = rng.uniform(.91, 1.083)
    count = 9 if close else 5
    for j in range(count):
        out = radial(phase + j * TURN)
        side = UP.cross(out) * (.106 * scale)
        side.z = rng.uniform(-.031, .031)
        age = j / count
        height = (.105 + age * .132 + rng.uniform(-.02, .025)) * scale
        reach = (.225 - age * .154) * scale
        tip = root + UP * height + out * reach
        base = root + UP * .014
        mid = root + out * (reach * .68 + .019) + UP * (.58 * height)
        leaf = mix(BRONZE, CHARD, age * .29) if bronze else mix(LIME, IVORY, age ** 3 * .77)
        leaf = mul(leaf, rng.uniform(.75, 1.21))
        rib = mix(LIME, IVORY, age * .68)
        rim = mul(leaf, 1.28)
        if not close:
            blade(bm, base, tip, [[mid - side], [mid + side]], [rib, leaf, rim])
        else:
            # The low leaves turn up to the sun. The ones inside curl over
            # one another, with the pale crease tucked under a frilled rim.
            tip -= out * (.041 * age ** 2)
            wings = []
            for k in ((-1, 1) if j < 3 else (1, -1)):
                flare = rng.uniform(.55, .79)
                lip = mid.lerp(tip, .84) + side * (flare * k)
                lip += UP * rng.uniform(-.014, .021) + out * .021
                waist = mid.lerp(tip, .39) + side * ((.59 if bronze else .98) * k)
                waist += out * (-.009 if bronze else .015)
                wings.append([mid + side * k, waist, lip])
            crease = mid + out * .016 - UP * .017
            base_color = mix(CHARD, rib, .19) if bronze or j < 2 else rib
            blade(bm, base, tip, wings, [base_color, mul(leaf, .68), leaf, rim,
                  mix(rim, IVORY, .12)], crease=crease, rib=mix(rib, leaf, .54 if bronze else .28),
                  back=(j < 3 and root.x > 1.35) or (bronze and root.x > 2 and j < 6))


def chard(bm, root, rib, rng):
    phase = rng.random() * 6
    close = root.x > .15
    for j in range(6 if close else 3):
        out = radial(phase + j * TURN)
        side = UP.cross(out)
        rise = rng.uniform(.261, .292) + .029 * j
        tip = root + UP * rise + out * (.231 - .032 * j)
        knee = root.lerp(tip, .33)
        mid = knee.lerp(tip, .5) + out * .029
        edge = side * rng.uniform(.084, .107)
        edge.z = rng.uniform(-.023, .023)
        strip(bm, [root - side * .018, root + side * .018, knee.lerp(tip, .26)], [rib] * 3)
        leaf = mul(CHARD, rng.uniform(.82, 1.48))
        if close:
            # Set each half of the blade around a high blister, with the
            # outside edge rolling away and the colored midrib recessed.
            crease = mid - out * .01
            reverse = out.x < -.12
            direction = -out if reverse else out
            facet(bm, [knee - side * .009, knee + side * .009, crease + direction * .003],
                  [rib, rib, mix(rib, leaf, .28)], reverse=reverse)
            _, tint = _kit.layers(bm)
            for k in (1, -1):
                lower = mid + edge * k - UP * .051
                fold = mid.lerp(tip, .22) + edge * (.91 * k) - out * .009
                curl = mid.lerp(tip, .79) + edge * (.59 * k) + out * (.014 * k)
                blister = mid.lerp(tip, .19 + .12 * k) + edge * (.51 * k) + out * .023
                points = [knee, lower, fold, curl, tip, crease]
                colors = [rib, mul(leaf, .78), leaf, mix(leaf, LIME, .31),
                          mix(leaf, LIME, .56), mix(rib, leaf, .34)]
                if root.x > 1.6:
                    p = crease + direction * .002
                    q = p.lerp(blister + direction * .002, .93)
                    facet(bm, [p, p.lerp(knee + direction * .002, .08), q],
                          [rib, rib, leaf], reverse=(k < 0) != reverse)
                ring = [bm.verts.new(p) for p in points]
                peak = bm.verts.new(blister)
                for i, v in enumerate(ring):
                    f = bm.faces.new([peak, ring[i - 1], v])
                    for loop, color in zip(f.loops, (mul(leaf, 1.32), colors[i - 1], colors[i])):
                        loop[tint] = (*color, 1)
                    if (k < 0) != reverse:
                        f.normal_flip()
        else:
            blade(bm, knee, tip, [[mid + edge], [mid - edge]], [rib, leaf, mul(leaf, 1.32)], back=True)


def build():
    plants, jars, shadow = (_kit.new_bmesh() for _ in range(3))
    rng = Random(730)
    for i in range(11):
        x = 2.36 - i * .47
        row_shadow(shadow, x, 0, .39, 1.05, .603)
        for j in range(2):
            lettuce(plants, Vector((x - .117 * j, -.354 + .35 * j, SOIL - .017)), j, rng)
        if i < 9:
            chard(plants, Vector((x, .36, SOIL - .015)), IVORY if i % 2 else RUBY, rng)
        else:
            # Opaque in the kit. Tint the lower glass with the crop inside.
            turned(jars, [(.194, .25), (.157, .477), (.084, .544), (.023, .552)],
                   6, [linear("#638e84"), GLASS, mul(GLASS, 1.24)], Vector((x, .35, 0)))
            turned(jars, [(.023, .549), (.034, .594)], 3, [GLASS, mul(GLASS, 1.42)],
                   Vector((x, .35, 0)), True)
    return bed("leaves", HEIGHT, (1, 0), plants, shadow,
               [part(jars, "Bell cloches", _kit.coat(.83), True)])
