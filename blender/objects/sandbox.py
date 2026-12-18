"""An open-bottom sandbox. The long seat is on the north (+Y) board."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._crockery import turn
from ._garden import UP, strip
from ._hall import elevation, part
from ._kit import linear, mul
from ._shapes import loft, tube
from ._square import turned

SIZE = (2.24, .42, 2.24)
PINE = linear("#c7baa6")
SEAT = linear("#ded0b6")
ZINC = linear("#a2b0b3")
IRON = linear("#59656b")
SAND = linear("#d9cdb4")


def plank(bm, outline, low, high, color):
    rings = [[(x, y, h) for x, y in outline] for h in (low, high)]
    faces = loft(bm, rings, lambda i, j: (outline[j % len(outline)][0], rings[i][0][2]),
                 True, True)
    _kit.paint(bm, color, faces)
    _kit.paint(bm, mul(color, .81), faces[:-2])


def surround(wood, shadow):
    for s in (-1, 1):
        a, b = sorted((s, 1.1*s))
        for t in (-1, 1):
            c, d = sorted((t, 1.1*t))
            board(wood, (a, c, 0), (b, d, .2), 2, mul(PINE, .78), skip="-z +z")
            corner = [(s*x, t*y) for x, y in ((1.113, 1.113), (.613, 1.113), (1.113, .613))]
            plank(wood, corner[::s*t], .2, .23, mul(SEAT, .97 + s*t*.055))
            plank(shadow, corner[::s*t], .2, .23, SEAT)
        for end in (False, True):
            lo, hi = ((a, -1), (b, 1)) if end else ((-1, a), (1, b))
            skip = "-y +y" if end else "-x +x"
            extent = 1 if end else 1.1
            start, stop = ((a, -extent), (b, extent)) if end else ((-extent, a), (extent, b))
            board(shadow, (*start, 0), (*stop, .2), int(end), PINE, skip="-z")
            for h, top, tone in ((0, .098, .85), (.102, .2, 1.03)):
                board(wood, (*lo, h), (*hi, top), int(end), mul(PINE, tone + .06*s),
                      top=SEAT, skip=skip + (" -z" if h == 0 else ""))
                for t in (-1, 1):
                    elevation(wood, s, 1.101, [(t*.957+x, h+.05+z, 0) for x, z in
                              [(-.01, 0), (0, .01), (.01, 0), (0, -.01)]], IRON, end=end)
    plank(wood, [(-.815, .903), (.815, .903), (.61, 1.113), (-.61, 1.113)],
          .2, .23, SEAT)


def pail(metal, shadow):
    edge = linear("#d6dcd9")
    turn(metal, [(0, 81, 8, ZINC), (177, 110, 10, ZINC), (191, 116, 10, edge),
                 (191, 105, 10, edge), (9, 76, 6, mul(ZINC, .66))],
         mul(ZINC, .86), sharp=(1, 2, 3))
    # The wire has fallen back against the upper side of the pail.
    path = [Vector((x, y, z)) for x, y, z in
            [(-.107, 0, .157), (-.116, .072, .095), (-.052, .108, .043),
             (.052, .108, .043), (.116, .072, .095), (.107, 0, .157)]]
    _kit.paint(metal, IRON, tube(metal, path, .005, 3, hint=UP))
    _kit.paint(metal, SEAT, tube(metal, path[2:4], .012, 4, True, True))
    base = Vector((-.06, -.36, 0))
    axis = Vector((1, -.32, .18)).normalized()
    rotation = axis.to_track_quat('Z', 'Y')
    for v in metal.verts:
        v.co = rotation @ v.co
    base.z = -min(v.co.z for v in metal.verts)
    for v in metal.verts:
        v.co += base
    tube(shadow, [base, base + axis*.19], [.078, .108], 6, True, True, hint=UP)


def castle(sand, detail, shadow):
    for x, y, r, h in [(-.112, .047, .143, .233), (.041, .227, .117, .173),
                       (.115, -.008, .112, .151)]:
        center = Vector((x, y, 0))
        profile = [(r, 0), (r*.72, h)]
        sides = turned(sand, profile, 8, [SAND], center)
        _kit.paint(sand, mul(SAND, 1.11), [sand.faces.new([f.verts[3] for f in sides])])
        turned(shadow, profile, 5, [], center, closed=True)
    twig = [Vector(p) for p in [(-.112, .047, .228), (-.103, .064, .328), (-.119, .068, .414)]]
    _kit.paint(detail, mul(PINE, .54), tube(detail, twig, .006, 3,
               hint=Vector((1, 0, 0)), cap_end=True))
    strip(detail, [twig[1], twig[2], twig[2]+Vector((-.026, .13, -.057))],
          [linear("#728eaa")] * 3)


def spade(bm):
    origin = Vector((.342, -.196, .015))
    along = Vector((-.27, 1, 0)).normalized()
    across = along.cross(UP)
    blade = [(-.064, .14), (-.064, .028), (-.042, 0), (.042, 0), (.064, .028), (.064, .14)]
    outline = [(origin + across*x + along*y)[:2] for x, y in blade]
    plank(bm, outline, 0, .017, linear("#8a9fac"))
    grip = origin + along*.526
    _kit.paint(bm, mul(PINE, .71), tube(bm, [origin + along*.091, grip], .014, 5, True))
    _kit.paint(bm, mul(PINE, .79), tube(bm, [grip - across*.065, grip + across*.065],
               .015, 5, True, True))


def build():
    wood, metal, sand, detail, shadow = (_kit.new_bmesh() for _ in range(5))
    surround(wood, shadow)
    pail(metal, shadow)
    castle(sand, detail, shadow)
    spade(detail)
    parts = [part(wood, "Scaffold boards"), part(metal, "Zinc pail", _kit.coat(.52), 52),
             part(sand, "Packed sand", _kit.coat(.03), 57),
             part(detail, "Spade and twig", _kit.coat(.13))]
    parts[0].object.visible_shadow = False
    return _kit.Model("sandbox", SIZE, 420, parts, shadow, .018, cull=False)
