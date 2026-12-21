"""The orchard's walking-speed electric flatbed, loading from the open rear."""

import math
import random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._shapes import tube

NAME = "fruit-carrier"
SIZE = (1.90, 1.25, 2.40)
CAP = 1700

SAGE = _kit.linear("#82998a")
STEEL = _kit.linear("#a8b1ac")
PRIMER = _kit.linear("#a17e74")
DARK = _kit.linear("#445457")
RUBBER = _kit.linear("#303439")
PINE = _kit.linear("#b69e83")
PALE = _kit.linear("#dfc9a5")


def pipe(bm, color, path, radius, sides=6, start=False, end=False):
    faces = tube(bm, list(map(Vector, path)), radius, sides, start, end)
    _kit.paint(bm, color, faces)


def wheels(running, shadow):
    for s in (-1, 1):
        for y in (-0.8, 0.8):
            def axle(a, b, radius, color, sides, start=False):
                pipe(running, color, [(s*a, y, .18), (s*b, y, .18)],
                     radius, sides, start, True)

            axle(.736, .864, .18, RUBBER, 12, True)
            axle(.864, .882, [.12, .109], STEEL, 10)
            axle(.882, .892, [.071, .065], DARK, 8)
            board(running, (s*.728-.008, y-.046, .18), (s*.728+.008, y+.046, .38),
                  2, DARK, skip="+z-z" + ("+x" if s > 0 else "-x"))
            pipe(shadow, DARK, [(s*.72, y, .18), (s*.88, y, .18)], .18, 8, True, True)

    # Set both vertices of each tread's contact patch on the concrete.
    for v in running.verts:
        if v.co.z < .01:
            v.co.z = 0


def fastener(bm, side, depth, y, z, r, color):
    pts = [(side*depth, y+r*math.cos(i*math.pi/2), z+r*math.sin(i*math.pi/2))
           for i in range(4)]
    face(bm, pts, [(0, 0)]*6, color, Vector((side, 0, 0)))


def chassis(metal, wood, rail):
    # The two long channels straddle the battery. Keep their flanges and
    # the low end sills flush with the roof of the drive-through.
    for s in (-1, 1):
        x = s*.672
        board(metal, (x-.048, -1.12, .30), (x+.048, 1.12, .44), 1, DARK, skip="+z-y+y")
        x = s*.919
        board(wood if s < 0 else metal, (x-.01, -1.12, .315), (x+.01, 1.12, .44), 1,
              PALE if s < 0 else SAGE, skip="-y+y+z")
        for y in (-1.09, 1.09):
            pipe(rail, SAGE, [(s*.903, y, .48), (s*.903, y, .726)], .029, 4)
            # A shoe around the upright, with two bolt heads.
            a, b = sorted((s*.886, s*.945))
            board(metal, (a, y-.043, .327), (b, y+.043, .535), 2, DARK)
            for h in (.355, .467):
                fastener(metal, s, .947, y, h, .016, STEEL)
        for y in (-.59, .59):
            # The free end turns up, leaving a slot for the strap.
            profile = [(.928, .37), (.95, .37), (.95, .419),
                       (.943, .419), (.943, .38), (.928, .38)]
            for i in range(5):
                a, b = profile[i:i+2]
                pts = [(s*u, y+d, h) for (u, h), d in
                       [(a, -.016), (a, .016), (b, .016), (b, -.016)]]
                out = Vector((s*(b[1]-a[1]), 0, a[0]-b[0]))
                face(metal, pts, [(0, 0)]*4, STEEL, out)
            for d in (-.016, .016):
                pts = [(s*u, y+d, h) for u, h in profile]
                face(metal, pts, [(0, 0)]*6, DARK, Vector((0, d, 0)))
        a, b = sorted((s*.929, s*.94))
        board(metal, (a, -.068, .332), (b, .068, .429), 1, DARK,
              skip="-x" if s > 0 else "+x")
        a, b = sorted((s*.94, s*.95))
        board(metal, (a, -.026, .355), (b, .026, .473), 2, STEEL,
              skip="-x" if s > 0 else "+x")
    for y in (-.935, .935):
        for h in (.346, .41):
            fastener(metal, -1, .93, y, h, .012, DARK)
    # The original side panel has lost paint at the loading edge.
    for y, length, color in [(-1.1, .24, PRIMER), (-.31, .46, STEEL),
                             (.54, .53, PRIMER), (.68, .32, STEEL)]:
        x = .930 if color == STEEL else .9295
        f = metal.faces.new([metal.verts.new((x, v, h)) for v, h in
                             [(y, .44), (y+.07, .408), (y+length, .44)]])
        _kit.paint(metal, color, [f])
    for y in (-.68, .68):
        board(metal, (-.624, y-.048, .32), (.624, y+.048, .44), 0, SAGE, skip="-x+x+z")
    board(metal, (-.47, -.61, .314), (.32, .61, .44), 1, DARK, skip="+z")
    board(metal, (-.487, -.624, .306), (.337, .624, .324), 1, STEEL, skip="+z")
    for y in (-.39, .39):
        board(metal, (-.49, y-.03, .30), (.34, y+.03, .306), 0, DARK, skip="+z")
    pipe(rail, PRIMER, [(.31, .36, .36), (.44, .36, .36), (.51, .29, .36),
                        (.51, -.47, .36), (.63, -.56, .36)], .022, 4)
    board(wood, (-.93, -1.12, .44), (.93, 1.12, .5), 0, PINE, skip="-x+x-y+y")
    for i in range(12):
        y = -1.12 + i*2.24/12
        for s in (-1, 1):
            a, b = sorted((s*.93, s*.932))
            board(wood, (a, y+.002, .44), (b, y+.184, .5), 0,
                  _kit.mul(PINE, (.84, 1.08, .94, 1.19, 1)[i%5]), top=PALE,
                  skip="+z-z-y+y" + ("-x" if s > 0 else "+x"))
    board(wood, (-.95, -1.177, .30), (.95, -1.12, .5), 0, PALE)
    board(metal, (-.93, -1.198, .317), (.93, -1.177, .461), 0, RUBBER, skip="+y")
    for x in (-.672, .672):
        board(metal, (x-.055, -1.19, .301), (x+.055, -1.124, .505), 2, DARK, skip="+y")
        wear = _kit.linear("#838784")
        face(metal, [(x-.15, -1.20, .46), (x+.11, -1.20, .445),
                     (x+.22, -1.20, .46)], [(0, 0)]*3, wear, Vector((0, -1, 0)))
    board(metal, (-.95, 1.12, .30), (.95, 1.18, .5), 0, SAGE, top=STEEL)
    board(metal, (-.19, 1.18, .323), (.19, 1.193, .477), 0, DARK, skip="-y")
    for x in (-.092, .092):
        board(metal, (x-.028, 1.193, .334), (x+.028, 1.2, .466), 2,
              _kit.linear("#f7dfa0"), skip="-y+x-x+z-z")
    pipe(rail, SAGE, [(-.903, 1.09, .72), (-.903, -1.09, .72),
                      (.903, -1.09, .72), (.903, 1.09, .72)], .029, 5, True, True)


def scanner(rail, glass, metal):
    def drum(lo, hi, r, color, bm, caps=False):
        pipe(bm, color, [(.795, -1.115, lo), (.795, -1.115, hi)], r, 6, caps, caps)

    drum(.49, 1.104, .034, SAGE, rail)
    drum(1.095, 1.132, .084, SAGE, rail, True)
    drum(1.132, 1.209, .078, _kit.linear("#203344"), glass)
    drum(1.209, 1.24, .084, STEEL, rail, True)
    board(metal, (.716, -1.164, 1.24), (.874, -1.066, 1.247), 0, DARK, skip="-z")
    for x in (.759, .831):
        board(glass, (x-.032, -1.159, 1.247), (x+.032, -1.071, 1.25), 0,
              _kit.linear("#374e70"), skip="-z-x+x-y+y")


def apple(bm, normals, center, rng, color, russet):
    r = rng.uniform(.036, .04)
    phase = rng.random()*math.tau
    edge = []
    for i in range(6):
        t = phase + math.tau*i/6
        d = Vector((math.cos(t), math.sin(t), 0))
        v = bm.verts.new(center + r*d)
        edge.append(v)
        normals[v] = (d + Vector((0, 0, .18))).normalized()
    crown = []
    for i in range(3):
        t = phase + math.tau*(2*i+1)/6
        d = Vector((.54*math.cos(t), .54*math.sin(t), .84))
        v = bm.verts.new(center + r*d)
        normals[v] = d.normalized()
        crown.append(v)
    for i in range(3):
        a, b, c = edge[i*2], edge[i*2+1], edge[(i*2+2)%6]
        v, w = crown[i], crown[(i+1)%3]
        _kit.paint(bm, color, [bm.faces.new((a, b, v)), bm.faces.new((v, c, w))])
        skin = _kit.linear("#b48b68") if russet and i != 0 else color
        _kit.paint(bm, skin, [bm.faces.new((b, c, v))])
    _kit.paint(bm, _kit.mul(color, 1.15), [bm.faces.new(crown)])


def load(wood, fruit):
    normals = {}
    beds = []
    rng = random.Random(891)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx*.43, sy*.53
            new = sx == sy == -1
            pine = PALE if new else _kit.mul(PINE, rng.uniform(.76, 1.05))
            # The filled bins hide the inner sides. Show the projecting
            # corner stiles and two recessed courses on each exposed side.
            for i in (-1, 1):
                for j in (-1, 1):
                    a, b = x+i*.39, y+j*.49
                    board(wood, (a-.03, b-.03, .5), (a+.03, b+.03, .932), 2,
                          _kit.mul(pine, .82), top=PALE,
                          skip="-z" + ("-x" if i > 0 else "+x") + ("-y" if j > 0 else "+y"))
            for s in (-1, 1):
                a, b = x+s*.398, y+s*.498
                for lo, hi in ((.5, .758), (.791, .918)):
                    tone = _kit.mul(pine, rng.uniform(.86, 1.14))
                    if s == sx or hi == .918:
                        board(wood, (a-.014, y-.46, lo if s == sx else .5),
                              (a+.014, y+.46, hi), 1, tone, top=PALE,
                              skip="-y+y-z" + ("" if sx == sy == 1 else "-x" if s > 0 else "+x"))
                    if s == sy or hi == .918:
                        board(wood, (x-.36, b-.014, lo if s == sy else .5),
                              (x+.36, b+.014, hi), 0, tone, top=PALE,
                              skip="-x+x-z" + ("" if sx == sy == 1 else "-y" if s > 0 else "+y"))
            short = sx == sy == 1
            green = sx == 1 and not short
            russet = sx == -1 and sy == 1
            base = _kit.PRODUCE_GREEN if green else _kit.PRODUCE_RED
            red = 5 if green else 65 if short else 88 if russet else 97
            # Reuse the market shader for the dozens of fruit below the crown.
            bed = _kit.new_bmesh()
            rim, peak = (.756, .782) if short else (.906, 1.006)
            def ring(w, d, h):
                return [(x+i*w, y+j*d, h) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]]

            outer, inner = ring(.385, .485, rim), ring(.12, .17, peak)
            for i in range(4):
                j = (i+1)%4
                pts = [outer[i], outer[j], inner[j], inner[i]]
                face(bed, pts, [p[:2] for p in pts], base, Vector((0, 0, 1)))
            face(bed, inner, [p[:2] for p in inner], base, Vector((0, 0, 1)))
            if not short:
                board(bed, (x-.385, y-.485, .752), (x+.385, y+.485, .8), 1,
                      base, skip="+z-z" + ("-x" if sx > 0 else "+x")
                      + ("-y" if sy > 0 else "+y"))
            beds.append(_kit.Part(_kit.to_object(bed, "packed layer", False),
                                  _kit.cloth(_kit.CLOTH_APPLES + red)))
            for i in range(4):
                for j in range(3):
                    dx = (i-1.5)*.154 + rng.uniform(-.039, .039)
                    dy = (j-1)*.255 + rng.uniform(-.071, .071)
                    drop = max(0, (abs(dx)-.12)/.265, (abs(dy)-.17)/.315)
                    z = peak - drop*(peak-rim) - rng.uniform(.006, .014)
                    color = _kit.mul(base, rng.uniform(.85, 1.4))
                    if short and rng.random() < .35:
                        color = _kit.PRODUCE_GREEN
                    apple(fruit, normals, Vector((x+dx, y+dy, z)), rng, color, russet)

    fruit.verts.index_update()
    directions = [normals.get(v, (0, 0, 0)) for v in fruit.verts]
    apples = _kit.to_object(fruit, "apples")
    apples.data.normals_split_custom_set_from_vertices(directions)
    return apples, beds


def build() -> _kit.Model:
    running, metal, rail, glass, wood, fruit, shadow = [_kit.new_bmesh() for _ in range(7)]
    wheels(running, shadow)
    chassis(metal, wood, rail)
    scanner(rail, glass, metal)
    apples, beds = load(wood, fruit)
    board(shadow, (-.95, -1.2, .3), (.95, 1.2, .5), 1, DARK)
    board(shadow, (-.85, -1.05, .5), (.85, 1.05, .99), 1, DARK)
    boards = _kit.to_object(wood, "boards", False)
    # The deck underside spans the open tunnel, but all four bake
    # samples lie at enclosed sill joints. Compensate for those corners.
    _kit.set_shade(boards, [2.4 if abs(v.co.z-.44) < .001 else
                            1.15 if abs(v.co.z-.5) < .001 else 1
                            for v in boards.data.vertices])
    parts = [
        _kit.Part(_kit.to_object(running, "hub motors", 50.), _kit.coat(.23)),
        _kit.Part(_kit.to_object(metal, "frame", False), _kit.coat(.32)),
        _kit.Part(_kit.to_object(rail, "tubing", 80.), _kit.coat(.34)),
        _kit.Part(_kit.to_object(glass, "scanner", 60.), _kit.coat(.83)),
        _kit.Part(boards, _kit.timber(.19)),
        _kit.Part(apples, _kit.coat(.44)),
    ]
    return _kit.Model(NAME, SIZE, CAP, parts + beds, shadow, ao_distance=.012, ground=True, cull=False)
