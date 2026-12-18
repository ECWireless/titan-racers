"""A cast baluster with a shallow saucer and a rolled lip."""

from math import tau

from . import _kit
from ._garden import UP, radial
from ._kit import linear, mul
from ._square import turned

SIZE = (0.66, 0.82, 0.66)
STONE = linear("#bab4a6")
SIDES = 12
WATER = 0.801


def build():
    stone, pool, shadow = (_kit.new_bmesh() for _ in range(3))
    # Even at the middle of a flat the waist stays within 2 cm of the post.
    profile = [(0.178, 0), (0.178, 0.053), (0.147, 0.087),
               (0.176, 0.212), (0.172, 0.292),
               (0.146, 0.535), (0.177, 0.577), (0.158, 0.68),
               (0.275, 0.719), (0.33, 0.782), (0.325, 0.82),
               (0.293, 0.82), (0.283, WATER)]
    tones = (0.81, 1.08, 0.97, 1, 1.03, 0.86, 0.96, 0.86, 1, 1.02, 1.17, 0.78)
    turned(stone, profile, SIDES, [mul(STONE, k) for k in tones])
    rim = [pool.verts.new(radial(tau * i / SIDES) * 0.283 + UP * WATER) for i in range(SIDES)]
    _kit.paint(pool, linear("#304b51"), [pool.faces.new(rim)])
    turned(shadow, [(0.164, 0), (0.16, 0.66), (0.33, 0.82)], 8, [], closed=True)
    parts = [_kit.Part(_kit.to_object(stone, "cast stone", 42), _kit.concrete()),
             _kit.Part(_kit.to_object(pool, "water"), _kit.coat(0.93))]
    return _kit.Model("birdbath", SIZE, 320, parts, shadow, 0.055, cull=False)
