"""Square painted iron lantern. The game supplies the glowing pane."""

from ._river_landing import lantern


def build():
    return lantern(low=False)
