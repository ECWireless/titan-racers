"""Long blue ribs and short bands of madder across each end."""

from ._kit import mix, mul
from ._living import CREAM, MADDER, SLATE, weave

SIZE = (2.7, 0.012, 0.8)


def stripes(a, b, band, border):
    ink = mul(SLATE, 0.62)
    mist = mix(SLATE, CREAM, 0.23)
    border(0.03, ink)
    border(0.048, CREAM)
    border(0.08, SLATE)
    x, y = a - 0.08, b - 0.08
    for w, color in [(0.021, MADDER), (0.033, CREAM), (0.072, mist),
                     (0.014, CREAM), (0.038, ink), (0.019, MADDER), (0.012, CREAM)]:
        band(-x, -y, w, 2 * y, color)
        band(x - w, -y, w, 2 * y, color)
        x -= w
    for w, color in [(0.031, mist), (0.018, MADDER), (0.052, CREAM), (0.083, SLATE),
                     (0.013, CREAM), (0.034, ink), (0.021, MADDER), (0.017, CREAM)]:
        band(-x, -y, 2 * x, w, color)
        band(-x, y - w, 2 * x, w, color)
        y -= w
    band(-x, -y, 2 * x, 2 * y, mist)


def build():
    return weave("hall-runner", SIZE, 320, 30, stripes)
