"""A left walking boot with a stitched toe and padded ankle."""

from ._footwear import lace_up


def build():
    return lace_up("walking-boot", 160, 340)
