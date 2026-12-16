"""Small heads scattered through the short grass, thickest in the middle.

They lie almost flat, within 1.5 cm of the ground, so that a kart's floor
passes over them.
"""

from math import cos, radians, sin, tau
from random import Random

from . import _kit
from ._garden import UP, radial
from ._kit import linear
from ._square import facet

SIZE = (2, 0.1, 2)
BUTTER = linear("#f5d855")
WHITE = linear("#fffbed")


def build():
    petals, shadow = _kit.new_bmesh(), _kit.new_bmesh()
    rng = Random(674)
    centers = []
    for i in range(30):
        while True:
            p = radial(rng.random() * tau) * (0.97 * rng.random() ** 0.92)
            if all((p - q).length > 0.067 for q in centers):
                break
        centers.append(p)
        center = p + UP * rng.uniform(0.008, 0.013)
        buttercup = i % 4 == 1
        count, radius = (5, 0.016) if buttercup else (7, rng.uniform(0.017, 0.02))
        tilt = radians(rng.uniform(1, 6))
        u = radial(rng.random() * tau)
        v = UP.cross(u) * cos(tilt) + UP * sin(tilt)
        edge = BUTTER if buttercup else WHITE
        ring = [center + radius * (u * cos(a) + v * sin(a))
                for a in (tau * j / count for j in range(count))]
        for j, tip in enumerate(ring):
            facet(petals, [center, ring[j - 1], tip], [BUTTER, edge, edge])
        facet(shadow, ring[::2][:3], [edge] * 3)
    part = _kit.Part(_kit.to_object(petals, "lawn flowers", False), _kit.coat(0.06))
    return _kit.Model("daisy-drift", SIZE, 200, [part], shadow, 0.02, ground=False, cull=False)
