"""A fine plaid of slate and cream with narrow madder lines."""

from ._kit import mix, mul
from ._living import CREAM, MADDER, SLATE, weave

SIZE = (3.4, 0.012, 3.0)


def plaid(a, b, band, border):
    ink = mul(SLATE, 0.62)
    mist = mix(SLATE, CREAM, 0.23)
    wool = mul(CREAM, 0.76)
    for inset, color in [(0.049, ink), (0.065, CREAM), (0.114, SLATE),
                         (0.137, MADDER), (0.15, CREAM)]:
        border(inset, color)
    x, y = a - 0.15, b - 0.15

    # Mirror the same repeat from both ends, with an extra light band
    # across the longer span. Only the broad bands blend at crossings.
    repeat = [(0.24, SLATE), (0.15, wool), (0.024, MADDER), (0.23, mist),
              (0.19, SLATE), (0.014, CREAM), (0.16, mist), (0.22, wool),
              (0.022, MADDER)]
    warp = repeat + [(0.142, mist), (0.18, SLATE), (0.142, mist)] + repeat[::-1]
    weft = repeat + [(0.2, SLATE)] + repeat[::-1]
    v = -y
    for depth, cross in weft:
        if cross in (MADDER, CREAM):
            band(-x, v, 2 * x, depth, cross)
        else:
            u = -x
            for width, thread in warp:
                color = thread if thread in (MADDER, CREAM) else mix(thread, cross, 0.48)
                band(u, v, width, depth, color)
                u += width
        v += depth


def build():
    return weave("rug-living", SIZE, 700, 41, plaid)
