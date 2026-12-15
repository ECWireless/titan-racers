"""Roof fittings. Blender Z is up, and the low edge of the panels faces -Y."""

from mathutils import Vector

from . import _kit
from ._hall import part
from ._kit import linear, mul
from ._square import facet

ZINC = linear("#a4aead")
EDGE = linear("#c7cdc6")
IRON = linear("#46525a")
TAR = linear("#50555c")
# KIT_MINERAL_CODE, as used for the workshop's capping and roof.
STUCCO = _kit.Finish("mineral", 1)
PITCH = _kit.Finish("mineral", 3)
FELT = _kit.Finish("mineral", 5)


def panel(bm, points, color, vertical=False):
    """One flat surface, with grain along the first edge or the upright."""
    face = facet(bm, points, [color] * len(points))
    uv, _ = _kit.layers(bm)
    start = Vector(points[0])
    u = (Vector(points[1]) - start).normalized()
    v = (Vector(points[-1]) - start).normalized()
    if vertical:
        u, v = v, u
    for loop in face.loops:
        offset = loop.vert.co - start
        loop[uv].uv = (offset.dot(u), offset.dot(v))
    return face


def box(bm, x, y, z, color, faces="frbltu", vertical=False):
    """Axis intervals and exposed faces in order around the box, top and under."""
    a, b = x
    c, d = y
    low, high = z
    rim = [(a, c), (b, c), (b, d), (a, d)]
    for i, side in enumerate("frbl"):
        if side in faces:
            p, q = rim[i], rim[(i + 1) % 4]
            panel(bm, [(*p, low), (*q, low), (*q, high), (*p, high)], color, vertical)
    if "t" in faces:
        panel(bm, [(*p, high) for p in rim], color)
    if "u" in faces:
        panel(bm, [(*p, low) for p in reversed(rim)], color)


BED_LENGTH = 5.2
BED_WIDTH = 2.6
BAY = 1.3
RIM = 0.18
PINE = linear("#c8a576")
POST = linear("#b2936a")


def bed_frame(fasteners, shadow, filled):
    """Both roof beds use two courses of 200 mm boards behind square stakes.
    The cap covers every end cut. Board faces step back 18 mm from the posts."""
    wood, inside = _kit.new_bmesh(), _kit.new_bmesh()
    lip = _kit.new_bmesh() if filled else wood
    x, y = BED_LENGTH / 2, BED_WIDTH / 2
    box(shadow, (-x, x), (-y, y), (0, 0.45), PINE, "frblt")
    for j, (reach, half, count) in enumerate(((y, x, 4), (x, y, 2))):
        for side in (-1, 1):
            def at(u, inset, z):
                v = side * (reach - inset)
                return (v, u, z) if j else (u, v, z)

            def face(points, color, mesh=wood):
                if (side == 1) != bool(j):
                    points = [points[1], points[0], points[3], points[2]]
                return panel(mesh, [at(*p) for p in points], color)

            end = half - 0.060
            # The joint and the shadow of the overhang have their own narrow
            # faces so their darkness never interpolates across a board.
            stock = 0.041 * side + j * 0.05
            for z0, z1, tone in ((0, 0.197, 0.87), (0.197, 0.203, 0.29),
                                 (0.203, 0.391, 1.04), (0.391, 0.4, 0.46)):
                color = mul(PINE, tone + stock)
                # A short length of paler stock meets the long one behind a post.
                spans = [(-end, end, color)]
                if not j and side == -1 and z0 == 0.203:
                    spans = [(-end, BAY, color), (BAY, end, mul(color, 1.24))]
                for a, b, tint in spans:
                    face([(a, 0.018, z0), (b, 0.018, z0), (b, 0.018, z1), (a, 0.018, z1)], tint)
            # Let the timber finish draw the inside joint on a single panel.
            low = 0.2 if filled else 0
            face([(end, 0.066, low), (-end, 0.066, low), (-end, 0.066, 0.4), (end, 0.066, 0.4)],
                 mul(PINE, 0.84 + stock), inside)

            # A stake at a corner belongs to both runs.
            for n in range(count + 1):
                u = max(-end, min(end, n * BAY - half))
                if not j or n == 1:
                    a, b, _ = at(u, 0.060, 0)
                    box(wood, (a - 0.056, a + 0.056), (b - 0.056, b + 0.056),
                        (0, 0.4), mul(POST, 0.96 + 0.05 * ((n + side) % 4)), "frbl", True)
                # Square washers at the tie height, nearly flush with the post.
                face([(u - 0.016, 0, 0.29), (u + 0.016, 0, 0.29),
                      (u + 0.016, 0, 0.322), (u - 0.016, 0, 0.322)], IRON, fasteners)

            extent = half - (RIM if j else 0)
            cap = mul(PINE, 1.15 + j * 0.12 + side * 0.07)
            # Only the inner lip casts onto the crops. Baking the full width
            # over the buried ends of the soil ridges darkens entire rows.
            def strip(a, b, mesh=wood, start=-extent, stop=extent):
                f = face([(start, *a), (stop, *a), (stop, *b), (start, *b)], cap, mesh)
                # Carry the same grain across the cuts in the top and lip.
                uv, _ = _kit.layers(mesh)
                for loop in f.loops:
                    p = loop.vert.co
                    loop[uv].uv = (p[j], reach - side * p[1 - j] if a[1] == b[1] else p.z)

            strip((0, 0.4), (0, 0.45))
            strip((RIM, 0.4), (0, 0.4))
            if filled:
                strip((0, 0.45), (RIM / 2, 0.45))
                strip((RIM / 2, 0.45), (RIM, 0.45), lip)
            else:
                strip((0, 0.45), (RIM, 0.45))
            # Confine the shade of the two returns to the corners.
            ends = [-extent, extent]
            if j and filled:
                ends = [-extent, -extent + RIM, extent - RIM, extent]
            for a, b in zip(ends, ends[1:]):
                strip((RIM, 0.45), (RIM, 0.4), lip, a, b)
            if not j:
                box(wood, (-x, x), sorted((side * y, side * (y - RIM))),
                    (0.4, 0.45), mul(cap, 0.68), "lr")

    # Board ends, ties and lining run into the posts. Keep the frame out of
    # Cycles' shadow rays or these buried corners blacken entire spans.
    frame = [part(wood, "bed"), part(inside, "inside boards", _kit.timber(0.2))]
    for piece in frame:
        piece.object.visible_shadow = False
    if filled:
        frame.append(part(lip, "inside lip"))
    return frame
