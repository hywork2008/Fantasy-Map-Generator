"""Field beans towards the harvest: stiff square stems with grey-green leaves, yellowing and shed from below, and pods
that turn black from the lowest up."""

import math

import numpy as np

from crop_kit import Crop, Stalk, srgb, unit

LEAF, LEAF_PALE, YELLOW, WITHERED = srgb("8d9a66"), srgb("adb685"), srgb("bfb35c"), srgb("6d5a3c")
STEM, STEM_DRY = srgb("93a06a"), srgb("5d4c37")
POD, POD_BLACK, POD_BROWN = srgb("8c9c58"), srgb("2c2620"), srgb("4e3d2c")


class Bean(Stalk):
    HEIGHT, HEIGHT_SPREAD, HEIGHT_REACH = 1.2, 0.08, 0.18

    def __init__(self, rng, light=False):
        self.verts, self.faces, self.colours, self.light = [], [], [], light
        h = float(np.clip(rng.normal(self.HEIGHT, self.HEIGHT_SPREAD), self.HEIGHT - self.HEIGHT_REACH, self.HEIGHT + self.HEIGHT_REACH)) - 0.05
        turn, lean, ripe = rng.random() * 2 * math.pi, rng.random() * 0.08, 0.35 + rng.random() * 0.25
        side = np.array([math.cos(turn), math.sin(turn), 0])
        steps = 5 if light else 14
        points = [side * h * lean * (k / steps) ** 1.6 + np.array([0, 0, h * k / steps]) for k in range(steps + 1)]
        self.tube(points, [0.0052 - 0.003 * k / steps for k in range(steps + 1)], STEM_DRY, STEM)

        def on(z):
            return np.array([np.interp(z, [p[2] for p in points], [p[k] for p in points]) for k in range(3)])

        gap = 0.1 if light else 0.062
        z, k = 0.2, 0
        while z < h - 0.02:
            t = z / h
            # Two ranks of leaves up the stem, twisting slowly round it.
            a = turn + k * math.pi + k * 0.22 + (rng.random() - 0.5) * 0.7
            if t > ripe - 0.12 + rng.random() * 0.2:
                self.leaf(rng, on(z), a, t, min(1.0, max(0.0, (t - ripe) / 0.35)))
            elif rng.random() < 0.25 and not light:
                self.leaf(rng, on(z), a, t, -1.0)
            if 0.22 < t < 0.8 and rng.random() < (0.75 if light else 0.6):
                for i in range(int(rng.integers(1, 4 if not light else 3))):
                    self.pod(rng, on(z), a + (i - 0.7) * 0.8, 1 - np.clip((t - ripe + 0.05 + (rng.random() - 0.5) * 0.3) / 0.3, 0, 1))
            z += gap * (0.85 + rng.random() * 0.3)
            k += 1
        for i in range(3):
            self.leaf(rng, on(h), turn + i * 2.1, 1.0, 1.0, 0.65, 1.25)

    def leaf(self, rng, at, turn, t, green, size=1.0, rise=None):
        """Two or three pairs of oval leaflets; `green` runs from 1 down through yellow at 0 to a withered rag below it."""
        out = np.array([math.cos(turn), math.sin(turn), 0])
        lift = (0.35 + rng.random() * 0.45) if rise is None else rise
        if green < 0:
            lift = -0.9
        reach = (0.1 + rng.random() * 0.05) * size
        d = out * math.cos(lift) + np.array([0, 0, math.sin(lift)])
        across = np.array([-math.sin(turn), math.cos(turn), 0])
        colour = WITHERED if green < 0 else YELLOW * (1 - green) + (LEAF * (1 - (s := rng.random() * 0.7)) + LEAF_PALE * s) * green
        end = at + d * reach
        w = across * 0.0011
        self.add([at - w, at + w, end + w * 0.6, end - w * 0.6], [(0, 1, 2, 3)], colour * 0.9)
        pairs = 2 if self.light else (2 if rng.random() < 0.5 else 3)
        for i in range(pairs):
            root = at + d * reach * (0.4 + 0.6 * i / max(1, pairs - 1))
            for sign in (-1, 1):
                way = unit(across * sign + d * (0.35 + 0.35 * i) + np.array([0, 0, (rng.random() - 0.65) * 0.7]))
                self.leaflet(rng, root, way, (0.052 + rng.random() * 0.02) * (size if green >= 0 else 0.6), colour * (0.85 + rng.random() * 0.3))

    def leaflet(self, rng, root, way, length, colour):
        wide = unit(np.cross(way, [0, 0, 1.0]))
        up = np.cross(wide, way)
        up = up if up[2] > 0 else -up
        fold, sag = 0.25 + rng.random() * 0.35, np.array([0, 0, -0.22 * length])
        rows = ((0.45, 0.27), (0.8, 0.2)) if not self.light else ((0.5, 0.27),)
        pts, cols = [root], [colour * 0.8]
        for t, half in rows:
            middle = root + way * length * t + sag * t * t
            pts += [middle - wide * half * length + up * half * length * fold, middle, middle + wide * half * length + up * half * length * fold]
            cols += [colour, colour * 0.82, colour * 1.08]
        pts.append(root + way * length + sag)
        cols.append(colour)
        faces = [(0, 2, 1), (0, 3, 2)]
        for k in range(len(rows) - 1):
            b = 1 + 3 * k
            faces += [(b, b + 1, b + 4), (b, b + 4, b + 3), (b + 1, b + 2, b + 5), (b + 1, b + 5, b + 4)]
        b = len(pts) - 1
        faces += [(b - 3, b - 2, b), (b - 2, b - 1, b)]
        self.add(pts, faces, np.array(cols))

    def pod(self, rng, at, turn, ripe):
        """Leathery and lumpy, standing out from the stem; black when ripe."""
        out = np.array([math.cos(turn), math.sin(turn), 0])
        length, lift = 0.055 + rng.random() * 0.03, 0.75 - rng.random() * 0.8
        axis = unit(out * math.cos(lift) + np.array([0, 0, math.sin(lift)]))
        wide = unit(np.cross(axis, [0, 0, 1.0]))
        deep = np.cross(axis, wide)
        dark = POD_BLACK * (1 - (k := rng.random() * 0.6)) + POD_BROWN * k
        colour = POD * (1 - ripe) + dark * ripe
        sides = 4 if self.light else 6
        profile = ((0, 0.0015), (0.14, 0.0052), (0.5, 0.0062), (0.86, 0.0052), (1, 0.0006)) if self.light else ((0, 0.0015), (0.1, 0.005), (0.24, 0.0064), (0.36, 0.0054), (0.5, 0.0066), (0.63, 0.0054), (0.77, 0.0064), (0.92, 0.004), (1.0, 0.0006))
        pts, cols, faces = [], [], []
        for z, r in profile:
            p = at + axis * (0.008 + z * length) + deep * 0.006 * math.sin(math.pi * z)
            for s in range(sides):
                a = 2 * math.pi * s / sides
                pts.append(p + (wide * math.cos(a) * 0.8 + deep * math.sin(a)) * r)
                cols.append(colour * (0.85 + 0.3 * (s % 2)))
        for k in range(len(profile) - 1):
            for s in range(sides):
                a, b = k * sides + s, k * sides + (s + 1) % sides
                faces.append((a, b, b + sides, a + sides))
        self.add(pts, faces, np.array(cols))


class BeanCrop(Crop):
    ID, HEIGHT = "beans", 1.2
    SEED, PIECE_SEED = 4206, 4207
    CARD, CELL_PX = (0.9375, 1.5), (640, 1024)
    EDGE, EDGE_PX = (2.4, 1.5), (1024, 640)
    CANOPY_PX = 768
    CARD_INSET, FOOT_LIGHT = 0.25, 0.65
    # Fewer and far broader plants than corn.
    STAND, CARD_STALKS, EDGE_STALKS, STALKS, PIECE_STALKS = 45, 9, 18, 20, 4
    INSIDE = srgb("6f7348")

    def stalk(self, rng, light=False):
        return Bean(rng, light)


CROP = BeanCrop()
