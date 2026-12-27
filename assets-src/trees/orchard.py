"""What the fruit trees share: five-petalled flowers in clusters, and fruit hanging from the shoots."""

import math

import numpy as np

from boughs import SIDE, TOP, ahead, polygon


def flowers(drawing, rng, nodes, per, size, petal, blush, heart, stalk, chance=1.0, over=0.0):
    """Clusters of `per` flowers at the nodes. `petal` and `blush`: colours of open petals and of their edges and buds;
    `over`: how far above the rest of the drawing they lie."""
    heads = []
    for at, heading, side, _, _ in nodes:
        if rng.random() > chance:
            continue
        for _ in range(per):
            angle = heading + side * 0.8 + (rng.random() - 0.5) * 3.2
            heads.append((at, at + ahead(angle) * (0.022 + rng.random() * 0.062)))
    rng.shuffle(heads)
    for i, (at, centre) in enumerate(heads):
        radius, z = size * (0.82 + rng.random() * 0.36), over + 0.01 + 0.2 * i / len(heads)
        if abs(centre[0]) > SIDE - 0.02 or not 0.04 < centre[1] < TOP - 0.03:
            continue
        drawing.strip(at, centre, 0.0017, 0.0013, z, stalk)
        turn, squash, lean = rng.random() * 6.28, 0.6 + rng.random() * 0.4, rng.random() * 3.14
        light = (0.72 + 0.30 * i / len(heads)) * (0.84 + rng.random() * 0.26)
        share = rng.random() ** 2 * 0.7
        colour = (petal * (1 - share) + blush * share) * light

        def place(a, r):
            x, y = math.cos(a) * r, math.sin(a) * r * squash
            return centre + np.array([x * math.cos(lean) - y * math.sin(lean), x * math.sin(lean) + y * math.cos(lean)]) * radius

        for k in range(5):
            a, tone = turn + k * 1.2566, 0.9 + rng.random() * 0.2
            outline = [place(a, 0.05), place(a - 0.44, 0.52), place(a - 0.46, 0.84), place(a, 1.0), place(a + 0.46, 0.84), place(a + 0.44, 0.52)]
            polygon(drawing, outline, z + 0.0002 * k, [np.minimum(colour * tone * 0.86, 1)] + [np.minimum(colour * tone, 1)] * 5)
        polygon(drawing, [place(j * 1.2566, 0.22) for j in range(5)], z + 0.0015, [heart * light] * 5)


def fruit(drawing, rng, nodes, chance, outline, size, colour, stalk):
    """Fruit on short stalks that hang under the shoots; `outline` is one half, from the stalk (0) down to the foot (1).
    `colour(rng)`: its shaded and its sunny side."""
    for at, _, side, order, t in nodes:
        if not order or t < 0.15 or rng.random() > chance:
            continue
        long = size * (0.84 + rng.random() * 0.32)
        sway = (rng.random() - 0.5) * 0.8
        # Sprays point outwards and up, so what hangs runs back towards the foot of the card, at a slant.
        way = ahead(math.pi + sway + (side or 1) * 0.5)
        across = np.array([way[1], -way[0]])
        top = at + way * 0.022
        end = top + way * long
        if abs(end[0]) > SIDE - long / 2 or not 0.03 < end[1] or at[1] > TOP - 0.02:
            continue
        drawing.strip(at, top + way * long * 0.06, 0.0019, 0.0016, 0.255, stalk)
        shade, sun = colour(rng)
        for half in (-1, 1):
            tone = shade if half < 0 else sun
            points = [top + way * long * y + across * half * x * long for x, y in outline]
            middle = [top + way * long * y + across * half * x * long * 0.42 for x, y in reversed(outline[1:-1])]
            polygon(drawing, points + middle, 0.26, [tone * 0.86] * len(points) + [tone * 1.12] * len(middle))
            polygon(drawing, [points[0], *reversed(middle), points[-1]], 0.2605, [(shade + sun) * 0.62] * (len(middle) + 2))
