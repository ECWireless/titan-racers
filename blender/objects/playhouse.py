"""A sage board-and-batten playhouse. The door faces west (-X)."""

from math import pi, radians, tan
from random import Random

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP, radial
from ._hall import elevation, part
from ._kit import linear, mul
from ._shapes import loft
from ._square import facet
from ._veg import blade

SIZE = (1.86, 2.2, 2.2)
PITCH = tan(radians(35))
RIDGE = 2.16
SAGE = linear("#a4b49b")
BATTEN = linear("#94a48e")
DOOR = linear("#83967d")
TRIM = linear("#e9e0c9")
CEDAR = linear("#a49488")
DARK = linear("#364043")
LATCH = linear("#bba78c")
WEST = Vector((-1, 0, 0))


def shell(wood):
    # Closed east wall against the fence. A low sill keeps the end
    # grain of the siding clear of the wet grass.
    board(wood, (-.85, -1, 0), (.85, 1, .094), 1, BATTEN, skip="+z -z")
    board(wood, (.82, -1, .094), (.85, 1, 1.519), 2, SAGE, skip="-z +z +y -y -x")
    for s in (-1, 1):
        for i in range(6):
            a = -.85 + i * (1.7 / 6)
            b = a + (1.7 / 6)
            elevation(wood, s, 1, [(a, .094, 0), (b, .094, 0), (b, 2.11-abs(b)*PITCH, 0),
                      (a, 2.11-abs(a)*PITCH, 0)], mul(SAGE, (.93, .88, 1, 1.04)[i % 4]), True)
            if i:
                y = s*1.008
                board(wood, (a-.02, y-.008, .094), (a+.02, y+.008, 2.106-abs(a)*PITCH),
                      2, BATTEN, skip="-z +z " + ("-y" if s > 0 else "+y"))
        for t in (-1, 1):
            x, y = t*.831, s*.982
            board(wood, (x-.034, y-.034, .073), (x+.034, y+.034, 1.512),
                  2, TRIM, skip="+z " + ("-y" if s > 0 else "+y") + (" -x" if t > 0 else " +x"))

    # The closed door sits over dark sheathing inside the opening.
    for i in range(10):
        a = -1 + i*.2
        low = 1.12 if 1 <= i <= 3 else .094
        elevation(wood, -1, .85, [(a, low, 0), (a+.2, low, 0),
                  (a+.2, 1.517, 0), (a, 1.517, 0)], mul(SAGE, (1.03, .9, .96)[i % 3]), True, True)
        if i > 4:
            board(wood, (-.864, a-.02, .094), (-.85, a+.02, 1.512),
                  2, BATTEN, skip="+x +z -z")
    board(wood, (-.841, -.806, .094), (-.84, -.19, 1.128), 2,
          DARK, skip="+x +y -y +z -z")


def roof(wood, shadow):
    rng = Random(808)
    for s in (-1, 1):
        # Six lapped courses. Each butt stands proud of the shingle
        # below it, with staggered joints across the pitch.
        for i in range(6):
            a, b = i*.155, (i+1)*.155
            high, low = RIDGE - a*PITCH - .019, RIDGE - b*PITCH
            count = 6 if s < 0 else 1
            cuts = [-1.08] + [-1.08 + 2.16*j/count + (.115 if i % 2 else 0) +
                              rng.uniform(-.037, .037) for j in range(1, count)] + [1.08]
            for u, v in zip(cuts, cuts[1:]):
                pts = [(s*a, u, high), (s*b, u, low), (s*b, v, low), (s*a, v, high)]
                face(wood, pts, [(x*1.22, y) for x, y, _ in pts],
                     mul(CEDAR, rng.uniform(.76, 1.14)), UP)
            fall = .019 if i < 5 else .06
            elevation(wood, s, b, [(-1.072, low, 0), (1.072, low, 0),
                      (1.072, low-fall, 0), (-1.072, low-fall, 0)], mul(CEDAR, .68), end=True)
        section = [(0, 2.10), (s*.93, 2.10-.93*PITCH)]
        pts = [(x, y, z) for y, line in ((-1.08, section), (1.08, section[::-1])) for x, z in line]
        face(wood, pts, [(y, x) for x, y, _ in pts], LATCH, -UP)
        for y in (-1.086, 1.086):
            # Plumb cuts at the ridge and the exposed end of the bargeboard.
            ends = [[(x, y+v, h-abs(x)*PITCH) for v, h in
                    ((-.014, 2.04), (.014, 2.04), (.014, RIDGE), (-.014, RIDGE))][::s]
                    for x in (0, s*.93)]
            trim = loft(wood, ends, lambda i, j: (1.135*i, .06*j), cap_end=True)
            _kit.paint(wood, TRIM, trim)
        # The shadow uses a convex prism for each half of the roof.
        slope = [(0, 2.1), (0, RIDGE), (s*.93, RIDGE-.93*PITCH), (s*.93, 2.1-.93*PITCH)]
        loft(shadow, [[(x, y, z) for x, z in slope[::s]] for y in (-1.1, 1.1)],
             lambda i, j: (0, 0), True, True)
    board(wood, (-.046, -1.099, 2.1), (.046, 1.099, 2.175), 1, mul(CEDAR, .83), skip="-z")


def door(wood, hardware):
    def panel(points, color):
        elevation(wood, -1, .857, [(y, z, 0) for y, z in points], color, True, True)

    # Five boards. Saw half of the heart out of each side of the center
    # plank, leaving the inside edges of the cut visible against the dark.
    center = -.5
    for s in (-1, 1):
        for i in range(2):
            a = center + s*(.1 + .088*i)
            b = a + s*.087
            panel([(a, .02), (b, .02), (b, 1.12), (a, 1.12)], mul(DOOR, 1+.07*s-.09*i))
        edge = center+s*.098
        arc = [(center+s*u, z) for u, z in
               [(0, .73), (.078, .818), (.083, .86), (.061, .889), (.029, .891), (0, .863)]]
        panel([(center, .02), (edge, .02), (edge, 1.12), (center, 1.12), *arc[::-1]], DOOR)
        for a, b in zip(arc, arc[1:]):
            pts = [(x, *p) for x, p in ((-.857, a), (-.857, b), (-.84, b), (-.84, a))]
            face(wood, pts, [(x, z) for x, _, z in pts], LATCH,
                 Vector((0, -s*(b[1]-a[1]), s*(b[0]-a[0]))))
        y = center + s*.309
        board(wood, (-.869, y-.032, 0), (-.848, y+.032, 1.12), 2, TRIM, skip="+x +z -z")
    board(wood, (-.875, -.854, 1.12), (-.845, -.146, 1.19), 1, TRIM, skip="+x")
    for h in (.178, 1.006):
        board(wood, (-.869, -.774, h-.044), (-.857, -.226, h+.044), 1, BATTEN, skip="+x")
        pts = [(-.19, h-.023), (-.43, h-.012), (-.453, h), (-.43, h+.012), (-.19, h+.023)]
        face(hardware, [(-.87, y, z) for y, z in pts], pts, DARK, WEST)
    board(wood, (-.898, -.818, .49), (-.857, -.593, .53), 1, LATCH, skip="+x")
    board(wood, (-.908, -.831, .469), (-.871, -.797, .564), 2, DOOR, skip="+x")
    pts = [(-.673, .51), (-.66, .523), (-.647, .51), (-.66, .497)]
    face(hardware, [(-.899, y, z) for y, z in pts], pts, DARK, WEST)


def window(wood, glass, s, west=False):
    mid, h, r = (.409, .896, .295) if west else (0, 1.235, .218)
    wall = .85 if west else 1
    depth = wall+.027
    elevation(glass, s, wall+.018, [(mid-r, h-r, 0), (mid+r, h-r, 0),
              (mid+r, h+r, 0), (mid-r, h+r, 0)], linear("#465866"), end=west)
    for vert in (True, False):
        for i in (-1, 0, 1):
            if not west and not vert and i == 0:
                continue
            w = .026 if i else .014
            reach = r if vert else r+.031
            a, b = i*r-w, i*r+w
            u, v = sorted([s*wall, s*(depth + (0 if vert else .002))])
            left, right, lo, hi = (a, b, -reach, reach) if vert else (-reach, reach, a, b)
            start, stop = (mid+left, u, h+lo), (mid+right, v, h+hi)
            skip = ("+x" if west else "-y" if s > 0 else "+y")
            if vert:
                skip += " +z -z"
            if not west and i == 0:
                skip += " -x +x"
            if west:
                start, stop = (u, mid+left, h+lo), (v, mid+right, h+hi)
            board(wood, start, stop, 2 if vert else int(west), TRIM, skip=skip)


def geraniums(wood, leaves, flowers, soil):
    board(wood, (-.927, .072, .422), (-.85, .746, .535), 1, DOOR, skip="+x +z")
    board(wood, (-.93, .063, .535), (-.912, .755, .56), 1, TRIM, skip="+x -z")
    points = [(-.914, .075), (-.859, .075), (-.859, .744), (-.914, .744)]
    for a, b in zip(points, points[1:] + points[:1]):
        pts = [(*a, .534), (*b, .534), (-.886, .38, .55)]
        face(soil, pts, [p[:2] for p in pts], linear("#625b53"), UP)
    green = linear("#8fb596")
    # Stagger the upper leaves in depth. The two low ones curl around
    # the ends of the projecting lip, close against the front board.
    growth = ((-.38, .128), (-.18, .117), (-.24, .138), (.45, .119),
              (-.08, .127), (-.22, .135), (.31, .137), (.48, .106))
    for i, (lean, length) in enumerate(growth):
        root = Vector((-.899 - .015*(i % 2), .122 + i*.082, .549))
        leaf(leaves, root, lean, length, mul(green, (.69, 1.22, .97)[i % 3]), front=i % 2)
    leaf(leaves, Vector((-.928, .053, .583)), 2.78, .092, green, hanging=True)
    leaf(leaves, Vector((-.928, .764, .576)), -2.88, .11, mul(green, .84), hanging=True)

    for i, (y, h, lean) in enumerate(((.137, .694, -.031), (.239, .776, .023),
                                      (.368, .732, -.018), (.501, .764, -.034),
                                      (.652, .705, .036))):
        root = Vector((-.898, y-lean, .54))
        head = Vector((-.883, y, h))
        edge = Vector((0, .004, 0))
        facet(leaves, [root+edge, root-edge, head-edge, head+edge],
              [mul(green, .45), green, green, mul(green, .63)])
        color = linear("#f69a91" if i == 3 else "#ea5a52")
        umbel(flowers, head + WEST*.009, color, i)


def leaf(leaves, root, lean, length, color, *, front=False, hanging=False):
    # A dark zone just inside the scalloped margin, folded down the rib.
    d = radial(lean)
    axis = Vector((0, d.y, d.x)) * length
    side = Vector((0, -d.x, d.y)) * length
    depth = WEST * (.0016 if hanging else .014)
    # Reserve the smaller lobes for leaves nearest the viewer.
    if front:
        rim = ((.18, .44, .12), (.33, .40, .53), (.54, .59, .2),
               (.66, .41, .6), (.88, .39, .22))
    elif hanging:
        rim = ((.2, .47, .12), (.41, .4, .54), (.62, .57, .16), (.79, .25, .68))
    else:
        rim = ((.20, .45, -.2), (.55, .6, .25), (.88, .38, .16))
    wings = [[root + axis*t + side*w*s + depth*k for t, w, k in rim] for s in (1, -1)]
    shades = [.38] + [1.31 - .83*k for _, _, k in rim] + [1.14]
    blade(leaves, root, root+axis+depth, wings, [mul(color, k) for k in shades], fold=True)


def umbel(flowers, head, color, phase):
    # Eight outward-facing florets and a second, higher ring of four.
    # The front of the dome faces the light, away from the glazing.
    rng = Random(93 + phase)
    for count, radius, depth, slope in ((8, .035, .007, .82), (4, .015, .026, .31)):
        for j in range(count):
            d = radial(2*pi*j/count + phase*.53 + rng.uniform(-.09, .09))
            out = Vector((0, d.x, d.y))
            center = head + out*radius + WEST*depth
            across = WEST.cross(out) * rng.uniform(.019, .022)
            along = (out - WEST*slope).normalized() * rng.uniform(.020, .023)
            points = [center + along*a + across*b for a, b in
                      ((-1, -.64), (.83, -.96), (1, .55), (-.76, 1))]
            tint = mul(color, rng.uniform(.79, 1.04))
            facet(flowers, points, [mul(tint, k) for k in (.78, 1.04, 1.02, .91)])


def florets(flowers):
    # Round each little corolla independently, without a fan of triangles.
    blooms = part(flowers, "Geraniums", _kit.coat(.11), True)
    mesh = blooms.object.data
    normals = []
    for f in mesh.polygons:
        for i in f.vertices:
            rim = mesh.vertices[i].co - f.center
            normals.append((f.normal + rim*48).normalized())
    mesh.normals_split_custom_set_from_vertices(normals)
    return blooms


def build():
    wood, hardware, glass, leaves, flowers, soil, shadow = (_kit.new_bmesh() for _ in range(7))
    shell(wood)
    roof(wood, shadow)
    door(wood, hardware)
    window(wood, glass, -1, True)
    for s in (-1, 1):
        window(wood, glass, s)
    geraniums(wood, leaves, flowers, soil)
    outline = [(-.85, 0), (-.85, 1.51), (0, 2.105), (.85, 1.51), (.85, 0)]
    loft(shadow, [[(x, y, z) for x, z in outline] for y in (-1, 1)],
         lambda i, j: (0, 0), True, True)
    parts = [part(wood, "Painted boards and shingles"), part(hardware, "Hinges", _kit.coat(.23)),
             part(glass, "Glazing", _kit.coat(.87)), part(leaves, "Leaves", _kit.coat(.16), 66),
             florets(flowers), part(soil, "Compost", _kit.soil())]
    for p in parts:
        p.object.visible_shadow = False
    return _kit.Model("playhouse", SIZE, 800, parts, shadow, .014, cull=False)
