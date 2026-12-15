"""The common pump. Blender +Y points back toward the handle."""

from mathutils import Vector

from . import _kit
from ._kit import linear, mul
from ._shapes import loft, tube
from ._square import turned
from .market_cross import box_uv, octagon

SIZE = (0.5, 1.4, 0.9)
AXIS = Vector((0, 0.25, 0))
IRON = linear("#303f41")
RIM = linear("#495757")
WORN = linear("#8b9390")
# The flared casting is square with clipped corners through the contact
# height. Above it the corners ease back farther into the round head.
BODY = [(0.148, 0.016, 0.29), (0.148, 0.016, 0.344),
        (0.133, 0.046, 0.43), (0.132, 0.051, 0.713), (0.145, 0.047, 0.733),
        (0.145, 0.047, 0.769), (0.132, 0.048, 1.102),
        (0.149, 0.046, 1.12), (0.149, 0.026, 1.182), (0.116, 0.05, 1.185),
        (0.094, 0.039, 1.202)]
SPOUT = [(0, 0.131, 0.92), (0, 0.077, 0.92), (0, 0.067, 0.897),
         (0, -0.133, 0.84), (0, -0.215, 0.802), (0, -0.25, 0.742),
         (0, -0.25, 0.691), (0, -0.25, 0.68), (0, -0.25, 0.655)]
LEVER = [(0, 0.193, 1.26), (0.04, 0.258, 1.294), (0.144, 0.317, 1.36),
         (0.198, 0.38, 1.32), (0.21, 0.412, 1.15), (0.207, 0.419, 0.984)]


def sections(profile):
    return [[AXIS + p for p in octagon(r, cut, z)] for r, cut, z in profile]


def build():
    base, iron, pin, shadow = (_kit.new_bmesh() for _ in range(4))
    foot = sections([(0.15, 0.012, 0), (0.15, 0.012, 0.276), (0.148, 0.016, 0.29)])
    faces = loft(base, foot, lambda i, j: (0, 0))
    _kit.paint(base, _kit.CONCRETE_GREY, faces)
    box_uv(base)
    casting = loft(iron, sections(BODY), lambda i, j: (0, 0), cap_end=True)
    _kit.paint(iron, IRON, casting)
    for band in (1, 3, 6, 8):
        _kit.paint(iron, RIM, casting[band * 8:band * 8 + 8])
    crown = turned(iron, [(0.047, 1.202), (0.047, 1.286), (0.024, 1.31)], 8,
                   [IRON, RIM], AXIS)
    cap = iron.faces.new([face.verts[3] for face in crown[-8:]])
    _kit.paint(iron, RIM, [cap])
    # The last two rings turn up inside the mouth. A dark disk closes
    # the bore well above the lip.
    path = [Vector(p) for p in SPOUT]
    radii = [0.089, 0.089, 0.068, 0.055, 0.052, 0.049, 0.047, 0.055, 0.055]
    outer = tube(iron, path, radii, 8, hint=Vector((1, 0, 0)))
    _kit.paint(iron, IRON, outer)
    _kit.paint(iron, RIM, outer[8:16] + outer[-16:])
    mouth = turned(iron, [(0.035, 0.716), (0.035, 0.655), (0.055, 0.655)], 8,
                   [mul(IRON, 0.37), WORN], Vector((0, -0.25, 0)))
    bore = iron.faces.new([face.verts[0] for face in reversed(mouth[:8])])
    _kit.paint(iron, linear("#111815"), [bore])
    lever = tube(iron, [Vector(p) for p in LEVER], [0.033, 0.028, 0.024, 0.024, 0.018, 0.018],
                 5, True, True, hint=Vector((1, 0, 0)))
    _kit.paint(iron, IRON, lever)
    # Polished grip and a through bolt with a new hex nut.
    grip = tube(pin, [Vector(p) for p in ((0.207, 0.419, 0.996), (0.202, 0.422, 0.958),
                                        (0.193, 0.417, 0.779), (0.19, 0.412, 0.754))],
                [0.014, 0.027, 0.025, 0.019], 5, True, True, hint=Vector((1, 0, 0)))
    _kit.paint(pin, WORN, grip)
    _kit.paint(pin, RIM, grip[:5] + grip[-11:])
    bolt = tube(pin, [Vector((x, 0.24, 1.284)) for x in (-0.065, 0.071)],
                0.023, 6, True, True)
    _kit.paint(pin, linear("#b0b4aa"), bolt)
    loft(shadow, sections([BODY[0][:2] + (0,), BODY[-3]]), lambda i, j: (0, 0), True, True)
    for path, r in ((SPOUT[::4], 0.065), (LEVER[::2] + [(0.19, 0.412, 0.76)], 0.026)):
        tube(shadow, [Vector(p) for p in path], r, 4, True, True, hint=Vector((1, 0, 0)))
    parts = [_kit.Part(_kit.to_object(base, "plinth", False), _kit.concrete()),
             _kit.Part(_kit.to_object(iron, "casting", 54), _kit.coat(0.48)),
             _kit.Part(_kit.to_object(pin, "bright iron", 45), _kit.coat(0.7))]
    return _kit.Model("village-pump", SIZE, 520, parts, shadow, 0.12, cull=False)
