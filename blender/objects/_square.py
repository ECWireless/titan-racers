"""Turned profiles, painted facets and the two cycles by the terrace."""

from math import cos, radians, sin, tan, tau

from mathutils import Vector

from . import _kit
from ._garden import UP, radial
from ._shapes import loft, tube


def turned(bm, profile, sides, colors, center=Vector(), closed=False):
    """(radius, height) from foot to lip. One color per band."""
    rings = [[center + radial(tau * j / sides) * r + UP * z for j in range(sides)]
             for r, z in profile]
    faces = loft(bm, rings, lambda i, j: (profile[i][1], tau * profile[0][0] * j / sides),
                 closed, closed)
    for i, color in enumerate(colors):
        _kit.paint(bm, color, faces[i * sides:(i + 1) * sides])
    return faces


def facet(bm, points, colors, reverse=False):
    """Corner colors in winding order. Use a second skin for exposed leaves."""
    _, tint = _kit.layers(bm)
    pairs = list(zip(points, colors, strict=True))
    if reverse:
        pairs.reverse()
    f = bm.faces.new([bm.verts.new(p) for p, _ in pairs])
    for loop, (_, color) in zip(f.loops, pairs):
        loop[tint] = (*color, 1)
    return f


# Bicycles are built upright with the drivetrain on the viewer's side,
# then inclined together. Fitting the saddle and grip to the same plane
# leaves the tread 8 cm out from the middle of the box.
BIKE_SIZE = (1.75, 1.05, 0.5)
LEAN = tan(radians(12))
TRACK = 0.08
RADIUS = 0.336
RUBBER = _kit.linear("#25272a")
CHROME = _kit.linear("#b2b8b3")
LEATHER = _kit.linear("#673e2b")
BACK = Vector((0, 1, 0))


def rod(bm, path, radius, color, caps=False):
    faces = tube(bm, [Vector(p) for p in path], radius, 3, caps, caps, hint=BACK)
    _kit.paint(bm, color, faces)


def wheel(bm, shadow, x, fender):
    hub = Vector((x, 0, RADIUS))

    def direction(a):
        return Vector((cos(a), 0, sin(a)))

    # A triangular section. The inside strip is bare rim, the other
    # two are the tire, meeting at the bead.
    rings = []
    for j in range(21):
        out = direction(tau * j / 20)
        bead = hub + out * (RADIUS - 0.044)
        rings.append([hub + out * RADIUS, bead + BACK * 0.021, bead - BACK * 0.021])
    faces = loft(bm, rings, lambda i, j: (0, 0))
    _kit.paint(bm, RUBBER, faces)
    _kit.paint(bm, CHROME, faces[1::3])
    rod(bm, [(x, -0.064, RADIUS), (x, 0.064, RADIUS)], 0.025, CHROME, True)

    for i in range(12):
        out = direction(i * tau / 12)
        side = BACK.cross(out)
        root = hub + BACK * (0.03 if i % 2 else -0.03)
        tip = hub + out * 0.297
        for reverse in (False, True):
            facet(bm, [root - side * 0.006, root + side * 0.006, tip],
                  [RUBBER, _kit.STEEL, _kit.STEEL], reverse)
            other = direction((i + 1) * tau / 12)
            pts = [hub + out * 0.336, hub + other * 0.336,
                   hub + other * 0.29, hub + out * 0.29]
            facet(shadow, pts, [RUBBER] * 4, reverse)

    if fender:
        first, last = (0.69, 3.49) if x < 0 else (0.68, 3.26)
        start = None
        for j in range(10):
            p = hub + direction(first + (last - first) * j / 9) * 0.355
            p.x = min(0.874, max(-0.874, p.x))
            a, b = p - BACK * 0.033, p + BACK * 0.033
            if start:
                for reverse in (False, True):
                    facet(bm, [*start, b, a], [CHROME, fender, fender, CHROME], reverse)
            start = a, b
        rod(bm, [hub - BACK * 0.046, a], 0.005, _kit.STEEL)


def cockpit(bm, step):
    # Pear-shaped sprung leather saddle. Its wide rear corner bears
    # against the wall, as does the far grip of the swept handlebar.
    z = 0.899 if step else 0.944
    width = 0.25 + TRACK - z * LEAN
    outline = [(-0.374, -width * 0.72), (-0.313, -width), (-0.165, -0.035),
               (-0.095, -0.026), (-0.095, 0.026), (-0.165, 0.035),
               (-0.313, width), (-0.374, width * 0.72)]
    faces = loft(bm, [[(x, y * scale, h) for x, y in outline]
                      for scale, h in ((0.76, z - 0.047), (1, z))],
                 lambda i, j: (0, 0), True, True)
    _kit.paint(bm, LEATHER, faces)
    _kit.paint(bm, _kit.mul(LEATHER, 1.6), faces[-1:])
    rod(bm, [(-0.212, 0, 0.73), (-0.26, 0, z - 0.023)], 0.018, CHROME)
    rod(bm, [(0.355, 0, 0.778), (0.329, 0, 0.93), (0.413, 0, 0.95)], 0.02, CHROME)
    for sign in (-1, 1):
        h = 1.01 if step else 0.975
        start = (0.392, 0.078 if sign == 1 else -0.119, h)
        rod(bm, [(0.413, 0, 0.95), start], 0.017, CHROME)
        grip = [(0.25 if step else 0.28, sign * 0.168, h), start]
        if sign == 1:
            grip[0] = (grip[0][0], 0.25 + TRACK - h * LEAN - 0.021, h)
        faces = tube(bm, [Vector(p) for p in grip], 0.024, 3, True, True, hint=BACK)
        _kit.paint(bm, LEATHER if step else RUBBER, faces)
        if sign == 1:
            ends = faces[-2].verts
            shift = 0.25 + TRACK - max(v.co.y + v.co.z * LEAN for v in ends)
            for v in ends:
                v.co.y += shift


def bicycle(name, color, step, equipment):
    bm, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    crank = (-0.081, 0, 0.289)
    seat = (-0.218, 0, 0.76)
    head = (0.353, 0, 0.805)
    crown = (0.405, 0, 0.618)
    wheel(bm, shadow, -0.53, None if step else color)
    wheel(bm, shadow, 0.53, None if step else color)
    frame = [[crank, seat], [head, crown]]
    if step:
        frame.append([crank, (0.147, 0, 0.352), (0.32, 0, 0.5), crown])
    else:
        frame.extend([[seat, head], [crank, crown]])
    for path in frame:
        rod(bm, path, 0.034 if step and len(path) > 2 else 0.023, color)
        rod(shadow, path, 0.025, color)
    for sign in (-1, 1):
        y = sign * 0.047
        rod(bm, [seat, (-0.53, y, RADIUS), crank], 0.014, color)
        rod(bm, [crown, (0.53, y, RADIUS)], 0.018, color)
        axle = (-0.081, sign * 0.093, 0.289)
        pedal = (-0.081 + sign * 0.076, sign * 0.093, 0.289 + sign * 0.134)
        arm = tube(bm, [Vector(p) for p in (crank, axle, pedal)], 0.018, 3,
                   hint=Vector((1, 0, 0)))
        _kit.paint(bm, CHROME, arm)
        rod(bm, [pedal, (pedal[0], sign * 0.18, pedal[2])], 0.024, RUBBER, True)
    rod(shadow, [seat, (-0.53, 0, RADIUS), crank], 0.017, color)
    rod(shadow, [crown, (0.53, 0, RADIUS)], 0.02, color)
    rod(shadow, [head, (0.352, 0, 0.96)], 0.022, color)
    rod(shadow, [seat, (-0.255, 0, 0.91)], 0.022, color)
    cockpit(bm, step)
    equipment(bm, color)
    for mesh in (bm, shadow):
        for v in mesh.verts:
            v.co.y += v.co.z * LEAN - TRACK
    part = _kit.Part(_kit.to_object(bm, "cycle", 42), _kit.coat(0.38))
    return _kit.Model(name, BIKE_SIZE, 650, [part], shadow, 0.08, cull=False)


def bloom(bm, center, normal, radius, sides, color, phase, anchor=None):
    """Petals meet in a shaded eye. Their cupped backs show from below."""
    u = normal.cross(Vector((1, 0, 0))).normalized()
    v = normal.cross(u)
    eye = center + normal * (0.45 * radius)
    base = anchor if anchor is not None else center - normal * (0.79 * radius)
    rim = []
    for j in range(sides):
        a = phase + j * tau / sides
        r = radius * (1 if j % 2 else 0.89)
        rim.append(center + (u * cos(a) + v * sin(a)) * r + normal * (0.32 * r))
    for j, tip in enumerate(rim):
        outer = _kit.mul(color, 1.1 if j % 2 else 0.81)
        facet(bm, [eye, rim[j - 1], tip], [_kit.mul(color, 0.36), outer, color])
        facet(bm, [base, tip, rim[j - 1]], [_kit.mul(color, 0.43), color, outer])
