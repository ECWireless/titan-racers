"""Small ironwork, boats and marginal planting along the river walk."""

from math import pi, tau
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP, radial
from ._hall import part
from ._kit import linear, mix, mul
from ._shapes import loft, tube
from ._square import facet

IRON = linear("#374747")
EDGE = linear("#586661")
OAK = linear("#c2b59f")


def square(width, height):
    r = width / 2
    return [(-r, -r, height), (r, -r, height), (r, r, height), (-r, r, height)]


def lantern(low):
    """The glass is a separate light in the game. Dimensions from its center."""
    h, glass, pole, cap, rise = ((0.4, 0.07, 0.04, 0.11, 0.025) if low else
                                (2.25, 0.15, 0.09, 0.20, 0.04))
    bottom, top = h - glass / 2, h + glass / 2
    metal, shadow = _kit.new_bmesh(), _kit.new_bmesh()

    def casting(profile, start=False, end=False):
        rings = [square(w, z) for w, z in profile]
        sides = loft(metal, rings, lambda i, j: (0, 0), start, end)
        _kit.paint(metal, IRON, sides)
        return sides

    if not low:
        shoe = casting([(0.24, 0), (0.24, 0.018), (0.12, 0.038)], end=True)
        _kit.paint(metal, EDGE, shoe[4:8])
    foot = 0 if low else 0.038
    shoulder = bottom - (0.018 if low else 0.065)
    rim = 0.092 if low else 0.19
    casting([(pole, foot), (pole, shoulder)])
    profile = [(pole, shoulder), (rim, bottom - (0 if low else 0.017))]
    if not low:
        profile.append((rim, bottom))
    tray = casting(profile, end=True)
    _kit.paint(metal, EDGE, tray[-5:-1] if not low else tray[-1:])

    for x in (-1, 1):
        for y in (-1, 1):
            # The low light's triangular uprights touch the glass at its corners.
            a, b = (0.026, 0.044) if low else (0.075, 0.091)
            section = [(a, b), (b, b), (b, a)]
            if not low:
                section.append((a, a))
            if x == y:
                section.reverse()
            rings = [[(x*u, y*v, z) for u, v in section] for z in (bottom, top)]
            _kit.paint(metal, IRON, loft(metal, rings, lambda i, j: (0, 0)))

    eave = top if low else top + 0.015
    if low:
        facet(metal, square(cap, top), [IRON]*4, reverse=True)
    else:
        casting([(cap, top), (cap, eave)], start=True)
    corners = square(cap, eave)
    for i, p in enumerate(corners):
        facet(metal, [corners[i-1], p, (0, 0, top + rise)], [EDGE, EDGE, IRON])
    board(shadow, (-pole/2, -pole/2, 0), (pole/2, pole/2, shoulder), 2, IRON, skip="-z +z")
    board(shadow, (-cap/2, -cap/2, shoulder), (cap/2, cap/2, top + rise), 2, IRON)
    name, size, limit = (("path-lamp-low", (0.12, 0.46, 0.12), 50) if low else
                         ("path-lamp", (0.24, 2.4, 0.24), 90))
    return _kit.Model(name, size, limit, [part(metal, "Enamel", _kit.coat(0.42))],
                      shadow, 0.024, cull=False)


STRAW = linear("#d6c79f")
SAGE = linear("#91a68a")
RUSH = linear("#698675")


def plume(bm, neck, tip, wind):
    # The lower branches fan out farther, with pale tufts above the rachis.
    for i in range(6):
        start = neck.lerp(tip, i*0.134)
        side = radial(wind + i*2.53)
        end = start.lerp(tip, 0.56) + side*(0.085 - 0.011*i)
        edge = UP.cross(side)*0.017
        middle = start.lerp(end, 0.56)
        for back in (False, True):
            facet(bm, [start, middle + edge, end],
                  [mul(STRAW, 0.48), STRAW, mul(STRAW, 1.24)], back)


def reeds(name, size, cap, count, heads, cattails=0):
    rng = Random(892 + count)
    blades, seed, shadow = (_kit.new_bmesh() for _ in range(3))
    width, height, _ = size
    roots = []
    for i in range(count):
        while True:
            root = radial(rng.random()*tau) * (width*0.335*rng.random()**0.55)
            if all((root-p).length > width*0.067 for p in roots):
                break
        roots.append(root)
        wind = rng.uniform(-pi, pi)
        headed = i < heads
        reach = 1 if i == 0 else rng.uniform(0.75, 0.97) if headed else rng.uniform(0.39, 0.85)
        tip = root + radial(wind)*rng.uniform(0.035, 0.13)*width + UP*(height*reach)
        stem = tip-root
        leaf = mix(SAGE, RUSH, rng.random())
        dry = mix(leaf, STRAW, rng.uniform(0.28, 0.89))
        # Three tapered faces keep even the edge-on stalks visible from the path.
        foot = [root + radial(wind + j*tau/3)*0.012 for j in range(3)]
        for j in range(3):
            facet(blades, [foot[j-1], foot[j], tip], [mul(leaf, 0.45), leaf, dry])
        facet(shadow, [foot[0], foot[1], tip], [leaf]*3)
        for j in range(2):
            start = root + stem*rng.uniform(0.04 + 0.29*j, 0.25 + 0.29*j)
            out = radial(wind + pi*j + rng.uniform(-0.7, 0.7))
            end = start + out*(rng.uniform(0.115, 0.21)*width) + stem*rng.uniform(0.17, 0.36)
            for axis in (0, 1):
                end[axis] = max(-width/2, min(width/2, end[axis]))
            edge = UP.cross(out)*rng.uniform(0.017, 0.03)
            bend = start.lerp(end, 0.48) + UP*(0.035*height)
            # One side bows out, the other pulls straight from node to point.
            for back in (False, True):
                facet(blades, [start, bend + edge, end], [mul(leaf, 0.56), leaf, dry], back)
            if not j:
                facet(shadow, [start, bend + edge, end], [leaf]*3)
        if headed:
            if i >= heads - cattails:
                path = [root + stem*f for f in (0.78, 0.94)]
                faces = tube(seed, path, [0.027, 0.025], 3)
                _kit.paint(seed, linear("#836861"), faces)
                for end, f, tone in [(0, 0.755, "#614d49"), (1, 0.965, "#ab8c76")]:
                    peak = seed.verts.new(root + stem*f)
                    for side in faces:
                        a, b = side.verts[2*end:2*end+2]
                        _kit.paint(seed, linear(tone), [seed.faces.new([b, a, peak])])
            else:
                plume(seed, root + stem*0.79, tip, wind)
    parts = [part(blades, "Reed blades", _kit.coat(0.08)),
             part(seed, "Seed heads", _kit.coat(0.05), True)]
    return _kit.Model(name, size, cap, parts, shadow, 0.034, ground=False, cull=False)


# Hull sections, transom to stem: game Z, half beam, keel and sheer heights.
STATIONS = [(-2, 0.63, 0.067, 0.544), (-1.38, 0.664, 0.012, 0.502),
            (-0.63, 0.70, 0, 0.484), (0.33, 0.683, 0, 0.487),
            (1.06, 0.535, 0.039, 0.513), (1.59, 0.415, 0.119, 0.549),
            (1.957, 0.045, 0.209, 0.58)]
VARNISH = linear("#bd9476")
ASH = linear("#d8b992")
LEATHER = linear("#725a53")


def section(station, side):
    """Walk up the outside, over the rubbing strip, down to the sole."""
    z, beam, keel, sheer = station
    outline = [(0, 0), (0.63, 0.144), (0.82, 0.37), (0.853, 0.35),
               (0.925, 0.603), (0.957, 0.58), (0.974, 0.9), (1, 0.887),
               (1, 1), (0.904, 1), (0.684, 0.353), (0, 0.184)]
    if beam < 0.1:
        # Raise the sole against the stem so its diagonal clears the raked bow.
        outline[-2:] = [(0.43, 0.55), (0, 0.49)]
    return [Vector((side*beam*x, -z, keel + (sheer-keel)*h)) for x, h in outline]


def clinker(hull, inside, shadow, paint):
    # Each projecting lower edge has a dark return that catches light from below.
    colors = [mul(paint, k) for k in (0.65, 0.87, 0.27, 0.98, 0.31, 1.1, 0.32)]
    colors += [mix(paint, ASH, 0.31), ASH, VARNISH, mul(VARNISH, 0.68)]
    for side in (-1, 1):
        rows = [section(st, side) for st in STATIONS]
        for n, (a, b) in enumerate(zip(rows, rows[1:])):
            for j, tone in enumerate(colors):
                quad = [a[j], a[j+1], b[j+1], b[j]]
                if j < 8:
                    if j == 7:
                        wear = mix(tone, ASH, 0.79 if n in (1, 4) else 0.14)
                        tint = [tone, wear, wear, tone]
                    else:
                        # Shade the upper edge immediately under the next lap.
                        under = mul(tone, 0.55) if j in (1, 3, 5) else tone
                        tint = [tone, under, under, tone]
                    facet(hull, quad, tint, side < 0)
                else:
                    uv = [(-p.y, p.x if j != 9 else p.z) for p in quad]
                    face(inside, quad, uv, tone, UP if j != 9 else Vector((-side, 0, 0)))
            facet(shadow, [a[0], a[8], b[8], b[0]], [paint]*4, side < 0)
        # Split the stern along the centerline, with a separate inner face.
        stern = rows[0]
        rim = Vector((0, 2, stern[8].z))
        facet(hull, stern[:9] + [rim], [paint]*10, side > 0)
        back = [Vector((p.x, 1.969, p.z)) for p in [rim, *stern[9:]]]
        face(inside, back, [(p.x, p.z) for p in back], VARNISH, Vector((0, -1, 0)))
        facet(inside, [rim, stern[8], back[1], back[0]], [ASH]*4, side > 0)
    stem = [[(-0.018, -2, h), (0.018, -2, h), (0.052, -1.95, h), (-0.052, -1.95, h)]
            for h in (0.207, 0.6)]
    _kit.paint(inside, ASH, loft(inside, stem, lambda i, j: (0, 0), cap_end=True))
    # A closed top for the shadow proxy, including the seats.
    for a, b in zip(STATIONS, STATIONS[1:]):
        facet(shadow, [(s*st[1], -st[0], st[3]) for st, s in
                       [(a, 1), (a, -1), (b, -1), (b, 1)]], [paint]*4)


def fittings(wood, iron):
    # Planked bottom, a small raised seat in the eyes and three rowing thwarts.
    for i in range(-3, 4):
        x = i*0.103
        bow = 1.37 - abs(i)*0.11
        board(wood, (x-0.049, -bow, 0.142), (x+0.049, 1.58, 0.152),
              1, mul(VARNISH, 0.92 + (i % 3)*0.116), skip="-x +x -z")
    # Each seat tapers to follow the lining at its two ends.
    for z, a, b, h, depth in [(-1.25, 0.562, 0.59, 0.378, 0.112),
                              (-0.28, 0.615, 0.616, 0.378, 0.112),
                              (0.697, 0.553, 0.509, 0.378, 0.112),
                              (1.512, 0.399, 0.264, 0.415, 0.156)]:
        for half, end in ((a, z-depth), (b, z+depth)):
            q = [(-half, -end, h-0.037), (half, -end, h-0.037),
                 (half, -end, h), (-half, -end, h)]
            face(wood, q, [(x, v) for x, y, v in q], VARNISH, Vector((0, z-end, 0)))
        q = [(-a, -z+depth, h), (-b, -z-depth, h), (b, -z-depth, h), (a, -z+depth, h)]
        face(wood, q, [(x, y) for x, y, v in q], ASH, UP)
    for s in (-1, 1):
        # Rowlocks are open forks let into the gunwale.
        path = [Vector((s*0.66, y, h)) for y, h in
                [(-0.172, 0.552), (-0.15, 0.489), (-0.09, 0.489), (-0.068, 0.552)]]
        _kit.paint(iron, EDGE, tube(iron, path, 0.014, 3, True, True, hint=Vector((1, 0, 0))))


def oar(bm, side):
    x = side*0.212
    offset = 0.091*side
    # Leather collar, ash shaft and a flattened blade widening toward its tip.
    def shaft(y):
        return Vector((x, y+offset, 0.4))

    _kit.paint(bm, ASH, tube(bm, [shaft(-1.12), shaft(0.765)], 0.023, 5, True))
    _kit.paint(bm, LEATHER, tube(bm, [shaft(-0.612), shaft(-0.444)], 0.028, 5))
    rings = [[(x+u*width, y+offset, 0.4+v*depth) for u, v in
              [(-1, 0), (0, 1), (1, 0), (0, -1)]]
             for y, width, depth in [(0.757, 0.021, 0.02), (1.06, 0.081, 0.015), (1.54, 0.095, 0.01)]]
    _kit.paint(bm, VARNISH, loft(bm, rings, lambda i, j: (0, 0), cap_end=True))


def boat(name, paint):
    """Five boxes follow the low hull in plan, in game X,Z from the keel.

    Transom and middle are 1.25 and 1.322 wide, split at -1.38, ending at
    +0.43. Port and starboard bow boxes are 0.65 wide, their outer edges
    running from (+/-0.661, 0.43) to (+/-0.375, 1.625). The stem is a
    square on the diagonal, its four points at the bow boxes' ends, the
    tip (0, 2), and (0, 1.25).
    """
    hull, wood, iron, oars, rope, shadow = (_kit.new_bmesh() for _ in range(6))
    clinker(hull, wood, shadow, paint)
    fittings(wood, iron)
    for side in (-1, 1):
        oar(oars, side)
    painter = [Vector((x, -z, h)) for x, z, h in
               [(0, 1.966, 0.56), (0.1, 1.708, 0.433), (0.078, 1.39, 0.432),
                (-0.09, 1.417, 0.432), (-0.13, 1.59, 0.432), (0.04, 1.65, 0.432)]]
    _kit.paint(rope, STRAW, tube(rope, painter, 0.014, 3))
    parts = [part(hull, "Painted strakes", _kit.coat(0.33)), part(wood, "Varnished boards", _kit.coat(0.37)),
             part(oars, "Shipped oars", _kit.coat(0.38)), part(iron, "Rowlocks", _kit.coat(0.54)),
             part(rope, "Painter", _kit.coat(0.06), True)]
    return _kit.Model(name, (1.4, 0.6, 4.0), 520, parts, shadow, 0.035, ground=False, cull=False)
