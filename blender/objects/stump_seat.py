"""A checked round of ash, cut just above two root shoulders."""

from math import radians

from mathutils import Vector

from . import _kit
from ._crates import face
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mul
from ._square import turned

SIZE = (.44, .37, .44)
HEIGHT = .35
BARK = linear("#94887c")
SAP = linear("#e0cdb1")
HEART = linear("#bfa692")


def build():
    wood, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    _, tint = _kit.layers(wood)
    # Each uneven flat ends at a twisting cleft. The narrow return
    # catches light along one edge of the next scale of bark.
    angles = (1, 33, 77, 114, 143, 186, 220, 248, 286, 327)
    rim, foot = [], []
    for i, angle in enumerate(angles):
        flare = i in (2, 7)
        r = (.205, .207, .202, .206, .202)[i % 5]
        for offset, depth in ((0, .016), (4, 0)):
            rim.append(radial(radians(angle + offset)) * (r - depth) + UP * HEIGHT)
            foot.append(radial(radians(angle + offset + (1 if i % 3 else -2))) *
                        ((.2198 if flare else r + .003) - depth))
    for i in range(len(rim)):
        j = (i + 1) % len(rim)
        points = [foot[i], foot[j], rim[j], rim[i]]
        f = face(wood, points, [(p.z, p.x + p.y) for p in points], BARK, rim[i] - UP * HEIGHT)
        for loop in f.loops:
            k = (1.16 if points.index(loop.vert.co) in (0, 3) else .49) if i % 2 else .24
            loop[tint] = (*mul(BARK, k * (.75 + .12 * (i % 5))), 1)

    # Off-center heart. Fade the darker latewood into the next year's
    # pale band, leaving a sharp edge on the inside of each ring.
    center = Vector((.024, -.018, HEIGHT))
    outer = rim
    for band, scale in enumerate((.85, .58, .31)):
        inner = [center.lerp(p, scale) for p in rim[1::2]]
        for i in range(10):
            j = (i + 1) % 10
            arc = [outer[i], outer[j]] if band else [rim[2*i+1], rim[2*j], rim[2*j+1]]
            pts = [inner[i], *arc, inner[j]]
            f = face(wood, pts, [(p.x, p.y) for p in pts], SAP, UP)
            for loop in f.loops:
                color = HEART if loop.vert.co in (inner[i], inner[j]) else SAP
                loop[tint] = (*mul(color, 1.05 - .05 * band), 1)
        outer = inner
    face(wood, outer, [(p.x, p.y) for p in outer], SAP, UP)
    split = [rim[14], center.lerp(rim[14], .53) + Vector((.009, 0, 0)),
             center.lerp(rim[14], .15),
             rim[14].lerp(rim[13], .19)]
    face(wood, [p + UP * .0007 for p in split], [(p.x, p.y) for p in split],
         mul(BARK, .36), UP)
    turned(shadow, [(.204, 0), (.196, HEIGHT)], 10, [], closed=True)
    return _kit.Model("stump-seat", SIZE, 120, [part(wood, "Sawn ash")], shadow, .015, cull=False)
