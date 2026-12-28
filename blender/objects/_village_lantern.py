"""The smith's four-light case and its fittings. Distances forward are game +Z."""

from math import cos, sin, tau
from mathutils import Vector

from . import _kit
from ._shapes import loft, tube

SAGE, EDGE, SEAM, IRON, STUD = map(_kit.linear, (
    "#829e8c", "#adc0ab", "#536c61", "#485052", "#808581",
))
# Box, triangle budget, forward offset of box center from fixing, ring forward
# of fixing and ring height from box bottom. The beam is at the top of its box.
MOUNTS = {
    "wall": ((.24, .62, .60), 380, .30, .50, .53),
    "post": ((.30, 3.34, .70), 420, .20, .45, 3.20),
    "standard": ((.24, .85, .40), 360, .12, .22, .78),
    "hung": ((.20, .80, .20), 330, 0, 0, .42),
}


def square(r, cut=0):
    if cut:
        a = r - cut
        return [(-a, -r), (a, -r), (r, -a), (r, a),
                (a, r), (-a, r), (-r, a), (-r, -a)]
    return [(-r, -r), (r, -r), (r, r), (-r, r)]


def stack(bm, y, profile, colors, *, x=0, bottom=False, top=False, cut=0):
    rings = [[(x+u, y+v, z) for u, v in square(r, cut)] for z, r in profile]
    count = len(rings[0])
    faces = loft(bm, rings, lambda i, j: (profile[i][0], j*.07), bottom, top)
    for i, color in enumerate(colors):
        _kit.paint(bm, color, faces[count*i:count*(i+1)])
    if bottom:
        _kit.paint(bm, colors[0], [faces[-1-int(top)]])
    if top:
        _kit.paint(bm, colors[-1], faces[-1:])
    return faces


def forge(bm, path, radius, sides=4, end=False):
    points = [Vector((0, y, z)) for y, z in path]
    faces = tube(bm, points, radius, sides, cap_end=end,
                 hint=Vector((1, 0, 0)), phase=tau/8 if sides == 4 else 0)
    _kit.paint(bm, IRON, faces)


def link(bm, y, z, width, height, angle, n):
    # A triangular section rolled around an oval, alternating the link planes.
    rings = []
    for i in range(n):
        a = tau*i/n + tau/4
        ring = []
        for dr, side in ((.004, 0), (-.003, .004), (-.003, -.004)):
            u = (width+dr)*cos(a)
            ring.append((u*cos(angle)-side*sin(angle), y+u*sin(angle)+side*cos(angle),
                         z+(height+dr)*sin(a)))
        rings.append(ring)
    _kit.paint(bm, IRON, loft(bm, rings+[rings[0]], lambda i, j: (0, 0)))


def case(bm, y, base):
    def fold(profile, colors):
        stack(bm, y, [(base+h, r) for h, r in profile], colors, bottom=True, top=True)

    # Recessed dark vent behind a turned lip on the pan.
    vent = stack(bm, y, [(base, .023), (base+.005, .029), (base+.012, .029)],
                 [EDGE, IRON], bottom=True)
    _kit.paint(bm, IRON, vent[-1:])
    fold([(.012, .054), (.037, .094), (.044, .094), (.052, .087)], [SAGE, EDGE, SEAM])
    fold([(.312, .087), (.32, .10), (.327, .10), (.379, .012)], [SEAM, EDGE, SAGE])
    for sx in (-1, 1):
        for sy in (-1, 1):
            # The arris is worn back to a narrow, lighter fold.
            section = [(.071, .071), (.087, .071), (.087, .083), (.083, .087), (.071, .087)]
            if sx != sy:
                section.reverse()
            rings = [[(sx*u, y+sy*v, base+h) for u, v in section] for h in (.052, .312)]
            faces = loft(bm, rings, lambda i, j: (0, 0))
            _kit.paint(bm, SAGE, faces)
            _kit.paint(bm, EDGE, [faces[2]])
            # Peened heads straddle the hips of the cap.
            p = Vector((sx*.076, y+sy*.076, base+.341))
            _kit.paint(bm, STUD, tube(bm, [p-Vector((0, 0, .005)), p+Vector((0, 0, .004))],
                                      [.008, .004], 3, cap_end=True))
    link(bm, y, base+.398, .021, .018, tau/4, 8)


def lantern(kind):
    size, cap, origin, reach, high = MOUNTS[kind]
    y = origin - reach
    metal, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    case(metal, y, high-.42)
    stack(shadow, y, [(high-.41, .056), (high-.38, .09), (high-.10, .09),
                      (high-.04, .012)], [IRON]*3, bottom=True, top=True)
    parts = []
    if kind == "hung":
        forge(metal, [(0, .80), (0, .746), (-.014, .733), (-.012, .718),
                      (.006, .713), (.018, .731)], [.012, .009, .009, .009, .008, .004], 3, True)
        for i in range(3):
            link(metal, 0, .668-i*.102, .018, .055, i*tau/4, 6)
    else:
        arm = high+.075
        if kind == "post":
            stone, oak = _kit.new_bmesh(), _kit.new_bmesh()
            stack(stone, origin, [(0, .15), (.275, .15), (.30, .13)],
                  [_kit.linear("#b7b2a5"), _kit.linear("#cac3b4")], top=True, cut=.012)
            stack(oak, origin, [(.30, .07), (3.30, .07), (3.34, .031)],
                  [_kit.linear("#b6a995"), _kit.linear("#c6bca8")], top=True, cut=.009)
            parts.extend([_kit.Part(_kit.to_object(stone, "stone", False), _kit.concrete()),
                          _kit.Part(_kit.to_object(oak, "oak", False), _kit.timber())])
            stack(shadow, origin, [(0, .15), (.3, .15), (.301, .07), (3.34, .07)],
                  [IRON]*3, top=True)
            for z in (2.91, 3.25):
                stack(metal, origin, [(z, .074), (z+.04, .074)], [IRON], bottom=True, top=True)
        elif kind == "wall":
            for z in (.045, .48):
                bolt = [Vector((0, origin-d, z)) for d in (.021, .035)]
                _kit.paint(metal, STUD, tube(metal, bolt, [.017, .012], 5, cap_end=True))
            plate = [(-.05, 0), (.05, 0), (.05, .62), (-.05, .62)]
            for bm in (metal, shadow):
                faces = loft(bm, [[(x, d, z) for x, z in plate]
                                  for d in (origin, origin-.022)], lambda i, j: (0, 0), cap_end=True)
                _kit.paint(bm, IRON, faces)
        else:
            stack(metal, origin, [(0, .08), (.018, .08), (.06, .03)], [IRON, STUD], top=True)
            for x in (-.06, .06):
                for d in (-.06, .06):
                    stack(metal, origin+d, [(.018, .009), (.046, .009)], [IRON], x=x, top=True)
            forge(metal, [(origin, .05), (origin, .736), (origin-.026, .80),
                          (origin-.082, .83), (y+.032, .83), (y, .80), (y, high-.009)],
                  [.035, .027, .026, .023, .02, .015, .009], end=True)
            stack(shadow, origin, [(0, .025), (.83, .025)], [IRON], top=True)
        if kind != "standard":
            start = origin-(.02 if kind == "wall" else .07)
            forge(metal, [(start, arm), (y-.026, arm)], .021, end=True)
            forge(metal, [(y, arm), (y, high-.011)], .01, end=True)
            span = start-y
            forge(metal, [(start-span*u, arm-v) for u, v in (
                (0, .34), (.29, .303), (.51, .234), (.66, .142), (.74, .072),
                (.73, .032), (.66, .013), (.59, .032), (.60, .068), (.64, .077),
                (.666, .058))], [.02, .018, .016, .015, .014, .014, .013, .012, .011, .019, .002], end=True)
        bar = .83 if kind == "standard" else arm
        forge(shadow, [(origin, bar), (y, bar)], .019, end=True)
    parts.append(_kit.Part(_kit.to_object(metal, "paint and iron", False), _kit.coat(.34)))
    return _kit.Model("lantern-"+kind, size, cap, parts, shadow, .065,
                      ground=kind in ("post", "standard"), cull=False)
