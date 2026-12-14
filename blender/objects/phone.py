"""A phone propped against an offcut of timber, leaning back about 15
degrees: the youth's race timer. Its camera side faces the lane (the
object's front), its screen faces back onto the offcut.

A phone of about 75 x 150 x 8 mm with rounded corners, in a Steel case:
on its camera side a bump with two lenses in pale rims; on its screen side
a thin lip of the case round a dark glossy screen with a black bezel. The
offcut is a sawn end of planed timber with its arrises eased, stood on end,
its top cut on a slight slope.
"""

from __future__ import annotations

import math

import bmesh
from mathutils import Vector

from . import _kit

NAME = "phone"
SIZE = (0.10, 0.16, 0.10)  # the game's x, y, z (m)
CAP = 160

WIDTH = 0.075
LENGTH = 0.150
THICK = 0.008
CORNER = 0.009
CORNER_STEPS = 2  # each rounded corner's facets
LEAN = math.radians(15)
LIP = 0.0015  # the case's lip round the glass
BEZEL = 0.0016  # black glass round the screen
GLASS_PROUD = 0.0003
# The camera bump, its corner (from the phone's side and top), size, height.
BUMP = (0.0045, 0.0045, 0.028, 0.036, 0.0012)
LENS = 0.0052  # the glass's radius
LENS_RIM = 0.0068

# The offcut: a planed 38 x 89 stood on end, its arrises eased.
OFFCUT = (0.089, 0.038)  # across (x), deep (y)
OFFCUT_FRONT = 0.064  # its height at the front, where the phone rests
OFFCUT_BACK = 0.058  # the sawn top slopes down to the back
EASE = 0.003

CASE = _kit.STEEL
GLASS = _kit.linear("#0b0d10")
SCREEN = _kit.linear("#161b22")
RIM = _kit.linear("#9ca1a4")
OFFCUT_WOOD = _kit.weathered(0.4, 0.95)
SAWN = _kit.mul(_kit.mix(_kit.HARDWOOD, _kit.linear("#e3c48f"), 0.4), 0.85)

UP = Vector((0, math.sin(LEAN), math.cos(LEAN)))  # up the phone
FRONT = Vector((0, -math.cos(LEAN), math.sin(LEAN)))  # out of its camera side
# Its back (screen) edge's foot, on the ground: the composition is centred
# on y from the phone's front foot to the offcut's back.
_contact = OFFCUT_FRONT * math.tan(LEAN)
FOOT_Y = -(OFFCUT[1] + _contact - THICK * math.cos(LEAN)) / 2


def at(u: float, v: float, w: float) -> Vector:
    """A point on the phone: u across, v up it from its foot, w out from its screen."""
    return Vector((u, FOOT_Y, 0.0)) + UP * v + FRONT * w


def rounded(width: float, height: float, radius: float, steps: int, cu=0.0, cv=0.0):
    """A rounded rectangle's outline (u, v), counter-clockwise from +w."""
    out = []
    corners = [(1, -1), (1, 1), (-1, 1), (-1, -1)]
    for k, (su, sv) in enumerate(corners):
        start = -math.pi / 2 + k * math.pi / 2
        c = (cu + su * (width / 2 - radius), cv + sv * (height / 2 - radius))
        for s in range(steps + 1):
            a = start + (math.pi / 2) * s / steps
            out.append((c[0] + math.cos(a) * radius, c[1] + math.sin(a) * radius))
    return out


def polygon(bm, points, color, out: Vector):
    uv_layer, tint = _kit.layers(bm)
    f = bm.faces.new([bm.verts.new(p) for p in points])
    f.normal_update()
    if f.normal.dot(out) < 0:
        f.normal_flip()
    for loop in f.loops:
        loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.z)
        loop[tint] = (*color, 1.0)
    return f


def slab(bm, outline, w0, w1, color, sides=True):
    """A flat prism through `outline` from w0 to w1, its walls (unless not
    `sides`) and its top at w1; its foot at w0 only on the phone itself."""
    uv_layer, tint = _kit.layers(bm)
    lo = [bm.verts.new(at(u, v, w0)) for u, v in outline]
    hi = [bm.verts.new(at(u, v, w1)) for u, v in outline]
    n = len(outline)
    centre = sum((at(u, v, (w0 + w1) / 2) for u, v in outline), Vector()) / n
    if sides:
        for j in range(n):
            k = (j + 1) % n
            f = bm.faces.new([lo[j], lo[k], hi[k], hi[j]])
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - centre) < 0:
                f.normal_flip()
            for loop in f.loops:
                loop[tint] = (*color, 1.0)
    top = bm.faces.new(hi)
    top.normal_update()
    if top.normal.dot(FRONT * (1 if w1 > w0 else -1)) < 0:
        top.normal_flip()
    for loop in top.loops:
        loop[tint] = (*color, 1.0)
    return lo


def build_case():
    """The phone's body in its case, with the camera bump."""
    bm = _kit.new_bmesh()
    outline = rounded(WIDTH, LENGTH, CORNER, CORNER_STEPS, 0.0, LENGTH / 2)
    lo = slab(bm, outline, THICK, 0.0, CASE)  # walls, and its screen side
    back = bm.faces.new(lo)  # its camera side
    back.normal_update()
    if back.normal.dot(FRONT) < 0:
        back.normal_flip()
    _, tint = _kit.layers(bm)
    for loop in back.loops:
        loop[tint] = (*CASE, 1.0)
    side, top, bw, bh, proud = BUMP
    bump = rounded(bw, bh, 0.006, 1, -WIDTH / 2 + side + bw / 2, LENGTH - top - bh / 2)
    slab(bm, bump, THICK - 0.0005, THICK + proud, _kit.mul(CASE, 0.9))
    return _kit.to_object(bm, "case", smooth=50.0)


def lens_centres():
    side, top, bw, bh, _ = BUMP
    u = -WIDTH / 2 + side + bw / 2
    return [(u, LENGTH - top - bh * 0.27), (u, LENGTH - top - bh * 0.73)]


def disc(bm, cu, cv, radius, w, color, sides=8):
    ring = [(cu + math.cos(2 * math.pi * j / sides) * radius, cv + math.sin(2 * math.pi * j / sides) * radius) for j in range(sides)]
    polygon(bm, [at(u, v, w) for u, v in ring], color, FRONT)


def build_lenses():
    rims, glass = _kit.new_bmesh(), _kit.new_bmesh()
    w = THICK + BUMP[4]
    for cu, cv in lens_centres():
        disc(rims, cu, cv, LENS_RIM, w + 0.0002, RIM)
        disc(glass, cu, cv, LENS, w + 0.0004, GLASS)
    return _kit.to_object(rims, "lens-rims", smooth=False), _kit.to_object(glass, "lenses", smooth=False)


def build_screen():
    """The glass on the screen side: black bezel, and the screen inside it."""
    bm = _kit.new_bmesh()
    g = rounded(WIDTH - 2 * LIP, LENGTH - 2 * LIP, CORNER - LIP, 1, 0.0, LENGTH / 2)
    polygon(bm, [at(u, v, -GLASS_PROUD) for u, v in g], GLASS, -FRONT)
    inset = LIP + BEZEL
    s = rounded(WIDTH - 2 * inset, LENGTH - 2 * inset - 0.004, CORNER - inset, 1, 0.0, LENGTH / 2)
    polygon(bm, [at(u, v, -GLASS_PROUD - 0.0002) for u, v in s], SCREEN, -FRONT)
    return _kit.to_object(bm, "screen", smooth=False)


def build_offcut():
    """A sawn end of planed timber stood on end, grain up, its top sloped."""
    bm = _kit.new_bmesh()
    uv_layer, tint = _kit.layers(bm)
    hx, hy = OFFCUT[0] / 2, OFFCUT[1] / 2
    front_y = FOOT_Y + _contact + 0.0004
    cy = front_y + hy
    e = EASE
    plan = [(hx, -hy + e), (hx, hy - e), (hx - e, hy), (-hx + e, hy), (-hx, hy - e), (-hx, -hy + e), (-hx + e, -hy), (hx - e, -hy)]

    def top_z(y):
        t = (y - (cy - hy)) / OFFCUT[1]
        return OFFCUT_FRONT + (OFFCUT_BACK - OFFCUT_FRONT) * t

    lo = [bm.verts.new((x, cy + y, 0.0)) for x, y in plan]
    hi = [bm.verts.new((x, cy + y, top_z(cy + y))) for x, y in plan]
    n = len(plan)
    girth = 0.0
    for j in range(n):
        k = (j + 1) % n
        f = bm.faces.new([lo[j], lo[k], hi[k], hi[j]])
        f.normal_update()
        mid = f.calc_center_median()
        if f.normal.dot(Vector((mid.x, mid.y - cy, 0))) < 0:
            f.normal_flip()
        step = (Vector(plan[k]) - Vector(plan[j])).length
        for loop in f.loops:
            # u along the grain (up), v round the offcut.
            loop[uv_layer].uv = (loop.vert.co.z, girth + (step if loop.vert in (lo[k], hi[k]) else 0.0))
            loop[tint] = (*OFFCUT_WOOD, 1.0)
        girth += step
    for ring, color, up in ((hi, SAWN, 1), (lo, OFFCUT_WOOD, -1)):
        f = bm.faces.new(ring)
        f.normal_update()
        if f.normal.z * up < 0:
            f.normal_flip()
        for loop in f.loops:
            loop[uv_layer].uv = (loop.vert.co.x, loop.vert.co.y)
            loop[tint] = (*color, 1.0)
    return _kit.to_object(bm, "offcut", smooth=35.0), (cy, top_z)


def build_stand_in(cy, top_z):
    bm = bmesh.new()

    def block(corners):
        """A six-sided block: its four foot corners, then its four top ones."""
        verts = [bm.verts.new(c) for c in corners]
        centre = sum((v.co for v in verts), Vector()) / 8
        for idx in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            f = bm.faces.new([verts[i] for i in idx])
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - centre) < 0:
                f.normal_flip()

    hw = WIDTH / 2
    # The phone's slab, its screen side then its camera side; the offcut.
    block([at(u, v, w) for w in (0.0, THICK) for u, v in ((-hw, 0), (hw, 0), (hw, LENGTH), (-hw, LENGTH))])
    hx, hy = OFFCUT[0] / 2, OFFCUT[1] / 2
    y0, y1 = cy - hy, cy + hy
    block([(-hx, y0, 0), (hx, y0, 0), (hx, y1, 0), (-hx, y1, 0),
           (-hx, y0, top_z(y0)), (hx, y0, top_z(y0)), (hx, y1, top_z(y1)), (-hx, y1, top_z(y1))])
    ground = [f for f in bm.faces if f.calc_center_median().z < 1e-6 and f.normal.z < -0.9]
    bmesh.ops.delete(bm, geom=ground, context="FACES_ONLY")
    return bm


def build() -> _kit.Model:
    offcut, (cy, top_z) = build_offcut()
    rims, lenses = build_lenses()
    return _kit.Model(
        name=NAME,
        size=SIZE,
        cap=CAP,
        parts=[
            _kit.Part(offcut, _kit.timber()),
            _kit.Part(build_case(), _kit.coat(0.3), shadow_floor=0.45),
            _kit.Part(build_screen(), _kit.coat(0.9), shadow_floor=0.6),
            _kit.Part(rims, _kit.coat(0.6), shadow_floor=0.6),
            _kit.Part(lenses, _kit.coat(0.9), shadow_floor=0.6),
        ],
        stand_in=build_stand_in(cy, top_z),
        ao_distance=0.02,
    )
