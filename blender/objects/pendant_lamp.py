"""Spun enamel reflector, on a short drop of rigid conduit, so it hangs above
the chase camera of a kart on a table. The opal bulb is off."""

from mathutils import Vector

from . import _kit, _shapes
from ._crockery import turn

SIZE = (0.42, 0.4, 0.42)
ENAMEL = _kit.linear("#2b393e")
WHITE = _kit.linear("#eae6d9")
OPAL = _kit.linear("#d3d4c9")
IRON = _kit.linear("#414548")


def build():
    shade, glass, shadow = (_kit.new_bmesh() for _ in range(3))
    # From the socket down the white lining, around the rolled edge, then
    # back up the bell, ferrule, conduit and ceiling rose.
    turn(shade, [(159, 46, 6, WHITE), (121, 144, 9, WHITE), (34, 206, 12, WHITE),
                 (34, 210, 12, ENAMEL), (45, 210, 12, ENAMEL), (135, 152, 9, ENAMEL),
                 (168, 48, 6, ENAMEL), (229, 39, 6, IRON), (237, 9, 4, IRON),
                 (350, 9, 4, IRON), (384, 65, 6, ENAMEL), (400, 65, 6, ENAMEL)],
         IRON, sharp=(2, 3, 4, 6, 7, 8, 9, 10))
    turn(glass, [(0, 14, 5, OPAL), (39, 45, 8, OPAL), (103, 23, 5, OPAL),
                 (162, 22, 4, WHITE)], OPAL)
    _shapes.tube(shadow, [Vector((0, 0, 0.034)), Vector((0, 0, 0.17))],
                 [0.21, 0.075], 4, True, True)
    parts = [_kit.Part(_kit.to_object(shade, "enamel and conduit"), _kit.coat(0.58)),
             _kit.Part(_kit.to_object(glass, "opal glass"), _kit.coat(0.77))]
    return _kit.Model("pendant-lamp", SIZE, 220, parts, shadow, 0.11, ground=False, cull=False)
