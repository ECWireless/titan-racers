"""One post and a bay of pickets. The yard is to the south (-Y)."""

from mathutils import Vector

from . import _kit
from ._crates import board, face
from ._garden import UP
from ._hall import part
from ._kit import linear, mix, mul

SIZE = (2.4, 1, .1)
COUNT, WIDTH = 19, .07
GAP = (SIZE[0] - .1 - COUNT * WIDTH) / (COUNT + 1)
WHITE = linear("#f7f8fb")
NEW = linear("#ffffff")
FOOT = linear("#c8d4ca")
BARE = linear("#bcbdb7")
FRONT, BACK = -.05, -.026


def build():
    wood, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    for bm in (wood, shadow):
        board(bm, (-1.2, -.05, 0), (-1.1, .05, .94), 2, WHITE, skip="-z +z")
        corners = [(-1.2, -.05), (-1.1, -.05), (-1.1, .05), (-1.2, .05)]
        for a, b in zip(corners, corners[1:] + corners[:1]):
            face(bm, [(*a, .94), (*b, .94), (-1.15, 0, 1)], [a, b, (-1.15, 0)], WHITE, UP)
        for h in (.19, .64):
            board(bm, (-1.1, BACK, h), (1.2, .038, h + .085), 0,
                  mul(WHITE, .86), skip="-x +x")

    _, tint = _kit.layers(wood)
    for i in range(COUNT):
        a = -1.1 + GAP + i * (WIDTH + GAP)
        b = a + WIDTH
        shoulder = .837 + .003 * (i % 4)
        peak = ((a+b)/2, -.038, .9)
        paint = NEW if i == 7 else mul(WHITE, (1, .96, .99, .94, .97)[i % 5])
        # Both faces meet at the tip of the bevel. No bottom faces are
        # visible from the lawn. Keep the gaps in the shadow as well.
        for y, s in ((FRONT, -1), (BACK, 1)):
            panel = [(a, y, .05), (b, y, .05), (b, y, shoulder), (a, y, shoulder)]
            for bm in (wood, shadow):
                panels = [panel, [*panel[2:], peak]]
                if bm is wood and y == FRONT and i in (1, 5, 12):
                    # Split the paint at the chip, keeping the entire
                    # face flush with the yard side of the fence.
                    h = .09 + .055 * (i % 3)
                    chip = [(a, y, h+.117), (a+.027, y, h+.033), (a, y, h)]
                    face(wood, chip, [(z, x) for x, _, z in chip], BARE, Vector((0, s, 0)))
                    panels[0] = panel + chip
                for pts in panels:
                    face(bm, pts, [(z, x) for x, _, z in pts], paint, Vector((0, s, 0)))
        for x, s in ((a, -1), (b, 1)):
            pts = [(x, FRONT, .05), (x, BACK, .05), (x, BACK, shoulder), (x, FRONT, shoulder)]
            face(wood, pts, [(z, y) for _, y, z in pts], paint, Vector((s, 0, 0)))
            face(wood, [*pts[2:], peak], [(x, BACK), (x, FRONT), peak[:2]], paint, UP)
    for v in wood.verts:
        if v.co.z < .1:
            for loop in v.link_loops:
                color = loop[tint][:3]
                loop[tint] = (*mix(color, FOOT, .21 if color == NEW else .84), 1)
    painted = part(wood, "Whitewashed pales", _kit.coat(.22))
    painted.object.visible_shadow = False
    return _kit.Model("picket-run", SIZE, 270, [painted], shadow, .012, cull=False)
