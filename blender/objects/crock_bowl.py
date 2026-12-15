"""Deep blue serving bowl with a biscuit foot and a white well."""

from . import _kit
from ._crockery import CLAY, MILK, turn, ware

SIZE = (0.26, 0.10, 0.26)
BLUE = _kit.linear("#405e80")


def build():
    bm = _kit.new_bmesh()
    turn(bm, [(5, 46, 7, MILK), (0, 58, 8, CLAY), (10, 59, 8, CLAY),
              (42, 105, 12, BLUE), (100, 130, 12, BLUE), (100, 124, 12, MILK),
              (21, 66, 8, MILK)], MILK, sharp=(1, 2, 4, 5))
    return ware("crock-bowl", SIZE, 130, bm, 125, 96)
