"""Walls, openings and roofs of Japanese timber buildings, laid with the fort's pieces (../fort-facilities/model.py).

Same frame as there: x right, y up, z toward the front (+z: the street or the yard), metres. Every timber takes a tone
of its own, so that no wall reads as one brown sheet.
"""

import math
import random

from model import HOLLOW, ISHIGAKI, SHIKKUI, THATCH, TIMBER, WHITE, Part

ROOF_BOARDS = "itabuki"
WALL_BOARDS = "itakabe"
EARTH = "tsuchikabe"
BARK = "hiwada"

# Multipliers on the shared timber map: what a post, a plank, a lattice or a pole starts from before its own tone.
POST = (0.50, 0.41, 0.33)
BEAM = (0.56, 0.46, 0.37)
PLANK = (0.72, 0.60, 0.48)
LATTICE = (0.44, 0.34, 0.26)
SILVERED = (0.66, 0.63, 0.58)
BAMBOO = (1.0, 0.92, 0.62)
DEEP = (0.085, 0.07, 0.055)
PAPER = (0.98, 0.93, 0.80)
STRAW = (1.5, 1.3, 0.85)
ROPE = (1.1, 0.95, 0.65)
STONE = (1.1, 1.08, 1.02)
INDIGO = (0.065, 0.11, 0.24)
MADDER = (0.42, 0.10, 0.06)
RUST = (0.55, 0.30, 0.13)
HEMP = (0.78, 0.70, 0.54)
VERMILION = (0.80, 0.17, 0.07)


def scaled(color, k):
    return tuple(c * k for c in color)


class Build(Part):
    """A part whose random tones start the same at every LOD."""

    def __init__(self, lod, seed=1):
        super().__init__(lod)
        self.ox = self.oz = 0.0
        self.rng = random.Random(seed)

    def tone(self, color, spread=0.17):
        """The colour for one timber: lighter or darker, and a little warmer or greyer, than its fellows."""
        k, warm = 1 + self.rng.uniform(-spread, spread), self.rng.uniform(-0.05, 0.05)
        return (color[0] * k * (1 + warm), color[1] * k, color[2] * k * (1 - warm))

    # Ground ---------------------------------------------------------------------------------------------------

    def sill_stones(self, hx, hz, depth=0.6, top=0.14, out=0.12):
        """A low line of stones under the sills, carried a little into the ground."""
        if self.lod == 2:
            return
        self.loose(ISHIGAKI).box(-hx - out, hx + out, -depth, top, -hz - out, hz + out, STONE)

    def stone(self, x, y, z, r, color=STONE, squash=0.7):
        """A weathered boulder, no two alike."""
        p, n = self.loose(ISHIGAKI), 5 if self.lod == 0 else 4
        phase, k = self.rng.uniform(0, 6.28), self.rng.uniform(0.8, 1.2)
        rows = [(y, r * 0.8), (y + r * squash * 0.65, r), (y + r * squash * 1.5, r * 0.45)]
        p.tube(x, z, rows if self.lod == 0 else [rows[0], rows[2]], n, scaled(color, k), phase, bottom=False)

    # Openings -------------------------------------------------------------------------------------------------

    def opening(self, face, a, b, y0, y1, depth=0.55, back=DEEP):
        if self.lod == 0 and face.solid is not None:
            face.cut([(a, y0), (b, y0), (b, y1), (a, y1)], depth, back)
        else:
            face.box(TIMBER, a, b, y0, y1, -0.03, 0.02, back)

    def posts(self, face, spots, y0, y1, width=0.14, proud=0.045, color=POST):
        if self.lod == 2:
            return
        for s in spots:
            face.box(TIMBER, s - width / 2, s + width / 2, y0, y1, -0.03, proud, self.tone(color), upright=True)

    def rail(self, face, a, b, y, height=0.11, proud=0.035, color=BEAM):
        if self.lod == 2:
            return
        face.box(TIMBER, a, b, y - height / 2, y + height / 2, -0.03, proud, self.tone(color))

    def boards(self, face, a, b, y0, y1, battens=True, color=WHITE):
        """Upright wall boards, held by two battens."""
        k = self.rng.uniform(0.8, 1.15)
        face.box(WALL_BOARDS, a, b, y0, y1, -0.03, 0.022, scaled(color, k))
        if battens and self.lod == 0:
            for t in (0.2, 0.8) if y1 - y0 > 1.2 else (0.5,):
                face.box(TIMBER, a, b, y0 + (y1 - y0) * t - 0.03, y0 + (y1 - y0) * t + 0.03, 0.0, 0.045, self.tone(BEAM))

    def slats(self, face, a, b, y0, y1, pitch=0.13, width=0.05, color=LATTICE, back=DEEP, out=0.03, rails=(0.5,)):
        """A lattice (koshi) over a dark room."""
        if self.lod == 2:
            face.box(TIMBER, a, b, y0, y1, -0.03, 0.02, scaled(color, 0.55))
            return
        if self.lod == 1:
            face.box(TIMBER, a, b, y0, y1, -0.03, 0.02, scaled(color, 0.4))
            pitch = max(pitch * 2.6, (b - a) / 7)
            width *= 2
        else:
            self.opening(face, a, b, y0, y1, 0.3, back)
        count = max(2, round((b - a) / pitch))
        for k in range(count):
            s = a + (b - a) * (k + 0.5) / count
            face.box(TIMBER, s - width / 2, s + width / 2, y0, y1, out - 0.045, out, self.tone(color, 0.22), upright=True)
        if self.lod == 0:
            for t in rails:
                y = y0 + (y1 - y0) * t
                face.box(TIMBER, a, b, y - 0.025, y + 0.025, out - 0.07, out - 0.03, self.tone(color))
            for y in (y0, y1):
                face.box(TIMBER, a - 0.02, b + 0.02, y - 0.04, y + 0.04, -0.03, out + 0.02, self.tone(BEAM))

    def leaf(self, face, a, b, y0, y1, out=0.0, color=PLANK, battens=4):
        """A sliding or hinged door of boards with close cross battens (mairado)."""
        face.box(WALL_BOARDS, a, b, y0, y1, out - 0.03, out + 0.02, scaled(self.tone(color), 1.5))
        if self.lod == 0:
            for k in range(battens):
                y = y0 + (y1 - y0) * (k + 0.5) / battens
                face.box(TIMBER, a + 0.03, b - 0.03, y - 0.022, y + 0.022, out, out + 0.04, self.tone(LATTICE))
            for s in (a, b - 0.06):
                face.box(TIMBER, s, s + 0.06, y0, y1, out, out + 0.045, self.tone(BEAM), upright=True)

    def paper(self, face, a, b, y0, y1, foot=0.35, out=0.0):
        """A paper screen (akari-shoji) over a low board."""
        face.box(SHIKKUI, a, b, y0 + foot, y1, out - 0.03, out + 0.01, PAPER)
        if self.lod == 2:
            return
        face.box(WALL_BOARDS, a, b, y0, y0 + foot, out - 0.03, out + 0.02)
        if self.lod == 0:
            n, m = max(2, round((b - a) / 0.26)), 5
            for k in range(1, n):
                s = a + (b - a) * k / n
                face.box(TIMBER, s - 0.01, s + 0.01, y0 + foot, y1, out, out + 0.022, self.tone(PLANK), upright=True)
            for k in range(1, m):
                y = y0 + foot + (y1 - y0 - foot) * k / m
                face.box(TIMBER, a, b, y - 0.01, y + 0.01, out, out + 0.02, self.tone(PLANK))
        for s in (a, b - 0.05):
            face.box(TIMBER, s, s + 0.05, y0, y1, out - 0.01, out + 0.035, self.tone(BEAM), upright=True)

    def noren(self, face, a, b, top, drop=0.95, color=INDIGO, mark=True, out=0.1):
        """A door curtain in strips, each hanging a little differently, on a bamboo pole."""
        if self.lod == 2:
            face.box(SHIKKUI, a, b, top - drop, top, 0.0, 0.05, color)
            return
        count = max(2, round((b - a) / 0.42))
        for k in range(count):
            s0, s1 = a + (b - a) * k / count, a + (b - a) * (k + 1) / count
            sway, k_ = self.rng.uniform(-0.01, 0.07), self.rng.uniform(0.85, 1.15)
            self.sheet_on(face, [[(s0 + 0.008, top, out), (s1 - 0.008, top, out)],
                                 [(s0 + 0.008, top - drop * 0.55, out + sway * 0.7), (s1 - 0.008, top - drop * 0.55, out + sway * 0.4)],
                                 [(s0 + 0.008, top - drop, out + sway), (s1 - 0.008, top - drop, out + sway * 0.8)]],
                          scaled(color, k_))
        if self.lod == 0:
            face.box(TIMBER, a - 0.12, b + 0.12, top - 0.02, top + 0.02, out - 0.025, out + 0.02, BAMBOO)
            if mark and self.rng.random() < 0.6:
                # A house mark dyed across the strips.
                s, y, r = (a + b) / 2, top - drop * 0.48, min(0.15, (b - a) * 0.13)
                ring = [(s + r * math.cos(i * math.pi / 4), y + r * math.sin(i * math.pi / 4)) for i in range(8)]
                face.prism(SHIKKUI, ring, out + 0.055, out + 0.066, (0.8, 0.75, 0.62))

    def sheet_on(self, face, rows, color, material=SHIKKUI):
        """A hanging cloth through rows of (s, y, d), seen from both sides."""
        pieces = self.loose(material)
        with face.local():
            for r0, r1 in zip(rows, rows[1:]):
                for i in range(len(r0) - 1):
                    quad = [face.at(*p) for p in (r0[i], r0[i + 1], r1[i + 1], r1[i])]
                    middle = [sum(p[c] for p in quad) / 4 for c in range(3)]
                    for side in (-1, 1):
                        pieces.face(quad, color, centre=(middle[0] + side * face.nx, middle[1], middle[2] + side * face.nz))

    # Furniture of the street -------------------------------------------------------------------------------------

    def tub(self, x, y, z, r, height, color=PLANK, filled=None):
        """A coopered tub or barrel with bamboo hoops."""
        n = 10 if self.lod == 0 else 6
        p = self.loose(TIMBER)
        if self.lod == 2:
            return
        p.tube(x, z, [(y, r * 0.88), (y + height, r)], n, self.tone(color), top=filled is None, bottom=False)
        if filled is not None:
            p.tube(x, z, [(y + height * 0.86, r * 0.9), (y + height * 0.87, r * 0.9)], n, filled, bottom=False)
        if self.lod == 0:
            for t in (0.18, 0.72):
                q = r * (0.88 + 0.12 * t) + 0.012
                p.tube(x, z, [(y + height * t, q), (y + height * t + 0.035, q)], n, BAMBOO)

    def bale(self, x, y, z, length=0.75, r=0.24, along="x", color=STRAW):
        """A straw bale of rice or charcoal, lying on its side."""
        if self.lod == 2:
            return
        p, n = self.loose(THATCH), 8 if self.lod == 0 else 5
        color = self.tone(color)

        def ring(s, q):
            out = []
            for i in range(n):
                a = 2 * math.pi * i / n
                u, h = q * math.cos(a), y + r + q * math.sin(a)
                out.append((x + s, h, z + u) if along == "x" else (x + u, h, z + s))
            return out

        for s0, r0, s1, r1 in ((-length / 2, r * 0.8, -length * 0.3, r), (-length * 0.3, r, length * 0.3, r), (length * 0.3, r, length / 2, r * 0.8)):
            p.hull(ring(s0, r0), ring(s1, r1), color)

    def bench(self, x0, x1, z0, z1, top=0.42, color=PLANK):
        if self.lod == 2:
            return
        wood = self.loose(TIMBER)
        planks = 3 if self.lod == 0 else 1
        for k in range(planks):
            a, b = z0 + (z1 - z0) * k / planks, z0 + (z1 - z0) * (k + 1) / planks
            wood.box(x0, x1, top - 0.045, top, a + 0.006, b - 0.006, self.tone(color))
        for x in (x0 + 0.08, x1 - 0.14):
            for z in (z0 + 0.03, z1 - 0.1):
                wood.box(x, x + 0.06, -0.05, top - 0.04, z, z + 0.06, self.tone(BEAM))

    def firewood(self, x0, x1, z, height=1.0, depth=0.4):
        """Split logs stacked against a wall, their ends to the viewer."""
        if self.lod == 2:
            return
        wood = self.loose(TIMBER)
        if self.lod == 1:
            wood.box(x0, x1, 0, height, z, z + depth, PLANK)
            return
        y, row = 0.0, 0
        while y < height:
            x = x0 + (0.07 if row % 2 else 0.0)
            while x < x1 - 0.1:
                r = self.rng.uniform(0.055, 0.075)
                wood.hull([(x, y, z), (x + 2 * r, y, z), (x + r, y + 2 * r, z)],
                          [(x, y, z + depth), (x + 2 * r, y, z + depth), (x + r, y + 2 * r, z + depth)], self.tone((0.95, 0.76, 0.55), 0.3))
                x += 0.15
            y, row = y + 0.125, row + 1

    def ladder(self, x, z0, z1, top, width=0.38):
        if self.lod:
            return
        wood = self.loose(TIMBER)
        for s in (-1, 1):
            wood.beam((x + s * width / 2, 0, z0), (x + s * width / 2, top, z1), 0.05, color=self.tone(SILVERED), side=(1, 0, 0))
        for k in range(1, 9):
            t = k / 9
            wood.beam((x - width / 2, top * t, z0 + (z1 - z0) * t), (x + width / 2, top * t, z0 + (z1 - z0) * t), 0.035, color=self.tone(SILVERED))

    # Roofs ----------------------------------------------------------------------------------------------------

    def two_sided(self, x0, x1, z0, z1, eave, ridge, style, axis="x", mid=None):
        """A gabled roof. The plan is the roof's own, eaves and verges included; `eave` is its outer height at the eaves,
        `ridge` at the ridge; `mid` the ridge's place between the eaves."""
        lod = self.lod
        mid = (z0 + z1) / 2 if mid is None else mid
        length = x1 - x0
        n, m = ((max(3, round(length / 1.4)), 4), (2, 2), (1, 1))[lod]
        t_ = style["thickness"]

        def turn(x, y, z):
            return (x, y, z) if axis == "x" else (z, y, x)

        for sign, edge in ((-1, z0), (1, z1)):
            run = math.hypot(mid - edge, ridge - eave)
            rows, uvs = [], []
            for i in range(m + 1):
                t = i / m
                y = eave + (ridge - eave) * (t - style["sag"] * math.sin(math.pi * t))
                rows.append([(x0 + length * j / n, y, edge + (mid - edge) * t) for j in range(n + 1)])
                uvs.append([(x0 + length * j / n, run * t) for j in range(n + 1)])
            turned = [[turn(*p) for p in row] for row in rows]
            self.loose(style["material"]).sheet(turned, uvs, style["color"])
            if lod == 2:
                continue
            low = [[turn(x, y - t_, z) for x, y, z in row] for row in rows]
            self.loose(style["soffit"]).sheet(low, uvs, style["soffit_color"], up=False)
            centre = turn((x0 + x1) / 2, eave, mid)
            rim = self.loose(style["material"])
            for a, b, c, d in zip(turned[0], turned[0][1:], low[0][1:], low[0]):
                rim.face([a, b, c, d], scaled(style["color"], 0.7), centre=centre)
            for end in (0, -1):
                for a, b, c, d in zip(turned, turned[1:], low[1:], low):
                    rim.face([a[end], b[end], c[end], d[end]], scaled(style["color"], 0.7), centre=centre)

    def board_roof(self, x0, x1, z0, z1, eave, ridge, axis="x", stones=True, verge=True, color=WHITE, mid=None):
        """Lapped boards held down by poles and stones (ishioki itabuki-yane)."""
        style = {"material": ROOF_BOARDS, "soffit": TIMBER, "soffit_color": scaled(BEAM, 0.8), "thickness": 0.09, "sag": 0.0, "color": color}
        self.two_sided(x0, x1, z0, z1, eave, ridge, style, axis, mid)
        if self.lod == 2:
            return
        wood, mid = self.loose(TIMBER), (z0 + z1) / 2 if mid is None else mid

        def turn(x, y, z):
            return (x, y, z) if axis == "x" else (z, y, x)

        side = (0.0, 1.0, 0.0)
        for edge in (z0, z1):
            run = abs(mid - edge)
            count = max(2, round(run / 1.15))
            for k in range(count):
                t = (k + 0.32) / count
                y, z = eave + (ridge - eave) * t + 0.045, edge + (mid - edge) * t
                a = turn(x0 + self.rng.uniform(0.03, 0.12), y, z)
                b = turn(x1 - self.rng.uniform(0.03, 0.12), y, z + self.rng.uniform(-0.05, 0.05))
                wood.beam(a, b, 0.085 if self.lod else 0.07, color=self.tone(SILVERED, 0.25), side=side)
                if stones:
                    step = 0.78 if self.lod == 0 else 1.7
                    number = max(2, round((x1 - x0) / step))
                    for j in range(number):
                        x = x0 + (x1 - x0) * (j + 0.5 + self.rng.uniform(-0.22, 0.22)) / number
                        up = math.copysign(1, mid - edge)
                        p = turn(x, y - 0.03, z + up * self.rng.uniform(0.1, 0.16))
                        self.stone(p[0], p[1], p[2], self.rng.uniform(0.09, 0.15))
            if verge:
                # Barge boards, standing a little above the roof.
                for x in (x0 + 0.03, x1 - 0.03):
                    wood.beam(turn(x, eave - 0.05, edge), turn(x, ridge - 0.05, mid), 0.055, 0.2, self.tone(BEAM),
                              side=(1.0, 0.0, 0.0) if axis == "x" else (0.0, 0.0, 1.0))
        # The ridge: two capping boards and a pole.
        for s in (-1, 1):
            wood.beam(turn(x0 + 0.01, ridge + 0.03, mid + s * 0.13), turn(x1 - 0.01, ridge + 0.03, mid + s * 0.13), 0.27, 0.035,
                      self.tone(SILVERED), side=turn(0.0, 0.94, s * 0.34))
        wood.beam(turn(x0, ridge + 0.1, mid), turn(x1, ridge + 0.1, mid), 0.1, color=self.tone(SILVERED), side=side)

    def rafters(self, x0, x1, wall_z, edge_z, wall_y, edge_y, axis="x", pitch=0.45, size=0.075):
        """Rafter feet under an eave, from the wall out to just short of the roof's edge."""
        if self.lod:
            return
        count = max(2, round((x1 - x0) / pitch))
        for k in range(count + 1):
            x = x0 + 0.06 + (x1 - x0 - 0.12) * k / count
            a, b = (x, wall_y, wall_z), (x, edge_y, edge_z)
            if axis != "x":
                a, b = (wall_z, wall_y, x), (edge_z, edge_y, x)
            self.loose(TIMBER).beam(a, b, size, size * 1.25, self.tone(BEAM), side=(1.0, 0.0, 0.0) if axis == "x" else (0.0, 0.0, 1.0))

    def hipped(self, hx, hz, eave, top, out, style, mid=1.0, ridge_half=None, axis="x", lift=0.0, x=0.0, z=0.0):
        """A roof hipped up to the share `mid` of its slope and gabled over it (irimoya); hipped throughout (yosemune) at
        1, and a pyramid (hogyo) with no ridge. Walls of half sizes hx, hz; `eave` is the edge's outer height, `out` its
        reach. Returns the gable's place (half length, half width, height), or None."""
        lod = self.lod
        if axis == "z":
            hx, hz = hz, hx
        ex, ez = hx + out, hz + out
        gabled = mid < 0.999
        rx = ridge_half if ridge_half is not None else (hx + 0.1 if gabled else max(0.0, ex - ez))
        rise, sag, t_ = top - eave, style["sag"], style["thickness"]
        n, m = ((max(6, round(ex * 1.1)), 6), (4, 3), (2, 1 if not gabled else 2))[lod]
        marks = sorted({k / m for k in range(m + 1)} | {mid}) if gabled else [k / m for k in range(m + 1)]
        if lod == 2 and gabled:
            marks = [0.0, mid, 1.0]

        def height(t):
            return eave + rise * (t - sag * math.sin(math.pi * t))

        def turn(a, h, b):
            return (x + a, h, z + b) if axis == "x" else (x + b, h, z + a)

        def up(q, t):
            return lift * abs(q) ** 4 * max(0.0, 1 - t / mid) ** 1.5

        cover, under = self.loose(style["material"]), None if lod == 2 else self.loose(style["soffit"])

        def lay(rows, uvs, centre):
            turned = [[turn(*p) for p in row] for row in rows]
            cover.sheet(turned, uvs, style["color"])
            if lod == 2:
                return
            low = [[turn(a, h - t_ * (1 - 0.5 * i / (len(rows) - 1)), b) for a, h, b in row] for i, row in enumerate(rows)]
            under.sheet(low, uvs, style["soffit_color"], up=False)
            for a, b, c, d in zip(turned[0], turned[0][1:], low[0][1:], low[0]):
                cover.face([a, b, c, d], scaled(style["color"], style.get("edge", 0.7)), centre=centre)

        for sign in (-1, 1):
            rows, uvs = [], []
            for t in marks:
                half = ex + (rx - ex) * min(1.0, t / mid)
                row, coords = [], []
                for j in range(n + 1):
                    q = math.sin((j / n - 0.5) * math.pi) if lift else 2 * j / n - 1
                    row.append((half * q, height(t) + up(q, t), sign * ez * (1 - t)))
                    coords.append((half * q, math.hypot(ez * t, rise * t)))
                rows.append(row)
                uvs.append(coords)
            lay(rows, uvs, (x, eave, z))
        k_ = max(3, round(n * min(1.0, ez / ex)))
        for sign in (-1, 1):
            rows, uvs = [], []
            inner = rx - (0.5 if gabled else 0.0)
            for t in [t for t in marks if t <= mid + 1e-9]:
                half, off = ez * (1 - t), ex + (inner - ex) * t / mid
                row, coords = [], []
                for j in range(k_ + 1):
                    q = math.sin((j / k_ - 0.5) * math.pi) if lift else 2 * j / k_ - 1
                    row.append((sign * off, height(t) + up(q, t), max(half, 0.02) * q))
                    coords.append((half * q, math.hypot((ex - inner) * t / mid, rise * t)))
                rows.append(row)
                uvs.append(coords)
            lay(rows, uvs, (x, eave, z))
        if not gabled:
            return None
        gz, gy = ez * (1 - mid), height(mid)
        # The gables: a wall set back under the verge, and its barge boards.
        steps = 3 if lod == 0 else 1
        for sign in (-1, 1):
            left = [(-gz * (1 - k / steps), gy + (top - gy) * k / steps - (sag * rise * 0.55 * math.sin(math.pi * k / steps))) for k in range(steps + 1)]
            ring = left + [(-w, h) for w, h in reversed(left[:-1])]
            back = sign * (rx - 0.42)
            foot = [(-gz * 0.95, gy - 0.6), (gz * 0.95, gy - 0.6)]
            outline = foot + [(w * 0.95, h - 0.08) for w, h in reversed(ring)]
            self.loose(style.get("gable", EARTH)).hull([turn(back - sign * 0.2, h, w) for w, h in outline],
                                                       [turn(back, h, w) for w, h in outline], style.get("gable_color", WHITE))
            if lod == 2:
                continue
            for line in (left, [(-w, h) for w, h in left]):
                for (w0, h0), (w1, h1) in zip(line, line[1:]):
                    self.loose(TIMBER).beam(turn(sign * (rx - 0.05), h0 - 0.16, w0), turn(sign * (rx - 0.05), h1 - 0.16, w1), 0.07, 0.24,
                                            self.tone(style.get("barge", BEAM)), side=(1.0, 0.0, 0.0) if axis == "x" else (0.0, 0.0, 1.0))
            if lod == 0:
                # The pendant under the gable's peak, and its tie beam and strut.
                drop = [(-0.13, top - 0.34), (0.13, top - 0.34), (0.19, top - 0.58), (0.0, top - 0.86), (-0.19, top - 0.58)]
                wood = self.loose(TIMBER)
                wood.hull([turn(sign * (rx - 0.05), h, w) for w, h in drop], [turn(sign * (rx + 0.0), h, w) for w, h in drop], self.tone(POST))
                wood.beam(turn(back + sign * 0.03, gy + 0.12, -gz * 0.8), turn(back + sign * 0.03, gy + 0.12, gz * 0.8), 0.1, 0.13, self.tone(BEAM))
                wood.beam(turn(back + sign * 0.03, gy + 0.1, 0), turn(back + sign * 0.03, top - 0.3, 0), 0.1, color=self.tone(BEAM))
        return rx, gz, gy

    def hips(self, hx, hz, eave, top, out, style, mid=1.0, ridge_half=None, axis="x", lift=0.0, size=0.2, material=None, color=WHITE, x=0.0, z=0.0):
        """Ridges down the four hips of `hipped`, with the same figures."""
        if self.lod == 2:
            return
        if axis == "z":
            hx, hz = hz, hx
        ex, ez = hx + out, hz + out
        rx = ridge_half if ridge_half is not None else (hx + 0.1 if mid < 0.999 else max(0.0, ex - ez))
        steps = 4 if self.lod == 0 else 2
        for a in (-1, 1):
            for b in (-1, 1):
                points = []
                for k in range(steps + 1):
                    t = mid * k / steps
                    h = eave + (top - eave) * (t - style["sag"] * math.sin(math.pi * t)) + lift * (1 - t / mid) ** 1.5
                    u, w = a * (ex + (rx - ex) * t / mid), b * ez * (1 - t)
                    points.append((x + u, h + size * 0.35, z + w) if axis == "x" else (x + w, h + size * 0.35, z + u))
                for p, q in zip(points, points[1:]):
                    self.loose(material or style["material"]).beam(p, q, size, size, color, side=(0.0, 1.0, 0.0))

    def thatch_ridge(self, half, y, axis="x", x=0.0, z=0.0, crossings=5):
        """The ridge of a thatched roof: a roll of bark and bamboo, held by pairs of crossed timbers (umanori)."""
        if self.lod == 2:
            return

        def turn(a, h, b):
            return (x + a, h, z + b) if axis == "x" else (x + b, h, z + a)

        ring = [(-0.52, -0.42), (0.52, -0.42), (0.34, 0.0), (0.0, 0.16), (-0.34, 0.0)]
        self.loose(BARK).hull([turn(-half, y + h, w) for w, h in ring], [turn(half, y + h, w) for w, h in ring], (1.15, 1.05, 0.95))
        wood = self.loose(TIMBER)
        for w, h in ((-0.36, -0.06), (0.36, -0.06), (0.0, 0.2)):
            wood.beam(turn(-half - 0.06, y + h, w), turn(half + 0.06, y + h, w), 0.075, color=self.tone(BAMBOO), side=(0.0, 1.0, 0.0))
        if self.lod == 0:
            for k in range(crossings):
                s = -half * 0.86 + 2 * half * 0.86 * k / max(1, crossings - 1)
                for d in (-1, 1):
                    wood.beam(turn(s + d * 0.03, y - 0.62, -d * 0.62), turn(s + d * 0.03, y + 0.46, d * 0.22), 0.085, color=self.tone(SILVERED),
                              side=(1.0, 0.0, 0.0) if axis == "x" else (0.0, 0.0, 1.0))


THATCHED = {"material": THATCH, "soffit": THATCH, "soffit_color": (0.5, 0.46, 0.4), "thickness": 0.42, "sag": 0.035, "color": (0.92, 0.9, 0.88),
            "edge": 0.62}
BARKED = {"material": BARK, "soffit": TIMBER, "soffit_color": scaled(BEAM, 0.8), "thickness": 0.24, "sag": 0.16, "color": (1.25, 1.2, 1.15),
          "gable": WALL_BOARDS, "gable_color": (0.8, 0.8, 0.8)}
SHINGLED = {"material": ROOF_BOARDS, "soffit": TIMBER, "soffit_color": scaled(BEAM, 0.8), "thickness": 0.13, "sag": 0.09, "color": (0.9, 0.9, 0.9),
            "gable": WALL_BOARDS}
