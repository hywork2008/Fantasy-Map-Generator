"""Flowering weeds of the old cornfields: common poppy, cornflower and corncockle, at their real size.

Every plant is modelled once. Beside the camera the model itself is drawn; further off a few upright pictures of it,
which `sprites` lists for the wheat's atlas, so both show the same plant (src/city3d/three/wheatWeeds.ts).
Sizes are from floras (docs/plan/ce-meshless-wheat-field.md §2). Metres, z up.
"""

import math

import numpy as np

from atlas import to_linear

# Soil to the highest flower. A plant is planted lower by cutting the foot of its stem, as the wheat is.
HEIGHT = 1.5
# What an upright picture spans: the plant's top, with a little room over it. The picture from above is as wide.
SPRITE_W, SPRITE_H, SPRITE_TOP = 0.3, 0.6, 1.53
# Upright pictures in a row of the atlas cell and in a column of it.
SPRITE_GRID = 5
UP = np.array([0, 0, 1.0])


def srgb(value):
    return to_linear(np.array([int(value[i : i + 2], 16) for i in (0, 2, 4)]) / 255)


POPPY, POPPY_LIGHT, POPPY_DEEP, BLOTCH = srgb("cf2d1c"), srgb("e4553a"), srgb("8e130f"), srgb("241318")
STAMEN, OVARY, DISC = srgb("2c2233"), srgb("8c9a63"), srgb("6d5a3c")
CAPSULE, CAPSULE_RIB = srgb("cbad6b"), srgb("9c804a")
BLUE, BLUE_LIGHT, BLUE_DEEP, VIOLET = srgb("4664bd"), srgb("7f97dc"), srgb("2c3f96"), srgb("4b3280")
SCALE_GREEN, SCALE_EDGE = srgb("9a995e"), srgb("4a3a2a")
PINK, PINK_LIGHT, PINK_DEEP, THROAT = srgb("bd5590"), srgb("d98ab4"), srgb("8a2f66"), srgb("ecd2dc")
CALYX, CALYX_RIB = srgb("a6a26c"), srgb("7c7c48")
STEM, STEM_GREY, DRY = srgb("9a965c"), srgb("a3a078"), srgb("c2a565")


def unit(a):
    return a / max(1e-9, np.linalg.norm(a))


def frame(axis):
    """Two directions square to `axis`."""
    side = unit(np.cross(axis, [0, 1.0, 0] if abs(axis[1]) < 0.9 else [1.0, 0, 0]))
    return side, np.cross(axis, side)


class Plant:
    """Geometry with linear vertex colours. Organs are drawn about a point `at`, opening along `axis`."""

    def __init__(self, rng):
        self.rng, self.verts, self.faces, self.colours = rng, [], [], []

    def add(self, points, faces, colours):
        base = len(self.verts)
        colours = np.asarray(colours, float)
        self.verts += [np.asarray(p, float) for p in points]
        self.colours += list(colours if colours.ndim == 2 else np.tile(colours, (len(points), 1)))
        self.faces += [tuple(base + i for i in f) for f in faces]

    # ---------------------------------------------------------------- parts

    def tube(self, points, r0, r1, low, high, sides=3):
        pts, cols, faces = [], [], []
        for k, p in enumerate(points):
            t = k / (len(points) - 1)
            a, b = frame(unit(points[min(k + 1, len(points) - 1)] - points[max(k - 1, 0)]))
            for s in range(sides):
                turn = 2 * math.pi * s / sides
                pts.append(p + (a * math.cos(turn) + b * math.sin(turn)) * (r0 + (r1 - r0) * t))
                cols.append((low * (1 - t) + high * t) * (1.1 - 0.2 * s / sides))
        for k in range(len(points) - 1):
            for s in range(sides):
                a, b = k * sides + s, k * sides + (s + 1) % sides
                faces += [(a, b, b + sides), (a, b + sides, a + sides)]
        self.add(pts, faces, cols)

    def lathe(self, at, axis, profile, sides, twist=0.0):
        """`profile`: (along, radius, colour of the even corners, colour of the odd ones), the ends closed."""
        a, b = frame(axis)
        pts, cols, faces = [], [], []
        for k, (z, r, even, odd) in enumerate(profile):
            for s in range(sides):
                turn = 2 * math.pi * s / sides + twist * k
                pts.append(at + axis * z + (a * math.cos(turn) + b * math.sin(turn)) * r)
                cols.append(even if s % 2 == 0 else odd)
        for k in range(len(profile) - 1):
            for s in range(sides):
                p, q = k * sides + s, k * sides + (s + 1) % sides
                faces += [(p, q, q + sides), (p, q + sides, p + sides)]
        last = (len(profile) - 1) * sides
        faces += [(last, last + s, last + s + 1) for s in range(1, sides - 1)]
        self.add(pts, faces, cols)

    def stem(self, top, bow, colour, hairs=0, foot=None, radius=0.0011):
        """From the soil (or `foot`, on another stem) to `top`, straight and then in a slight double curve."""
        turn = self.rng.random() * 2 * math.pi
        side = np.array([math.cos(turn), math.sin(turn), 0]) * bow
        start = np.zeros(3) if foot is None else foot
        levels = (0, 0.55, 0.68, 0.8, 0.91, 1) if foot is None else (0, 0.25, 0.5, 0.75, 1)
        points = []
        for t in levels:
            s = max(0.0, (t - 0.5) * 2) if foot is None else t
            # A side branch leaves its stem at an angle and rises.
            out = s if foot is None else s ** 0.6
            p = start + (top - start) * np.array([out, out, t])
            points.append(p + side * math.sin(s * math.pi * 1.5) * (1 - s * 0.4))
        points[-1] = np.array(top, float)
        low = colour * 0.5 + DRY * 0.35
        self.tube(points, radius * 1.35 if foot is None else radius, radius * 0.85, low if foot is None else colour * 0.85, colour)
        for _ in range(hairs):
            k = int(self.rng.integers(max(1, len(points) - 4), len(points) - 1))
            p = points[k] + (points[k + 1] - points[k]) * self.rng.random()
            self.hair(p, 0.0045, colour * 1.3)
        return points

    def hair(self, at, length, colour, out=None):
        turn = self.rng.random() * 2 * math.pi
        d = np.array([math.cos(turn), math.sin(turn), 0.1]) if out is None else out
        w = unit(np.cross(d, UP + d[[1, 2, 0]] * 0.1)) * 0.00022
        self.add([at - w, at + w, at + d * length], [(0, 1, 2)], colour)

    def blade(self, at, turn, length, width, colour, rise=1.1, droop=1.6, lobes=0, steps=4):
        """A narrow leaf; with `lobes`, the poppy's cut one."""
        out, across, p = np.array([math.cos(turn), math.sin(turn), 0]), np.array([-math.sin(turn), math.cos(turn), 0]), np.array(at, float)
        pts, cols, faces = [], [], []
        for k in range(steps + 1):
            t = k / steps
            half = width * (0.45 + 1.1 * t if t < 0.5 else 2 * (1 - t)) / 2 + 0.0003
            shade = colour * (0.85 + 0.35 * t) * (1 - 0.3 * t) + DRY * 0.3 * t
            pts += [p - across * half, p + UP * half * 0.35, p + across * half]
            cols += [shade, shade * 0.78, shade * 1.06]
            bend = rise - droop * t
            step = out * math.cos(bend) + UP * math.sin(bend)
            if lobes and 0 < k < steps:
                for sign in (-1, 1):
                    root = p + across * sign * half * 0.5
                    self.add([root - step * width * 0.35, root + step * width * 0.35, root + across * sign * width * lobes * (1.2 - t) + step * width * 1.1], [(0, 1, 2)], shade)
            p = p + step * length / steps
            if k:
                b = 3 * k
                faces += [(b - 3, b - 2, b + 1), (b - 3, b + 1, b), (b - 2, b - 1, b + 2), (b - 2, b + 2, b + 1)]
        self.add(pts, faces, cols)

    # ---------------------------------------------------------------- poppy

    def poppy(self, at, axis, spread=1.0, length=0.038):
        """Four broad crumpled petals in two pairs, overlapping into a bowl, about dark stamens. `spread`: 0 shut, 1 flat."""
        a, b = frame(axis)
        rng, bowl = self.rng, 1.75 - 0.95 * spread
        spin = rng.random() * math.pi
        across, along = 6, 4
        for i in (0, 2, 1, 3):
            outer = i % 2 == 0
            size, half = length * (1.06 if outer else 0.96) * (0.95 + rng.random() * 0.1), 1.02 if outer else 0.92
            tone, phase, sag = 0.88 + rng.random() * 0.24, rng.random() * 6.28, (rng.random() - 0.5) * 0.22
            radius = size / (bowl + sag)
            pts, cols, faces = [], [], []
            for k in range(along + 1):
                v = k / along
                for c in range(across + 1):
                    u = c / across * 2 - 1
                    reach = v * (1 - 0.2 * abs(u) ** 4) * (1 + 0.018 * math.sin(u * 7 + phase))
                    angle = (bowl + sag) * reach
                    turn = spin + i * math.pi / 2 + u * half * (0.75 + 0.25 * math.sin(math.pi * min(1, v * 0.7)))
                    r, z = radius * math.sin(angle) + 0.0012, radius * (1 - math.cos(angle)) - (0.0012 if outer else 0)
                    # The margin is crumpled, as it was folded in the bud.
                    crease = v * v * (0.0022 * math.sin(u * 6 + phase * 2) + 0.0009 * math.sin(u * 15 + phase))
                    r += crease * 0.7
                    z += crease
                    pts.append(at + axis * z + (a * math.cos(turn) + b * math.sin(turn)) * r)
                    streak = 1 + (0.13 if c % 2 else -0.11) * (0.4 + 0.6 * v) + (rng.random() - 0.5) * 0.12
                    lit = POPPY_DEEP * (1 - v) + (POPPY * (1 - v * v) + POPPY_LIGHT * v * v) * v
                    lit = lit * (1 - 0.22 * abs(u) ** 2) * streak * tone
                    dark = max(0.0, min(1.0, (0.42 - v) / 0.2)) * (0.92 if abs(u) < 0.8 else 0.6)
                    cols.append(lit * (1 - dark) + BLOTCH * dark)
            row = across + 1
            for k in range(along):
                for c in range(across):
                    p = k * row + c
                    faces += [(p, p + 1, p + row + 1), (p, p + row + 1, p + row)]
            self.add(pts, faces, cols)
        # Ovary with its lid, in a ring of blue-black stamens.
        self.lathe(at, axis, ((0, 0.002, OVARY * 0.6, OVARY * 0.6), (0.006, 0.0042, OVARY, OVARY * 0.8), (0.009, 0.0046, DISC, OVARY), (0.0098, 0.001, OVARY, OVARY)), 6)
        for k in range(14):
            turn, lift = k * 2.39996, 0.55 + rng.random() * 0.5
            d = (a * math.cos(turn) + b * math.sin(turn)) * math.cos(lift) + axis * math.sin(lift)
            w, tip = unit(np.cross(d, axis)), at + d * (0.010 + rng.random() * 0.003)
            self.add([at + d * 0.003, tip - w * 0.0011, tip + d * 0.0022, tip + w * 0.0011], [(0, 1, 2), (0, 2, 3)], [BLOTCH, STAMEN, STAMEN * 1.7, STAMEN])

    def poppy_bud(self, foot, top, turn):
        """Bristly and egg-shaped, hanging from the hook of its stalk."""
        out = np.array([math.cos(turn), math.sin(turn), 0])
        points = [foot + (top - foot) * np.array([t**0.6, t**0.6, t]) for t in (0, 0.35, 0.7, 1)]
        for bend in (0.9, 1.9, 2.9):
            points.append(points[-1] + (out * math.sin(bend) + UP * math.cos(bend)) * 0.012)
        self.tube(points, 0.001, 0.0008, STEM * 0.85, STEM)
        axis, at = unit(out * 0.18 - UP), points[-1]
        green = srgb("8f8d4e")
        self.lathe(at, axis, ((0, 0.0016, green, green), (0.004, 0.0044, green * 1.1, green * 0.85), (0.010, 0.0051, green * 1.15, green * 0.85), (0.0155, 0.0032, green, green * 0.8), (0.0185, 0.0006, green * 0.8, green * 0.8)), 6)
        a, b = frame(axis)
        for k in range(14):
            spin, z = k * 2.39996, 0.002 + 0.0145 * k / 14
            d = unit((a * math.cos(spin) + b * math.sin(spin)) + axis * 0.35)
            self.hair(at + axis * z + d * 0.0038, 0.0048, srgb("c9c8a4"), d)

    def poppy_capsule(self, at, axis, size=1.0):
        """Smooth, urn-shaped and ribbed, under a flat rayed lid wider than its mouth."""
        k, rib, dry = size, CAPSULE_RIB * (0.9 + self.rng.random() * 0.2), CAPSULE * (0.9 + self.rng.random() * 0.2)
        self.lathe(at, axis, ((0, 0.0016 * k, rib, rib), (0.0025 * k, 0.003 * k, dry * 0.8, rib), (0.007 * k, 0.0052 * k, dry, rib), (0.0115 * k, 0.0056 * k, dry * 1.1, rib), (0.0138 * k, 0.0046 * k, dry * 0.75, rib * 0.7), (0.0142 * k, 0.0062 * k, DISC, dry * 0.8), (0.0156 * k, 0.0056 * k, DISC * 0.7, dry * 1.1), (0.0162 * k, 0.0008, DISC * 0.6, DISC * 0.6)), 8)

    # ---------------------------------------------------------------- cornflower

    def cornflower(self, at, axis, spread=1.0, florets=9):
        """A scaly egg-shaped cup under a loose crown of trumpets split into teeth, with a darker, tighter middle."""
        self.cup(at, axis)
        a, b = frame(axis)
        rng, mouth = self.rng, at + axis * 0.0125
        for i in range(florets):
            turn = 2 * math.pi * (i + (rng.random() - 0.5) * 0.35) / florets
            lift = 1.12 - 0.72 * spread + (rng.random() - 0.5) * 0.3
            length, tone = 0.0225 * (0.9 + rng.random() * 0.22), 0.85 + rng.random() * 0.3
            radial = a * math.cos(turn) + b * math.sin(turn)
            d = radial * math.cos(lift) + axis * math.sin(lift)
            wide = np.cross(axis, radial)
            deep = np.cross(d, wide)
            root, throat = mouth + radial * 0.0028, mouth + radial * 0.0028 + d * length * 0.42
            pts = [root - wide * 0.0006, root + wide * 0.0006]
            cols = [VIOLET, VIOLET]
            pts += [throat - wide * 0.0016, throat - deep * 0.001, throat + wide * 0.0016]
            cols += [BLUE_DEEP * tone] * 3
            faces = [(0, 1, 3), (0, 3, 2), (1, 4, 3)]
            # The limb is half a funnel: its teeth stand round it, not in one plane.
            teeth = 5
            for k in range(teeth * 2 + 1):
                s = k / teeth - 1
                tooth = k % 2 == 1
                fan = s * 0.88
                along = length * ((0.58 + 0.06 * rng.random()) if not tooth else (0.44 + 0.13 * rng.random()) + 0.42 * 0.95)
                p = throat + (d * math.cos(fan) + wide * math.sin(fan)) * (along - length * 0.42) * 1.25 - deep * (0.0034 * (1 - s * s) - 0.0012)
                pts.append(p)
                cols.append((BLUE_LIGHT if tooth else BLUE) * tone)
            for k in range(teeth * 2):
                inner = 2 if k < 3 else 3 if k < 7 else 4
                faces.append((inner, 5 + k + 1, 5 + k))
            faces += [(2, 3, 8), (3, 4, 12)]
            self.add(pts, faces, cols)
        for i in range(11):
            turn, lift = i * 2.39996, 1.45 - 0.75 * math.sqrt(i / 11)
            d = (a * math.cos(turn) + b * math.sin(turn)) * math.cos(lift) + axis * math.sin(lift)
            w, tip = unit(np.cross(d, UP + d[[2, 0, 1]] * 0.2)) * 0.0011, mouth + d * (0.0115 + rng.random() * 0.003)
            self.add([mouth, tip - w - d * 0.004, tip, tip + w - d * 0.004], [(0, 1, 2), (0, 2, 3)], [VIOLET * 0.6, VIOLET * 1.1, VIOLET * 1.9, VIOLET * 1.1])

    def cup(self, at, axis, dry=0.0):
        """Overlapping bracts with dark fringes: light and dark corners change places from ring to ring."""
        green, edge = SCALE_GREEN * (1 - dry) + DRY * dry, SCALE_EDGE * (1 - dry * 0.4)
        rings = ((0, 0.0016), (0.002, 0.0042), (0.0045, 0.0056), (0.007, 0.006), (0.0095, 0.0053), (0.012, 0.0042), (0.0138, 0.0036))
        self.lathe(at, axis, [(z, r, green * (1.12 if k % 2 else 0.95), edge * 1.3 + green * 0.15) for k, (z, r) in enumerate(rings)], 8, math.pi / 8)

    def cornflower_bud(self, at, axis):
        self.cup(at, axis)
        a, b = frame(axis)
        for i in range(7):
            turn = i * 0.9
            d = unit(axis + (a * math.cos(turn) + b * math.sin(turn)) * 0.28)
            w = unit(np.cross(d, a + b * 0.3)) * 0.0011
            root = at + axis * 0.013
            self.add([root - w, root + w, root + d * 0.0065], [(0, 1, 2)], [BLUE_DEEP, BLUE_DEEP, BLUE])

    def cornflower_spent(self, at, axis):
        """Past flowering: the cup gapes, straw-coloured, with a withered tuft."""
        self.cup(at, axis, 0.8)
        a, b = frame(axis)
        for i in range(9):
            turn = i * 0.7
            d = unit(axis + (a * math.cos(turn) + b * math.sin(turn)) * (0.5 + 0.3 * self.rng.random()))
            w = unit(np.cross(d, a + b * 0.3)) * 0.0011
            root = at + axis * 0.013
            self.add([root - w, root + w, root + d * 0.0075], [(0, 1, 2)], [DRY * 0.8, DRY * 0.8, DRY * 1.25])

    # ---------------------------------------------------------------- corncockle

    def calyx(self, at, axis, spread, dry=0.0, reach=0.036):
        """A ribbed, hairy tube with five long narrow teeth that stand out beyond the petals."""
        body, rib = CALYX * (1 - dry) + DRY * dry, CALYX_RIB * (1 - dry) + DRY * 0.6 * dry
        fat, mouth = 1 + 0.35 * dry, PINK_DEEP * 0.4 * (1 - dry) + DRY * 0.35 * dry
        self.lathe(at, axis, ((0, 0.0017, rib, rib), (0.003, 0.0036 * fat, body, rib), (0.008, 0.0046 * fat, body * 1.1, rib), (0.0125, 0.0042 * fat, body * 1.1, rib), (0.0155, 0.0036 * fat, body, rib), (0.015, 0.0026, mouth, mouth)), 10)
        a, b = frame(axis)
        for i in range(5):
            turn = 2 * math.pi * (i + 0.5) / 5
            radial = a * math.cos(turn) + b * math.sin(turn)
            wide = np.cross(axis, radial)
            pts, cols = [], []
            length, p = reach * (0.88 + self.rng.random() * 0.24), at + axis * 0.0145 + radial * 0.0036
            for k, w in enumerate((0.0015, 0.0017, 0.0012, 0.0)):
                lift = 1.35 - spread * (0.55 + 0.28 * k)
                pts += [p - wide * w, p + wide * w] if w else [p]
                cols += [body * (1 + 0.08 * k), rib * (1 + 0.1 * k)] if w else [rib]
                p = p + (radial * math.cos(lift) + axis * math.sin(lift)) * length / 3
            self.add(pts, [(0, 1, 3), (0, 3, 2), (2, 3, 5), (2, 5, 4), (4, 5, 6)], cols)
        for k in range(12):
            turn = k * 2.39996
            d = a * math.cos(turn) + b * math.sin(turn)
            self.hair(at + axis * (0.002 + 0.001 * k) + d * 0.004, 0.0035, srgb("d5d6bd"), unit(d + axis * 0.8))

    def corncockle(self, at, axis, spread=1.0):
        """Five notched petals flaring out of the calyx like a trumpet: pale in the throat, with dark dotted lines."""
        self.calyx(at, axis, spread)
        a, b = frame(axis)
        rng, across, along = self.rng, 4, 4
        for i in range(5):
            size, tone, phase = 0.026 * (0.94 + rng.random() * 0.12), 0.9 + rng.random() * 0.2, rng.random() * 6.28
            pts, cols, faces = [], [], []
            r, z = 0.0022, 0.0135
            for k in range(along + 1):
                v = k / along
                if k:
                    lift = 1.35 - (0.5 + 0.75 * spread) * v ** 0.75
                    r += math.cos(lift) * size / along
                    z += math.sin(lift) * size / along
                half = (0.0012 + 0.0098 * math.sin(min(1.0, v * 1.12) * math.pi * 0.56)) * (1 - 0.12 * max(0, v - 0.75) * 4)
                turn = 2 * math.pi * i / 5
                radial = a * math.cos(turn) + b * math.sin(turn)
                wide = np.cross(axis, radial)
                for c in range(across + 1):
                    u = c / across * 2 - 1
                    notch = (0.0022 * (1 - min(1, abs(u) * 2)) + 0.0026 * abs(u) ** 3) * (v > 0.99)
                    curl = 0.0022 * u * u * v + 0.0012 * v * math.sin(u * 5 + phase)
                    # Each petal overlaps the next one: twisted a little, as in the bud.
                    p = at + radial * (r - notch - 0.12 * u * u * half) + axis * (z + curl + 0.0018 * u * v) + wide * u * half
                    pts.append(p)
                    pale = max(0.0, 1 - v / 0.45)
                    base = (PINK_DEEP * (0.35 * (1 - v)) + PINK * (0.65 + 0.1 * v) + PINK_LIGHT * (0.25 * v)) * (1 + (0.1 if c % 2 else -0.08))
                    if c in (1, 3) and 0 < k < along:
                        base = base * 0.72
                    cols.append((base * (1 - pale) + THROAT * pale) * tone)
            row = across + 1
            for k in range(along):
                for c in range(across):
                    p = k * row + c
                    faces += [(p, p + 1, p + row + 1), (p, p + row + 1, p + row)]
            self.add(pts, faces, cols)
        for i in range(5):
            turn = i * 1.2566 + 0.6
            d = unit(axis + (a * math.cos(turn) + b * math.sin(turn)) * 0.25)
            w, root = unit(np.cross(d, a + b * 0.4)) * 0.0006, at + axis * 0.017
            self.add([root - w * 0.5, root + w * 0.5, root + d * 0.012 + w, root + d * 0.012 - w], [(0, 1, 2), (0, 2, 3)], [THROAT * 0.8, THROAT * 0.8, srgb("6d5f8c"), srgb("6d5f8c")])

    def corncockle_bud(self, at, axis):
        self.calyx(at, axis, 0.12)
        self.lathe(at + axis * 0.014, axis, ((0, 0.0034, PINK_DEEP, PINK), (0.008, 0.0036, PINK, PINK_DEEP), (0.0135, 0.0008, PINK_DEEP, PINK_DEEP)), 5, 0.5)

    # ---------------------------------------------------------------- whole plants

    def finish(self):
        """Vertices with smooth normals that lean towards the sky, as the wheat's do."""
        verts, normals = np.array(self.verts), np.zeros((len(self.verts), 3))
        for a, b, c in self.faces:
            n = np.cross(verts[b] - verts[a], verts[c] - verts[a])
            # A petal seen from below is lit through: its faces never count as turned away from the sky.
            n = n if n[2] >= 0 else n * np.array([1, 1, -0.4])
            for v in (a, b, c):
                normals[v] += n
        normals = np.array([unit(unit(n) * 0.75 + UP * 0.55) for n in normals])
        return verts, normals, np.clip(np.array(self.colours), 0, 1), self.faces


def tip(turn, tilt):
    return unit(np.array([math.cos(turn) * math.sin(tilt), math.sin(turn) * math.sin(tilt), math.cos(tilt)]))


def head(x, y, z):
    return np.array([x, y, HEIGHT + z])


def on(points, t):
    """A point on a stem at the share `t` of its height."""
    z = t * points[-1][2]
    k = next(k for k in range(1, len(points)) if points[k][2] >= z)
    s = (z - points[k - 1][2]) / (points[k][2] - points[k - 1][2])
    return points[k - 1] + (points[k] - points[k - 1]) * s


def poppy_open(p):
    main = p.stem(head(0.015, 0.0, -0.03), 0.008, STEM, 12)
    p.poppy(main[-1], tip(0.4, 0.45), 0.55)
    p.poppy_bud(on(main, 0.8), head(-0.055, 0.03, -0.13), 2.6)
    for turn, z in ((1.0, 0.72), (3.9, 0.78)):
        p.blade(on(main, z), turn, 0.085, 0.013, STEM, 0.9, 1.7, 0.9)


def poppy_wide(p):
    main = p.stem(head(-0.01, 0.01, -0.025), 0.01, STEM, 10)
    p.poppy(main[-1], tip(2.4, 0.85), 0.85, 0.041)
    side = p.stem(head(0.07, -0.02, -0.09), 0.004, STEM * 0.8 + DRY * 0.2, 0, on(main, 0.76), 0.0009)
    p.poppy_capsule(side[-1], tip(5.8, 0.15), 0.95)
    p.blade(on(main, 0.75), 4.4, 0.09, 0.013, STEM, 0.8, 1.6, 0.9)


def poppy_seed(p):
    dry = STEM * 0.45 + DRY * 0.55
    main = p.stem(head(0.01, 0.01, -0.02), 0.007, dry, 6)
    p.poppy_capsule(main[-1], tip(1.2, 0.12), 1.1)
    for x, y, z, foot, size in ((0.075, -0.01, -0.07, 0.75, 1.0), (-0.06, 0.04, -0.12, 0.72, 0.85)):
        side = p.stem(head(x, y, z), 0.005, dry, 0, on(main, foot), 0.0009)
        p.poppy_capsule(side[-1], tip(math.atan2(y, x), 0.2), size)
    p.blade(on(main, 0.7), 2.2, 0.08, 0.012, dry, 0.6, 1.9, 0.9)


def poppy_young(p):
    main = p.stem(head(0.0, -0.012, -0.045), 0.009, STEM, 12)
    p.poppy(main[-1], tip(5.2, 0.25), 0.22, 0.035)
    side = p.stem(head(-0.065, -0.03, -0.10), 0.005, STEM * 0.6 + DRY * 0.4, 0, on(main, 0.77), 0.0009)
    p.poppy_capsule(side[-1], tip(3.6, 0.2), 0.9)
    p.poppy_bud(on(main, 0.82), head(0.05, 0.035, -0.12), 0.5)
    p.blade(on(main, 0.74), 1.8, 0.085, 0.013, STEM, 0.9, 1.7, 0.9)


def cornflower_leaves(p, main, places):
    for turn, z, length in places:
        p.blade(on(main, z), turn, length, 0.0038, STEM_GREY, 1.25, 0.9, 0, 3)


def cornflower_pair(p):
    main = p.stem(head(0.005, 0.0, -0.045), 0.007, STEM_GREY, 0, None, 0.001)
    p.cornflower(main[-1], tip(0.9, 0.3), 0.9)
    side = p.stem(head(0.07, 0.04, -0.1), 0.004, STEM_GREY, 0, on(main, 0.76), 0.0008)
    p.cornflower(side[-1], tip(0.6, 0.6), 0.65, 8)
    bud = p.stem(head(-0.05, 0.02, -0.14), 0.004, STEM_GREY, 0, on(main, 0.7), 0.0008)
    p.cornflower_bud(bud[-1], tip(2.8, 0.2))
    cornflower_leaves(p, main, ((2.0, 0.76, 0.075), (4.4, 0.83, 0.06), (0.4, 0.7, 0.085)))


def cornflower_late(p):
    main = p.stem(head(-0.008, 0.008, -0.04), 0.009, STEM_GREY, 0, None, 0.001)
    p.cornflower(main[-1], tip(3.4, 0.75), 1.0)
    side = p.stem(head(0.06, -0.035, -0.09), 0.004, STEM_GREY * 0.7 + DRY * 0.3, 0, on(main, 0.75), 0.0008)
    p.cornflower_spent(side[-1], tip(5.6, 0.25))
    cornflower_leaves(p, main, ((1.2, 0.8, 0.065), (5.0, 0.73, 0.08)))


def cockle_leaves(p, main, places):
    for turn, z, length in places:
        for side in (0, math.pi):
            p.blade(on(main, z), turn + side, length, 0.0052, CALYX, 1.2, 0.8, 0, 3)


def cockle_open(p):
    main = p.stem(head(0.008, -0.005, -0.06), 0.006, CALYX, 10)
    p.corncockle(main[-1], tip(0.8, 0.5), 0.9)
    bud = p.stem(head(-0.055, 0.015, -0.1), 0.003, CALYX, 0, on(main, 0.78), 0.0009)
    p.corncockle_bud(bud[-1], tip(2.9, 0.15))
    cockle_leaves(p, main, ((0.3, 0.78, 0.085), (1.9, 0.68, 0.09)))


def cockle_seed(p):
    main = p.stem(head(-0.006, 0.0, -0.055), 0.007, CALYX * 0.8 + DRY * 0.2, 8)
    p.corncockle(main[-1], tip(3.7, 0.85), 1.0)
    side = p.stem(head(0.06, 0.03, -0.09), 0.004, CALYX * 0.4 + DRY * 0.6, 0, on(main, 0.77), 0.0009)
    p.calyx(side[-1], tip(0.5, 0.2), 0.7, 0.9, 0.03)
    cockle_leaves(p, main, ((1.2, 0.77, 0.08),))


# The order is the `weeds` list of the manifest; src/city3d/three/wheatFieldPlan.ts picks among a kind's plants.
PLANTS = (
    ("poppy", "open", poppy_open),
    ("poppy", "wide", poppy_wide),
    ("poppy", "young", poppy_young),
    ("poppy", "seed", poppy_seed),
    ("cornflower", "pair", cornflower_pair),
    ("cornflower", "late", cornflower_late),
    ("corncockle", "open", cockle_open),
    ("corncockle", "seed", cockle_seed),
)


def build_plants():
    out = []
    for i, (kind, state, make) in enumerate(PLANTS):
        plant = Plant(np.random.default_rng(4100 + i))
        make(plant)
        out.append((kind, state, plant.finish()))
    return out
