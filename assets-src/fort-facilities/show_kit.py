"""What the show castles are built from: walls with rows of windows, round towers, steep roofs, dormers and stacks.

A show castle is one part, tens of metres across, so its openings are lighter than a fort building's: LOD0 cuts each
light out of the wall with a sill and a head, and the coarser LODs lay one dark pane on the wall. Every wall also
leaves its outline in `Castle.plan`, which the City Editor draws in 2D and keeps other buildings off.
"""

import math

from model import IRON, LIMESTONE, SLATES, TIMBER, Part, blender

GLASS = (0.10, 0.125, 0.155)
SHADOW = (0.06, 0.06, 0.065)
GOLD = (0.95, 0.68, 0.26)
SLATE = (1.0, 1.0, 1.0)

# Which way a frame turned by `placed` or a dormer looks: degrees counter-clockwise from +z.
SOUTH, EAST, NORTH, WEST = 0, 90, 180, -90


def shaded(color, factor):
    return tuple(c * factor for c in color)


class Castle(Part):
    def __init__(self, lod, stone, trim):
        super().__init__(lod)
        self.stone, self.trim = stone, trim
        self.plan = []

    def pick(self, *values):
        """The value for this LOD."""
        return values[min(self.lod, len(values) - 1)]

    def outline(self, ring, top):
        """Keep a wall's outline in the model's plan, (x, z) metres."""
        points = [blender(x, 0, z) for x, z in ring]
        self.plan.append({"ring": [[round(p.x, 2), round(-p.y, 2)] for p in points], "top": round(top + blender(0, 0, 0).z, 2)})

    # Walls ----------------------------------------------------------------------------------------------------

    def block(self, x0, x1, z0, z1, base, top, color=None, plan=True, material=LIMESTONE):
        """A flat-topped block: its front (+z), back, right (+x) and left faces."""
        solid = self.solid(material)
        solid.box(x0, x1, base, top, z0, z1, color or self.stone)
        if plan:
            self.outline([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], top)
        return self.faces(solid, x0, x1, z0, z1)

    def gabled(self, x0, x1, z0, z1, base, eave, ridge, axis="x", color=None, plan=True, material=LIMESTONE):
        """A block with a gable at both ends of its ridge, which runs along `axis`."""
        if axis == "z":
            w, d = (x1 - x0) / 2, (z1 - z0) / 2
            with self.placed((x0 + x1) / 2, 0, (z0 + z1) / 2, 90):
                right, left, back, front = self.gabled(-d, d, -w, w, base, eave, ridge, "x", color, plan, material)
            return front, back, right, left
        solid = self.solid(material)
        mid = (z0 + z1) / 2
        profile = [(z0, base), (z1, base), (z1, eave), (mid, ridge), (z0, eave)]
        solid.hull([(x0, y, z) for z, y in profile], [(x1, y, z) for z, y in profile], color or self.stone)
        if plan:
            self.outline([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], ridge)
        return self.faces(solid, x0, x1, z0, z1)

    def prism(self, ring, base, top, color=None, plan=True, material=LIMESTONE):
        """An upright solid on a convex plan (x, z); one face per side, `s` = 0 at its middle, in the ring's order."""
        solid = self.solid(material)
        solid.hull([(x, base, z) for x, z in ring], [(x, top, z) for x, z in ring], color or self.stone)
        if plan:
            self.outline(ring, top)
        cx, cz = sum(x for x, _ in ring) / len(ring), sum(z for _, z in ring) / len(ring)
        faces = []
        for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
            mx, mz, nx, nz = (ax + bx) / 2, (az + bz) / 2, bz - az, ax - bx
            if (mx - cx) * nx + (mz - cz) * nz < 0:
                nx, nz = -nx, -nz
            faces.append(self.face(solid, mx, mz, nx, nz))
        return faces

    def course(self, x0, x1, z0, z1, y, height=0.3, proud=0.16, color=None):
        """A string course or cornice round a block."""
        if self.lod == 2:
            return
        p, c = self.loose(LIMESTONE), color or self.trim
        p.box(x0 - proud, x1 + proud, y, y + height, z1 - 0.05, z1 + proud, c)
        p.box(x0 - proud, x1 + proud, y, y + height, z0 - proud, z0 + 0.05, c)
        p.box(x0 - proud, x0 + 0.05, y, y + height, z0 + 0.05, z1 - 0.05, c)
        p.box(x1 - 0.05, x1 + proud, y, y + height, z0 + 0.05, z1 - 0.05, c)

    def pilaster(self, face, s, y0, y1, width=0.6, proud=0.22, color=None):
        if self.lod < 2:
            face.box(LIMESTONE, s - width / 2, s + width / 2, y0, y1, -0.05, proud, color or self.trim)

    def buttress(self, face, s, y0, y1, width=0.9, foot=1.6, head=0.5, color=None):
        """A stepped buttress, wider at its foot, with a sloping top."""
        p, c = self.loose(LIMESTONE), color or self.stone
        half = width / 2
        with face.local():
            p.hull([face.at(a, y0, d) for a, d in ((s - half, -0.1), (s + half, -0.1), (s + half, foot), (s - half, foot))],
                   [face.at(a, y1, d) for a, d in ((s - half, -0.1), (s + half, -0.1), (s + half, head), (s - half, head))], c)

    # Openings -------------------------------------------------------------------------------------------------

    def pane(self, face, outline, color=GLASS, proud=0.04):
        with face.local():
            self.loose(LIMESTONE).face([face.at(s, y, proud) for s, y in outline], color,
                                       centre=face.at(outline[0][0], outline[0][1], -1))

    def light(self, face, s, y, width, height, kind="flat", lights=1, trim=None, sill=True, bars=False, back=GLASS):
        """A window of one or more lights, square, round or pointed: `s` its middle, `y` its sill."""
        lod = self.lod
        if lod == 2 and width * height < 1.6:
            return
        flat = kind == "flat"
        if lod:
            outline = ([(s - width / 2, y), (s + width / 2, y), (s + width / 2, y + height), (s - width / 2, y + height)]
                       if flat or lod == 2 else face.arched(s, y, width, height, kind == "pointed", 1))
            self.pane(face, outline, back)
            return
        color = trim or self.trim
        gap = 0.16 if lights > 1 else 0
        each = (width - gap * (lights - 1)) / lights
        for k in range(lights):
            q = s - width / 2 + each / 2 + k * (each + gap)
            face.cut([(q - each / 2, y), (q + each / 2, y), (q + each / 2, y + height), (q - each / 2, y + height)] if flat
                     else face.arched(q, y, each, height, kind == "pointed", 2 if each < 1.4 else 3), 0.34, back)
        if sill:
            face.box(LIMESTONE, s - width / 2 - 0.14, s + width / 2 + 0.14, y - 0.18, y, -0.05, 0.14, color)
        if flat and sill:
            face.box(LIMESTONE, s - width / 2 - 0.14, s + width / 2 + 0.14, y + height, y + height + 0.22, -0.05, 0.1, color)
        if bars:
            face.box(LIMESTONE, s - 0.05, s + 0.05, y, y + height * (1 if flat else 0.8), -0.26, -0.12, color)
            face.box(LIMESTONE, s - width / 2, s + width / 2, y + height * 0.6, y + height * 0.6 + 0.1, -0.26, -0.12, color)

    def grid(self, face, places, rows, **style):
        """The same window at every place along the face, on every row (sill, width, height[, style])."""
        for row in rows:
            y, width, height, *more = row
            for s in places:
                self.light(face, s, y, width, height, **{**style, **(more[0] if more else {})})

    def portal(self, face, s, y, width, height, kind="round", trim=None, back=(0.16, 0.12, 0.09)):
        """A doorway with a ring of dressed stone and boarded doors."""
        outline = face.arched(s, y, width, height, kind == "pointed", self.pick(5, 2, 1))
        if self.lod:
            self.pane(face, outline, back)
            return
        face.cut(outline, 0.7, back)
        outer = face.arched(s, y, width + 0.8, height + 0.4, kind == "pointed", 5)
        for i in range(1, len(outline)):
            j = (i + 1) % len(outline)
            face.prism(LIMESTONE, [outline[i], outer[i], outer[j], outline[j]], -0.05, 0.16, trim or self.trim)

    # Towers ---------------------------------------------------------------------------------------------------

    def sides(self, radius):
        return self.pick(28, 16, 8) if radius > 6 else self.pick(20, 12, 8) if radius > 2.4 else self.pick(12, 8, 6)

    def drum(self, x, z, radius, base, top, color=None, plan=True, foot=0.0, sides=None):
        """A round tower's shaft, `foot` wider at its base; returns the face at an angle (0 = +x, 90 = +z)."""
        n = sides or self.sides(radius)
        solid = self.solid(LIMESTONE)
        rows = [(base, radius), (top, radius)] if not foot else [(base, radius + foot), (base + (top - base) * 0.3, radius), (top, radius)]
        if not self.lod and top - base > 4.5:
            # A ring near each end keeps the shade of what stands there from running along the whole shaft.
            rows[-1:-1] = [(top - 1.7, radius)]
            if not foot:
                rows[1:1] = [(base + 1.7, radius)]
        solid.tube(x, z, rows, n, color or self.stone, phase=math.pi / n)
        if plan:
            self.outline([(x + radius * math.cos(2 * math.pi * k / 16), z + radius * math.sin(2 * math.pi * k / 16))
                          for k in range(16)], top)

        def at(degrees):
            # The middle of the nearest flat, so a window's pane lies on it.
            a = 2 * math.pi / n * round(math.radians(degrees) / (2 * math.pi / n))
            r = radius * math.cos(math.pi / n)
            return self.face(solid, x + r * math.cos(a), z + r * math.sin(a), math.cos(a), math.sin(a))
        return at

    def ring(self, x, z, radius, y, height=0.3, proud=0.18, color=None, sides=None):
        if self.lod < 2:
            n = sides or self.sides(radius)
            self.loose(LIMESTONE).tube(x, z, [(y, radius + proud), (y + height, radius + proud)], n, color or self.trim,
                                       phase=math.pi / n)

    def gallery(self, x, z, radius, y, out=0.8, height=1.1, merlons=True, color=None, sides=None, corbels=True):
        """A wall walk carried out on corbels round a tower's head, `y` the walk's level."""
        n = sides or self.sides(radius)
        c = color or self.stone
        r = radius + out
        self.loose(LIMESTONE).tube(x, z, [(y - out * 0.5, radius - 0.05), (y - out * 0.4, r), (y + (height if self.lod == 2 else 0.12), r)],
                                   n, c, phase=math.pi / n)
        if self.lod == 2:
            return
        step = 2 * math.pi / n
        p = self.loose(LIMESTONE)

        def sector(a0, a1, y0, y1, thick, color=c):
            def points(level):
                return [(x + q * math.cos(a), level, z + q * math.sin(a)) for a, q in ((a0, r), (a1, r), (a1, r - thick), (a0, r - thick))]
            p.hull(points(y0), points(y1), color)
        for k in range(n):
            a = step * (k + 0.5)
            sector(a, a + step, y, y + height, 0.35)
            if merlons and (k % 2 == 0 or r * step > 1.7):
                w = step * (0.5 if k % 2 == 0 and r * step <= 1.7 else 0.28)
                sector(a + step / 2 - w, a + step / 2 + w, y + height, y + height + 0.75, 0.35)
        if corbels and self.lod == 0:
            count = max(8, round(2 * math.pi * radius / 1.0))
            for k in range(count):
                a = 2 * math.pi * k / count
                face = self.face(None, x + radius * math.cos(a), z + radius * math.sin(a), math.cos(a), math.sin(a))
                face.prism(LIMESTONE, [(-0.18, y - out * 0.5 - 1.0), (0.18, y - out * 0.5 - 1.0), (0.18, y - out * 0.4), (-0.18, y - out * 0.4)], -0.1, out * 0.8, self.trim)

    def cone(self, x, z, radius, y0, y1, material=SLATES, color=SLATE, sides=None, flare=0.35, finial=1.6):
        """A steep conical roof with a bell-cast eave and a gilt finial."""
        n = sides or self.sides(radius)
        rise = y1 - y0
        rows = [(y0 - 0.12, radius + flare), (y0 + rise * 0.1, radius * 0.86), (y1, 0.05)]
        self.loose(material).tube(x, z, rows if self.lod < 2 else [rows[0], rows[2]], n, color, phase=math.pi / n)
        self.finial(x, z, y1 - 0.2, finial)

    def dome(self, x, z, radius, y0, y1, material=SLATES, color=SLATE, sides=None, finial=1.4):
        """A tall ribless dome."""
        rise = y1 - y0
        rows = [(y0, radius + 0.15)] + [(y0 + rise * math.sin(t), radius * math.cos(t)) for t in self.pick((0.35, 0.75, 1.1, 1.4), (0.7, 1.35), (1.3,))]
        n = sides or self.sides(radius)
        self.loose(material).tube(x, z, rows, n, color, phase=math.pi / n)
        self.finial(x, z, y0 + rise * 0.97, finial)

    def lantern(self, x, z, radius, y0, y1, count=8, color=None):
        """An open storey of arches: a dark drum behind a ring of piers and a cornice."""
        c = color or self.trim
        n = self.pick(16, 8, 6)
        self.loose(LIMESTONE).tube(x, z, [(y0, radius * 0.72), (y1, radius * 0.72)], n, SHADOW)
        if self.lod < 2:
            for k in range(count):
                a = 2 * math.pi * (k + 0.5) / count
                face = self.face(None, x + radius * math.cos(a), z + radius * math.sin(a), math.cos(a), math.sin(a))
                face.box(LIMESTONE, -0.09 * radius - 0.06, 0.09 * radius + 0.06, y0, y1, -0.3 * radius, 0.03, c)
        self.loose(LIMESTONE).tube(x, z, [(y1 - 0.45, radius * 1.02), (y1 - 0.2, radius * 1.12), (y1, radius * 1.12)], n, c)
        self.loose(LIMESTONE).tube(x, z, [(y0 - 0.2, radius * 1.06), (y0 + 0.5, radius * 1.06)], n, c)

    def finial(self, x, z, y, height=1.6):
        if self.lod == 2 or not height:
            return
        t = self.loose(TIMBER)
        t.tube(x, z, [(y, 0.09), (y + height, 0.025)], self.pick(6, 4), GOLD)
        if self.lod == 0:
            t.tube(x, z, [(y + height * 0.3, 0.05), (y + height * 0.3 + 0.17, 0.2), (y + height * 0.3 + 0.34, 0.05)], 6, GOLD)

    def spirelet(self, x, z, radius, y0, y1, y2, color=None, corbel=1.6, roof=SLATES, tint=SLATE, windows=(), sides=None):
        """A bartizan: a small round turret growing out of a corner on a corbel, under a cone."""
        n = sides or self.sides(radius)
        self.loose(LIMESTONE).tube(x, z, [(y0 - corbel, radius * 0.25), (y0, radius)], n, color or self.trim, phase=math.pi / n)
        at = self.drum(x, z, radius, y0, y1, color, plan=False, sides=n)
        for degrees, y in windows:
            self.light(at(degrees), 0, y, 0.5, 1.3, "round", sill=False)
        self.ring(x, z, radius, y1 - 0.3, 0.3, 0.15, sides=n)
        self.cone(x, z, radius, y1, y2, roof, tint, sides=n, flare=0.25, finial=1.1)

    # Roofs ----------------------------------------------------------------------------------------------------

    def roof(self, x0, x1, z0, z1, eave, ridge, axis="x", hips=(0, 0), material=SLATES, color=SLATE, over=0.35, crest=True):
        """Two slopes to a ridge along `axis`; an end with a hip leans in by that many metres, one with 0
        stops at the wall's gable under a coping, and one with None runs into another roof."""
        if axis == "z":
            w, d = (x1 - x0) / 2, (z1 - z0) / 2
            with self.placed((x0 + x1) / 2, 0, (z0 + z1) / 2, 90):
                # Turned, the first end (+x) looks north (-z).
                self.roof(-d, d, -w, w, eave, ridge, "x", (hips[1], hips[0]), material, color, over, crest)
            return
        mid, half = (z0 + z1) / 2, (z1 - z0) / 2
        drop = (ridge - eave) * over / half
        thick = 0.18
        a0, a1 = x0 - (over if hips[0] else 0.12), x1 + (over if hips[1] else 0.12)
        r0, r1 = (x0 + hips[0] if hips[0] else a0), (x1 - hips[1] if hips[1] else a1)
        y0, y1 = eave - drop + thick, ridge + thick * 1.6
        p = self.loose(material)
        inner = ((a0 + a1) / 2, eave - 0.5, mid)
        a, b, c, d = (a0, y0, z0 - over), (a1, y0, z0 - over), (a1, y0, z1 + over), (a0, y0, z1 + over)
        e, f = (r0, y1, mid), (r1, y1, mid)
        point = r1 - r0 < 0.02
        p.face([a, b, f] if point else [a, b, f, e], color, centre=inner)
        p.face([c, d, e] if point else [c, d, e, f], color, centre=inner)
        for hip, ring in ((hips[0], [d, a, e]), (hips[1], [b, c, f])):
            if hip:
                p.face(ring, color, centre=inner)
            elif hip is not None and self.lod < 2:
                # The wall's own gable shows; the slopes end in a coping.
                for foot in ring[:2]:
                    self.loose(LIMESTONE).beam(tuple(foot), tuple(ring[2]), 0.3, 0.42, self.trim, side=(1, 0, 0))
        if hips[0] and hips[1]:
            p.face([a, b, c, d], (0.3, 0.3, 0.3), centre=(inner[0], ridge, mid))
        if crest and self.lod == 0 and not point:
            self.loose(TIMBER).beam((r0, y1, mid), (r1, y1, mid), 0.16, 0.2, IRON, side=(0, 0, 1))

    def banded_roof(self, x0, x1, z0, z1, eave, ridge, bands, material=LIMESTONE):
        """A gabled roof along x of glazed tiles in level bands of colour, eave to ridge."""
        mid, half, over = (z0 + z1) / 2, (z1 - z0) / 2, 0.35
        p = self.loose(material)
        for sign in (-1, 1):
            def at(t):
                return eave - over + (ridge + over - eave) * t + 0.2, mid + sign * (half + over) * (1 - t)
            for k, color in enumerate(bands):
                (ya, za), (yb, zb) = at(k / len(bands)), at((k + 1) / len(bands))
                p.face([(x0 - 0.12, ya, za), (x1 + 0.12, ya, za), (x1 + 0.12, yb, zb), (x0 - 0.12, yb, zb)], color,
                       centre=(0, eave - 5, mid))
            if self.lod < 2:
                for x in (x0 - 0.12, x1 + 0.12):
                    ya, za = at(0)
                    yb, zb = at(1)
                    p.beam((x, ya, za), (x, yb, zb), 0.3, 0.42, self.trim, side=(1, 0, 0))

    def pyramid(self, x0, x1, z0, z1, y0, y1, material=SLATES, color=SLATE, over=0.35, finial=1.6):
        """A steep four-sided roof to a point."""
        centre = ((x0 + x1) / 2, y0, (z0 + z1) / 2)
        ring = [(x0 - over, y0, z0 - over), (x1 + over, y0, z0 - over), (x1 + over, y0, z1 + over), (x0 - over, y0, z1 + over)]
        p = self.loose(material)
        tip = (centre[0], y1, centre[2])
        for i in range(4):
            p.face([ring[i], ring[(i + 1) % 4], tip], color, centre=centre)
        p.face(ring, (0.3, 0.3, 0.3), centre=tip)
        self.finial(centre[0], centre[2], y1 - 0.2, finial)

    def dormer(self, x, y, z, look, width=1.5, height=1.9, depth=2.4, peak=1.3, color=None, roof=SLATES, tint=SLATE,
               kind="round", ornate=False):
        """A stone dormer whose front stands at (x, y, z) and looks `look` degrees round from +z."""
        if self.lod == 2 and width < 2:
            return
        half = width / 2
        c = color or self.trim
        with self.placed(x, y, z, look):
            solid = self.solid(LIMESTONE)
            profile = [(-half, 0), (half, 0), (half, height), (0, height + peak), (-half, height)]
            solid.hull([(a, b, -depth) for a, b in profile], [(a, b, 0) for a, b in profile], c)
            face = self.face(solid, 0, 0, 0, 1)
            self.light(face, 0, 0.45, width * 0.5, height * 0.78, kind, sill=ornate)
            for sign in (-1, 1):
                if self.lod < 2:
                    self.slope(roof, (sign * (half + 0.16), height - 0.12, 0.12), (sign * (half + 0.16), height - 0.12, -depth),
                               (0, height + peak, -depth), (0, height + peak, 0.12), 0.09, tint)
            if ornate and self.lod == 0:
                for sign in (-1, 1):
                    face.box(LIMESTONE, sign * half - 0.14, sign * half + 0.14, 0, height + 0.15, -0.05, 0.16, c)
                    self.pinnacle(sign * half, 0.03, height + 0.15, height + 1.25, 0.26, c)
                face.box(LIMESTONE, -half - 0.18, half + 0.18, height - 0.05, height + 0.15, -0.05, 0.22, c)
                self.pinnacle(0, 0, height + peak, height + peak + 0.9, 0.22, c)

    def pinnacle(self, x, z, y0, y1, width=0.5, color=None):
        """A slim shaft under a tall pyramid."""
        if self.lod == 2:
            return
        p, c, w = self.loose(LIMESTONE), color or self.trim, width / 2
        mid = y0 + (y1 - y0) * 0.45
        p.box(x - w, x + w, y0, mid, z - w, z + w, c)
        p.tube(x, z, [(mid, width * 0.85), (y1, 0.03)], 4, c, phase=math.pi / 4)

    def stack(self, x, z, y0, y1, width=1.3, depth=0.9, color=None, ornate=False):
        """A tall chimney stack with moulded bands."""
        p, c = self.loose(LIMESTONE), color or self.stone
        w, d = width / 2, depth / 2
        p.box(x - w, x + w, y0, y1, z - d, z + d, c)
        if self.lod == 2:
            return
        p.box(x - w - 0.12, x + w + 0.12, y1 - 0.35, y1 - 0.1, z - d - 0.12, z + d + 0.12, self.trim)
        if self.lod == 0:
            p.box(x - w + 0.15, x + w - 0.15, y1 - 0.02, y1 + 0.02, z - d + 0.15, z + d - 0.15, SHADOW)
            if ornate:
                middle = y0 + (y1 - y0) * 0.55
                p.box(x - w - 0.1, x + w + 0.1, middle, middle + 0.2, z - d - 0.1, z + d + 0.1, self.trim)
                # Lozenges of slate let into the stone.
                height = (y1 - 0.6 - middle - 0.4) / 2
                for sign in (-1, 1):
                    for y in (middle + 0.35 + height * 0.5, middle + 0.45 + height * 1.5):
                        a = min(w * 0.62, height * 0.45)
                        p.face([(x - a, y, z + sign * (d + 0.03)), (x, y - height * 0.45, z + sign * (d + 0.03)),
                                (x + a, y, z + sign * (d + 0.03)), (x, y + height * 0.45, z + sign * (d + 0.03))],
                               (0.3, 0.35, 0.43), centre=(x, y, z))

    def battlement(self, x0, x1, z0, z1, y, breast=0.9, merlon=0.75, thickness=0.4, pitch=1.7, sides="fbrl", color=None):
        """A breastwork and merlons on the edge of a rectangular roof; the plan is its outer line."""
        p, c = self.loose(LIMESTONE), color or self.stone
        t = thickness
        runs = {"f": (x0, x1, z1 - t, z1, 0), "b": (x0, x1, z0, z0 + t, 0), "r": (z0 + t, z1 - t, x1 - t, x1, 1), "l": (z0 + t, z1 - t, x0, x0 + t, 1)}
        for side in sides:
            a, b, lo, hi, turned = runs[side]

            def put(s0, s1, low, high):
                if turned:
                    p.box(lo, hi, low, high, s0, s1, c)
                else:
                    p.box(s0, s1, low, high, lo, hi, c)
            put(a, b, y, y + breast)
            if self.lod == 2:
                continue
            count = max(1, round((b - a) / pitch))
            step = (b - a) / count
            for k in range(count):
                m = a + step * (k + 0.5)
                put(m - step * 0.3, m + step * 0.3, y + breast, y + breast + merlon)

    def corbel_table(self, face, s0, s1, y, out=0.5, drop=0.9, pitch=1.0, color=None):
        """A row of plain corbels under a parapet; one slab in the coarser LODs."""
        c = color or self.trim
        if self.lod:
            if self.lod == 1:
                face.box(LIMESTONE, s0, s1, y - drop * 0.4, y, -0.05, out, c)
            return
        count = max(2, round((s1 - s0) / pitch))
        for k in range(count):
            s = s0 + (s1 - s0) * (k + 0.5) / count
            face.box(LIMESTONE, s - 0.17, s + 0.17, y - drop, y, -0.05, out * 0.85, c)
        face.box(LIMESTONE, s0, s1, y - 0.15, y, -0.05, out, c)

    def stepped_gable(self, x, z0, z1, eave, ridge, look, steps=6, thickness=0.6, rise=0.9, color=None):
        """Crow steps standing over the gable wall at `x`, whose ridge runs along x; `look` is +1 or -1 (its outside)."""
        p, c = self.loose(LIMESTONE), color or self.stone
        mid, half = (z0 + z1) / 2, (z1 - z0) / 2
        a, b = sorted((x + look * 0.1, x - look * thickness))
        count = steps if self.lod < 2 else 3
        for k in range(count):
            w, inner = half * (1 - k / count), half * (1 - (k + 1) / count) - 0.25
            y = eave + (ridge - eave) * k / count
            low, high = y - 0.4, y + (ridge - eave) / count + rise
            if k == count - 1 or self.lod == 2:
                p.box(a, b, low, high, mid - w, mid + w, c)
                continue
            # Only along the slope, so the gable's own windows stay in view.
            p.box(a, b, low, high, mid - w, mid - inner, c)
            p.box(a, b, low, high, mid + inner, mid + w, c)


def spread(low, high, count):
    """`count` places evenly between two lines, half a bay from each."""
    step = (high - low) / count
    return [low + step * (k + 0.5) for k in range(count)]

