"""An old gatepost. The pins face game -X, the latch staple +X."""

from mathutils import Vector

from . import _kit
from ._back_road_gate import IRON, RUST, WORN
from ._crates import board, face
from ._hall import part
from ._kit import linear, mul
from ._river_landing import square
from ._shapes import tube
from ._square import facet

SIZE = (0.16, 1.40, 0.16)
ASH = linear("#bcb7aa")
LEAD = linear("#787e82")


def build():
    wood, metal, shadow = (_kit.new_bmesh() for _ in range(3))
    # Set the sawn faces in from the lead drip edge, leaving 20 mm for the pins.
    for bm in (wood, shadow):
        board(bm, (-0.06, -0.06, 0), (0.06, 0.06, 1.32), 2, ASH, skip="-z +z")
    for side in (-1, 1):
        # Long streaks of latewood on the exposed faces.
        for x, start, end, tone in [(-0.058, 0, 1.26, 1.23), (-0.028, 0.12, 0.78, 0.78),
                                    (0.024, 0.56, 1.3, 0.86), (0.051, 0.02, 1.31, 1.2)]:
            uv = [(start, x), (start + 0.09, x+0.007), (end, x+0.003)]
            face(wood, [(u, side*0.061, h) for h, u in uv], uv, mul(ASH, tone),
                 Vector((0, side, 0)))
    board(metal, (-0.08, -0.08, 1.32), (0.08, 0.08, 1.34), 2, LEAD, skip="+z")
    corners = square(0.16, 1.34)
    for i, p in enumerate(corners):
        facet(metal, [corners[i-1], p, (0, 0, 1.4)], [LEAD]*3)

    for h in (0.29, 1.05):
        facet(metal, [(-0.061, y, h+d) for y, d in [(-0.036, -0.06), (-0.036, 0.068),
                                                 (0.036, 0.068), (0.036, -0.06)]], [RUST]*4)
        board(metal, (-0.08, -0.013, h-0.01), (-0.06, 0.013, h+0.01), 0, IRON, skip="+x")
        path = [Vector((-0.073, 0, h+d)) for d in (0.01, 0.072)]
        _kit.paint(metal, RUST, tube(metal, path, 0.007, 5, cap_end=True))
    path = [Vector((x, 0, h)) for x, h in
            [(0.06, 0.84), (0.075, 0.84), (0.075, 0.917), (0.06, 0.917)]]
    staple = tube(metal, path, 0.005, 3, hint=Vector((0, 1, 0)))
    _kit.paint(metal, IRON, staple)
    _kit.paint(metal, WORN, staple[3:6])
    return _kit.Model("gateway-post", SIZE, 100,
                      [part(wood, "Silver ash"), part(metal, "Lead and iron", _kit.coat(0.24))],
                      shadow, 0.012, cull=False)
