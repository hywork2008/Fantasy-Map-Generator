"""Water gates: where a river passes through a town wall (docs/plan/ce-meshless-water-gates.md).

- `<style>.water-arch-narrow|wide`: one arched bay over the river, from the middle of one pier to the middle of the
  next. Heights are above the WATER (y = 0); piers go down to the bed. The bay ends in a flat course at ARCH_TOP, on
  which the city editor sweeps the style's own curtain, so walk and battlements run on over the river.
- `<style>.water-tower`: the tower on each bank. Heights are above the wall's footing as in towers.py (walk at 8 m);
  its masonry goes on down to FOOT, below the river's surface.
- `water-gate.grate-*`, `.winch`, `.boom`: the grate let down in a bay, the roofed windlass over it on the walk, and
  one float of the boom that bars water too deep for a gate.
- `timber.water-bay`: the bay of a timber wall, on piles.

Plan coordinates as in towers.py: (a, f), a along the curtain, f toward the field.
"""

import math
import random

from mathutils import Vector

import artillery
import high_medieval
import late_roman
import roman
import timber
from timber import beam, hipped_roof, log_wall, plank, shade, upright
from towers import (
    STONE,
    Assembly,
    CircleOutline,
    RectOutline,
    SquareTower,
    along,
    blender,
    block,
    cuboid,
    loft,
)

DEPTH = 4.5
PIER = 1.2
BED = -4.0
CROWN = 4.4
ARCH_TOP = 5.9
WIDTHS = {"narrow": 5.8, "wide": 7.3}
# The grate runs in grooves this far toward the field from the wall's centre line.
GRATE_F = 0.9
FOOT = -6.0
WALK = 8.0
# Masonry the river wets is darker and greener.
DAMP = (0.58, 0.62, 0.52, 1.0)
DAMP_TOP = 0.45
BRICK = (1.0, 0.62, 0.48, 1.0)
IRON = (0.2, 0.2, 0.21, 1.0)
OAK = (0.5, 0.46, 0.41, 1.0)

SOURCES = [
    {"title": "Structurae · Pont des Trous, Tournai", "url": "https://structurae.net/fr/ouvrages/pont-des-trous"},
    {"title": "RTBF · Le Pont des Trous (sliding grilles)", "url": "https://www.rtbf.be/article/le-pont-des-trous-a-tournai-l-origine-de-son-nom-n-est-pas-celle-que-vous-croyez-11761158"},
    {"title": "Wikipedia · Koppelpoort, Amersfoort", "url": "https://en.wikipedia.org/wiki/Koppelpoort"},
    {"title": "Norwich City Walls Survey · Boom Towers", "url": "https://www.norwich.gov.uk/site/custom_scripts/citywalls/36/report.php"},
]
ARCH_LODS = {
    "lod0": {"steps": 16, "ring": True, "fine": True},
    "lod1": {"steps": 10, "ring": True, "fine": False},
    "lod2": {"steps": 4, "ring": False, "fine": False},
}


def arch_curve(form, r, steps):
    """(a, height) points of the intrados from the left springing to the right one, crowned at CROWN, and the outward
    direction at each."""
    points = []
    if form == "pointed":
        # Two arcs centred beyond the middle: a radius of 1.3 r.
        big, c = 1.3 * r, 0.3 * r
        rise = math.sqrt(big * big - c * c)
        end = math.acos(c / big)
        for k in range(steps // 2 + 1):
            t = end * k / (steps // 2)
            points.append((c - big * math.cos(t), big * math.sin(t), -math.cos(t), math.sin(t)))
        points += [(-a, y, -na, ny) for a, y, na, ny in reversed(points[:-1])]
    else:
        rise = r if form == "round" else 0.55 * r
        big = (r * r + rise * rise) / (2 * rise)
        half = math.asin(min(1.0, r / big))
        for k in range(steps + 1):
            t = -half + 2 * half * k / steps
            points.append((big * math.sin(t), rise - big + big * math.cos(t), math.sin(t), math.cos(t)))
    return [(a, CROWN - rise + y, na, ny) for a, y, na, ny in points]


def prism(builder, quad, f0, f1, color=STONE):
    """A box extruded along f from four (a, height) corners going round."""
    corners = [Vector((a, -f, y)) for f in (f0, f1) for a, y in quad]
    builder.box(corners, color)


def cutwater(builder, side, half, f, sign, form, lod):
    """Half of a pier's cutwater, on the bay's end `side`, facing `sign` along f, under a sloping cap."""
    inner, reach = side * (half - PIER / 2), 1.3
    edge = side * half
    if form == "round" and lod["fine"]:
        n = 5
        plan = [(edge - side * PIER / 2 * math.cos(math.pi / 2 * k / n), reach * math.sin(math.pi / 2 * k / n))
                for k in range(n + 1)]
    else:
        plan = [(inner, 0.0), (edge, reach)]
    for y0, y1, color in ((BED, DAMP_TOP, DAMP), (DAMP_TOP, 1.7, STONE)):
        for (a0, d0), (a1, d1) in zip(plan, plan[1:]):
            wedge(builder, edge, f, sign, (a0, d0), (a1, d1), y0, y1, color)
    for (a0, d0), (a1, d1) in zip(plan, plan[1:]):
        cap(builder, edge, f, sign, (a0, d0), (a1, d1), 1.7, 2.7)


def oriented(builder, points, color, inside):
    """One face from Blender-space points, turned to look away from `inside`."""
    verts = [builder.bm.verts.new(p) for p in points]
    normal = (points[1] - points[0]).cross(points[2] - points[0]).normalized()
    if normal.dot(sum(points, Vector()) / len(points) - inside) < 0:
        verts.reverse()
        points = list(reversed(points))
        normal = -normal
    u = Vector((-normal.y, normal.x, 0.0))
    u = u.normalized() if u.length > 1e-6 else Vector((1, 0, 0))
    v = normal.cross(u)
    builder.face(verts, [(p.dot(u) / 2.0, p.dot(v) / 2.0) for p in points], color)


def wedge(builder, edge, f, sign, p, q, y0, y1, color):
    """The outer wall of a cutwater between two plan points given as (a, distance from the face f)."""
    inside = blender((edge, f), (y0 + y1) / 2)
    a = [blender((p[0], f + sign * p[1]), y) for y in (y0, y1)]
    b = [blender((q[0], f + sign * q[1]), y) for y in (y0, y1)]
    oriented(builder, [a[0], b[0], b[1], a[1]], color, inside)


def cap(builder, edge, f, sign, p, q, y0, y1):
    inside = blender((edge, f), y0 - 1.0)
    top = blender((edge, f), y1)
    a, b = (blender((r[0], f + sign * r[1]), y0) for r in (p, q))
    oriented(builder, [a, b, top], STONE, inside)


class WaterArch:
    """One bay of a stone water gate: an arch between two piers with cutwaters, jamb grooves for its grate and a
    string course under the curtain it carries."""

    KIND = "water-gate"
    SOURCES = SOURCES
    LODS = ARCH_LODS
    FORM = "round"
    CUTWATER = "pointed"
    RING = 0.55
    RING_COLORS = ((0.8, 0.78, 0.75, 1.0), (0.64, 0.62, 0.6, 1.0))
    WIDTH = "narrow"

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        b = assembly.details
        half, face = WIDTHS[self.WIDTH] / 2, DEPTH / 2
        r = half - PIER / 2
        curve = arch_curve(self.FORM, r, lod["steps"])
        spring = curve[0][1]
        for side in (-1, 1):
            a0, a1 = sorted((side * r, side * half))
            cuboid(b, a0, a1, -face, face, BED, DAMP_TOP, DAMP)
            cuboid(b, a0, a1, -face, face, DAMP_TOP, ARCH_TOP)
            for sign in (-1, 1):
                cutwater(b, side, half, sign * face, sign, self.CUTWATER, lod)
            if lod["fine"]:
                # The two ribs of the groove the grate slides in.
                g0, g1 = sorted((side * r, side * (r - 0.14)))
                for f in (GRATE_F - 0.3, GRATE_F + 0.14):
                    cuboid(b, g0, g1, f, f + 0.16, BED, spring + 0.1)
                # Impost mouldings where the arch springs.
                i0, i1 = sorted((side * r, side * (r - 0.12)))
                for f0, f1 in ((-face - 0.06, GRATE_F - 0.34), (GRATE_F + 0.34, face + 0.06)):
                    cuboid(b, i0, i1, f0, f1, spring - 0.22, spring)
        for (a0, y0, *_), (a1, y1, *_) in zip(curve, curve[1:]):
            prism(b, [(a0, y0), (a1, y1), (a1, ARCH_TOP), (a0, ARCH_TOP)], -face, face)
        if lod["ring"]:
            for i, ((a0, y0, na0, ny0), (a1, y1, na1, ny1)) in enumerate(zip(curve, curve[1:])):
                key = lod["fine"] and i in (lod["steps"] // 2 - 1, lod["steps"] // 2)
                t = self.RING + (0.15 if key else 0.0)
                # The outer edge stays inside the bay, clear of the next one's.
                out0, out1 = (max(-half, min(half, a0 + na0 * t)), max(-half, min(half, a1 + na1 * t)))
                quad = [(a0, y0 - 0.01), (a1, y1 - 0.01), (out1, y1 + ny1 * t), (out0, y0 + ny0 * t)]
                color = self.RING_COLORS[i % 2]
                for f0, f1 in ((face - 0.5, face + 0.07), (-face - 0.07, -face + 0.5)):
                    prism(b, quad, f0, f1, color)
        if lod["ring"]:
            for f0, f1 in ((face - 0.1, face + 0.13), (-face - 0.13, -face + 0.1)):
                cuboid(b, -half, half, f0, f1, ARCH_TOP - 0.25, ARCH_TOP)
        # Assembly joins onto its first solid; an empty one has no faces to carve.
        return finish(assembly, name, material)

    def footprint(self, segments=None):
        half, face = WIDTHS[self.WIDTH] / 2, DEPTH / 2
        return [[half, -face], [half, face], [-half, face], [-half, -face]]

    def sockets(self):
        half = WIDTHS[self.WIDTH] / 2
        return timber.sockets(half, ARCH_TOP, DEPTH, (WIDTHS[self.WIDTH] - PIER, CROWN))


def finish(assembly, name, material):
    """An assembly without solids: its details are the part."""
    obj = assembly.details.finish(name, material)
    if assembly.trim.bm.faces:
        assembly.trim.finish(f"{name}-trim", timber_trim())
    else:
        assembly.trim.bm.free()
    return obj


def timber_trim():
    import bpy

    from towers import TRIM_MATERIAL

    return bpy.data.materials[TRIM_MATERIAL]


def arches(prefix, style, material, **shape):
    return [
        type(f"{prefix.title().replace('-', '')}WaterArch{width.title()}", (WaterArch,), {
            "PART_ID": f"{prefix}.water-arch-{width}", "STYLE": style, "MATERIAL": material, "WIDTH": width, **shape,
        })
        for width in WIDTHS
    ]


# ---- Bank towers ------------------------------------------------------------------------------------------------


def foundation(assembly, outline, offset, wing=None):
    """The tower's masonry carried down into the river, wet at its foot, and (`wing`) the stretch of wall that joins a
    round tower to the arch beside it."""
    b = assembly.details
    loft(b, outline, [(FOOT, offset + 0.12), (0.02, offset + 0.12)], [STONE])
    if wing:
        cuboid(b, -wing, wing, -DEPTH / 2, DEPTH / 2, FOOT, WALK)


class BankTower:
    KIND = "tower"
    SOURCES = SOURCES

    def sockets(self):
        return timber.sockets(self.HALF, WALK, DEPTH)

    def footprint(self, segments=None):
        outline = self.plan({"arc": 32})
        return [[round(v, 3) for v in outline.point(st, self.PLINTH)] for st in outline.stations]


class RomanWaterTower(BankTower, roman.RomanTower):
    """The Roman interval tower, deepened to stand on the bank beside the arch."""

    PART_ID = "roman.water-tower"
    HALF, FRONT, BACK = 3.4, 4.2, 2.6

    def plan(self, lod):
        return RectOutline(self.HALF, self.FRONT, self.BACK)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        solid, outline = assembly.solid(), self.outline()
        rows, colors = self.profile(lod)
        loft(solid, outline, rows, colors, cap=False, base=True)
        foundation(assembly, outline, self.PLINTH)
        if lod["windows"]:
            cut = solid if lod.get("recess") else None
            depth = self.FRONT + self.BACK
            for s in (self.HALF - 1.5, self.HALF + 1.5):
                roman.window(assembly.details, outline, "front", s, 8.9, 10.3, solid=cut)
            for piece, s in (("right", depth - 1.3), ("left", 1.3)):
                roman.window(assembly.details, outline, piece, s, 8.9, 10.3, solid=cut)
                roman.window(assembly.details, outline, piece, s, 3.6, 4.6, 0.35, solid=cut)
        return assembly.finish(name, material)


class LateRomanWaterTower(BankTower):
    """A square tower in opus mixtum with an upper storey of round-headed windows and square merlons."""

    PART_ID = "late-roman.water-tower"
    STYLE = "late-roman"
    MATERIAL = late_roman.MATERIAL
    HALF, FRONT, BACK, PLINTH = 3.6, 4.8, 2.6, 0.2
    LODS = late_roman.LateRomanGate.LODS

    def plan(self, lod):
        return RectOutline(self.HALF, self.FRONT, self.BACK)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        solid, outline = assembly.solid(), self.plan(lod)
        loft(solid, outline, late_roman.flat_top_profile(self.PLINTH, 12.2, 13.6, 12.8, lod), base=True)
        foundation(assembly, outline, self.PLINTH)
        if lod["merlons"]:
            along(outline, 2.0, 1.0, lambda piece, s0, s1: block(
                assembly.details, outline, piece, s0, s1, -0.6, 0.0, 13.6, 14.7))
        if lod["windows"]:
            cut = solid if lod.get("recess") else None
            depth = self.FRONT + self.BACK
            for s in (self.HALF - 1.6, self.HALF + 1.6):
                roman.window(assembly.details, outline, "front", s, 9.9, 11.4, solid=cut)
            for piece, s in (("right", depth - 1.4), ("left", 1.4)):
                roman.window(assembly.details, outline, piece, s, 9.9, 11.4, solid=cut)
                roman.window(assembly.details, outline, piece, s, 3.8, 4.8, 0.4, solid=cut)
        return assembly.finish(name, material)


class SquareWaterTower(BankTower):
    """A closed square rubble tower under a timber hoarding, with loops down onto the river."""

    PART_ID = "high-medieval.water-tower-square"
    STYLE = "high-medieval-square"
    MATERIAL = high_medieval.MATERIAL
    TRIM = high_medieval.TRIM
    HALF, FRONT, BACK, PLINTH = 3.4, 4.6, 2.6, 0.0
    TOP = 11.6
    LODS = high_medieval.LODS_ROUND

    def plan(self, lod):
        return RectOutline(self.HALF, self.FRONT, self.BACK)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        solid, outline = assembly.solid(), self.plan(lod)
        loft(solid, outline, [(0.0, 0.0), (self.TOP, 0.0)], base=True)
        foundation(assembly, outline, 0.0)
        if lod["slits"]:
            h, f = self.HALF, self.FRONT
            if lod["recess"]:
                high_medieval.front_slit(solid, 0.0, f, 4.0, 5.6)
                for a in (-1.7, 1.7):
                    high_medieval.front_slit(solid, a, f, 8.6, 10.2)
                for sign in (-1, 1):
                    high_medieval.flank_slit(solid, sign * h, sign, f - 1.2, 3.4, 5.0)
                    high_medieval.flank_slit(solid, sign * h, sign, f - 1.2, 8.6, 10.2)
            else:
                depth = f + self.BACK
                for piece, s, y0 in (("front", h, 4.0), ("front", h - 1.7, 8.6), ("front", h + 1.7, 8.6),
                                     ("right", depth - 1.2, 3.4), ("left", 1.2, 3.4),
                                     ("right", depth - 1.2, 8.6), ("left", 1.2, 8.6)):
                    high_medieval.slit(assembly.details, outline, piece, s, y0, y0 + 1.6)
        high_medieval.hoarding(assembly, outline, lod, self.TOP, 0.75, self.TOP + 1.8,
                               -(self.FRONT + self.BACK) / 2, self.TOP + 5.2)
        return assembly.finish(name, material)


class RoundWaterTower(BankTower, high_medieval.RoundTower):
    """The round tower of a high-medieval circuit, joined to the arch by the wall it stands in."""

    PART_ID = "high-medieval.water-tower-round"
    RADIUS, CENTRE, TALUS, TALUS_TOP = 3.8, 0.8, 0.3, 1.6
    HALF, PLINTH = 3.8, 0.3
    TOP, OUT, HOARD_TOP, APEX = 12.0, 0.8, 13.8, 17.8

    def plan(self, lod):
        return self.outline(lod)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        self.drum(assembly, self.outline(lod), lod)
        foundation(assembly, self.outline(lod), self.TALUS, self.HALF)
        return assembly.finish(name, material)


class LateMedievalWaterTower(BankTower, SquareTower):
    """The late-medieval machicolated square tower, on the bank."""

    PART_ID = "late-medieval.water-tower"
    RADIUS, FRONT, BACK, TALUS = 3.6, 4.8, 2.6, 0.25
    HALF, PLINTH = 3.6, 0.25
    CORBEL_BASE, SHAFT_TOP, PLATFORM, PARAPET_TOP, MERLON_TOP = 12.2, 12.8, 13.7, 14.5, 15.7

    def plan(self, lod):
        return self.outline(lod)

    def loops(self, outline):
        r, depth = self.RADIUS, self.FRONT + self.BACK
        return [("front", r, 4.2, 5.8), ("front", r - 1.8, 9.2, 10.8), ("front", r + 1.8, 9.2, 10.8),
                ("right", depth - 1.3, 3.6, 5.2), ("left", 1.3, 3.6, 5.2),
                ("right", depth - 1.3, 9.2, 10.8), ("left", 1.3, 9.2, 10.8)]

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        outline = self.outline(lod)
        self.shaft(assembly, outline, lod)
        foundation(assembly, outline, self.TALUS)
        return assembly.finish(name, material)


class ArtilleryWaterTower(BankTower, artillery.Roundel):
    """A smaller roundel whose low gun ports rake the river."""

    PART_ID = "artillery.water-tower"
    RADIUS, CENTRE, TALUS, TALUS_TOP, PARAPET = 4.4, 0.8, 0.35, 2.4, 1.5
    HALF, PLINTH = 4.4, 0.35
    PORTS = (25, 90, 155)
    EMBRASURES = (20, 90, 160)

    def plan(self, lod):
        return self.outline(lod)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        self.drum(assembly, self.outline(lod), lod)
        foundation(assembly, self.outline(lod), self.TALUS, self.HALF)
        return assembly.finish(name, material)


# ---- Fixtures ---------------------------------------------------------------------------------------------------


class Fixture:
    KIND = "fixture"
    STYLE = "water-gate"
    SOURCES = SOURCES
    LODS = {
        "lod0": {"sides": 8, "logs": True, "fine": True},
        "lod1": {"sides": 5, "logs": True, "fine": False},
        "lod2": {"sides": 4, "logs": False, "fine": False},
    }

    def sockets(self):
        return []


class Grate(Fixture):
    """An oak grate shod with iron. Heights are above its points; it is as high as the arch over the bed."""

    MATERIAL = "timber"
    HEIGHT = 5.6
    WIDTH = "narrow"

    def half(self):
        return (WIDTHS[self.WIDTH] - PIER) / 2 + 0.05

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        b, half = assembly.details, self.half()
        pitch = 0.42 if lod["fine"] else 0.6 if lod["logs"] else 1.2
        thick = 0.055 if lod["logs"] else 0.09
        n = round(2 * half / pitch)
        for i in range(n + 1):
            a = -half + 0.06 + (2 * half - 0.12) * i / n
            plank(b, a - thick, a + thick, -0.06, 0.06, 0.3, self.HEIGHT, "y", OAK)
            if lod["logs"]:
                point(b, a, thick + 0.012, 0.3)
        m = round((self.HEIGHT - 0.7) / (pitch * 1.25))
        for i in range(m + 1):
            y = 0.62 + (self.HEIGHT - 0.8) * i / m
            iron = i in (0, m)
            plank(b, -half, half, -0.1, 0.1 if iron else 0.02, y - thick, y + thick, "a", IRON if iron else OAK)
        return finish(assembly, name, material)

    def footprint(self, segments=None):
        half = self.half()
        return [[half, -0.1], [half, 0.1], [-half, 0.1], [-half, -0.1]]


def point(builder, a, r, y):
    """An iron shoe: a pyramid pointing down from height y."""
    ring = [blender((a + da * r, df * (r + 0.01)), y) for da, df in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    tip = blender((a, 0.0), 0.0)
    middle = sum(ring, Vector()) / 4
    for i in range(4):
        oriented(builder, [ring[i], ring[(i + 1) % 4], tip], IRON, middle)


class GrateNarrow(Grate):
    PART_ID = "water-gate.grate-narrow"


class GrateWide(Grate):
    PART_ID = "water-gate.grate-wide"
    WIDTH = "wide"


class Winch(Fixture):
    """The windlass that lifts a grate, under a shingled roof on four posts. Heights are above the wall-walk; the
    grate rises through the walk at GRATE_F."""

    PART_ID = "water-gate.winch"
    MATERIAL = timber.MATERIAL
    TRIM = timber.TRIM
    HALF, BACK, FRONT, EAVE = 2.0, -1.5, 1.5, 3.2

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        logs, trim, sides = assembly.details, assembly.trim, lod["sides"]
        h, b, f, eave = self.HALF, self.BACK, self.FRONT, self.EAVE
        for i, (a, ff) in enumerate(((-h, b), (h, b), (h, f), (-h, f))):
            upright(logs, a, ff, 0.13, -0.1, eave, sides, i, shade(0.86))
        for ff in (b, f):
            beam(logs, (-h - 0.25, ff, eave - 0.05), (h + 0.25, ff, eave - 0.05), 0.12, sides, 1)
        if lod["logs"]:
            # The head beam the ropes run over, on two cross beams.
            for a in (-h, h):
                beam(logs, (a, b, eave - 0.28), (a, f, eave - 0.28), 0.1, sides, 2)
            beam(logs, (-h, GRATE_F, eave - 0.45), (h, GRATE_F, eave - 0.45), 0.13, sides, 3)
            # The windlass: a drum between two trestles, turned with handspikes.
            for a in (-1.35, 1.35):
                for ff in (-1.05, -0.15):
                    beam(logs, (a, ff, -0.05), (a, -0.6, 1.2), 0.08, sides, 1)
            beam(logs, (-1.6, -0.6, 1.1), (1.6, -0.6, 1.1), 0.17, sides, 2, shade(0.95))
            ropes = (-0.9, 0.9)
            for a in ropes:
                beam(trim, (a, -0.45, 1.15), (a, GRATE_F - 0.05, eave - 0.32), 0.035, 4, 0, IRON)
                beam(trim, (a, GRATE_F + 0.05, eave - 0.35), (a, GRATE_F, -0.1), 0.035, 4, 0, IRON)
        if lod["fine"]:
            for a in (-0.9, 0.9):
                for k in range(3):
                    beam(logs, (a - 0.16 + 0.16 * k, -0.6, 0.915), (a - 0.16 + 0.16 * k, -0.6, 1.285), 0.21, sides, 0,
                         shade(0.55))
            for a in (-1.48, 1.48):
                for t in (20, 110):
                    c, s = math.cos(math.radians(t)) * 0.75, math.sin(math.radians(t)) * 0.75
                    beam(logs, (a, -0.6 - c, 1.1 - s), (a, -0.6 + c, 1.1 + s), 0.04, 6, 1)
            for a in (-h, h):
                for ff, d in ((b, 0.6), (f, -0.6)):
                    beam(logs, (a, ff, eave - 0.9), (a, ff + d, eave - 0.28), 0.06, sides, 1)
        hipped_roof(trim, h + 0.45, b - 0.45, f + 0.45, eave, eave + 1.35, 2.0)
        return finish(assembly, name, material)

    def footprint(self, segments=None):
        h = self.HALF
        return [[h, self.BACK], [h, self.FRONT], [-h, self.FRONT], [-h, self.BACK]]


class Boom(Fixture):
    """One float of a boom: a log bound with iron hoops, chained end to end with the next (PITCH metres apart).
    Heights are above the water."""

    PART_ID = "water-gate.boom"
    MATERIAL = timber.MATERIAL
    PITCH = 5.0
    LOG = 4.3

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        b, sides, half = assembly.details, lod["sides"], self.LOG / 2
        beam(b, (-half, 0.0, 0.06), (half, 0.0, 0.06), 0.42, sides, 1, shade(0.7))
        if lod["logs"]:
            for a in (-half + 0.3, half - 0.3):
                beam(b, (a - 0.07, 0.0, 0.06), (a + 0.07, 0.0, 0.06), 0.46, sides, 0, IRON)
        if lod["fine"]:
            # Three links between two logs, half of the middle one on each side.
            for side in (-1, 1):
                for k, a in enumerate((half + 0.12, self.PITCH / 2 - 0.02)):
                    link(b, side * a, 0.08, k % 2 == 0)
            # Iron spikes against a boat riding over the log.
            for i in range(6):
                a = -1.5 + 0.6 * i
                spike = [blender((a + da, df), 0.44) for da, df in ((-0.05, -0.05), (0.05, -0.05), (0.05, 0.05), (-0.05, 0.05))]
                top = blender((a, 0.0), 0.85)
                middle = sum(spike, Vector()) / 4
                for j in range(4):
                    oriented(b, [spike[j], spike[(j + 1) % 4], top], IRON, middle)
        return finish(assembly, name, material)

    def footprint(self, segments=None):
        h = self.PITCH / 2
        return [[h, -0.35], [h, 0.35], [-h, 0.35], [-h, -0.35]]


def link(builder, a, y, upright_link):
    """An oblong chain link 0.5 m long, standing or lying."""
    r, w, t = 0.25, 0.14, 0.055
    for s in (-1, 1):
        if upright_link:
            cuboid(builder, a - r, a + r, -t, t, y + s * w - t, y + s * w + t, IRON)
            cuboid(builder, a + s * r - t, a + s * r + t, -t, t, y - w, y + w, IRON)
        else:
            cuboid(builder, a - r, a + r, s * w - t, s * w + t, y - t, y + t, IRON)
            cuboid(builder, a + s * r - t, a + s * r + t, -w, w, y - t, y + t, IRON)


class TimberWaterBay:
    """The bay of a timber wall over a river: two rows of piles tied by braces and cap beams, a boarded walk at
    DECK and a breastwork of pointed logs. Heights are above the water."""

    PART_ID = "timber.water-bay"
    STYLE = "timber-towered"
    KIND = "water-gate"
    SOURCES = SOURCES
    MATERIAL = timber.MATERIAL
    TRIM = timber.TRIM
    WIDTH = 6.5
    DECK = 5.5
    HEAD = 4.3
    BACK, FRONT = -1.7, 1.0
    LODS = timber.LODS

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        logs, trim, rng = assembly.details, assembly.trim, random.Random(41)
        half, sides, b, f, deck = self.WIDTH / 2, lod["sides"], self.BACK, self.FRONT, self.DECK
        inner = half - 0.24
        for side in (-1, 1):
            for i, ff in enumerate((b, f)):
                upright(logs, side * inner, ff, 0.22, BED, deck - 0.2, sides, i, shade(0.72))
            if lod["logs"]:
                beam(logs, (side * inner, b, 0.6), (side * inner, f, 3.6), 0.1, sides, 2)
                # Struts from the piles to the head beam.
                for ff in (b, f):
                    beam(logs, (side * inner, ff, self.HEAD - 1.2), (side * (inner - 1.2), ff, self.HEAD), 0.1, sides, 3)
        for ff in (b, f):
            beam(logs, (-half, ff, self.HEAD), (half, ff, self.HEAD), 0.2, sides, 0)
            beam(logs, (-half, ff, deck - 0.24), (half, ff, deck - 0.24), 0.16, sides, 1)
        plank(trim, -half, half, b - 0.25, f, deck - 0.1, deck, "f")
        log_wall(logs, lod, rng, -half, half, f + 0.2, self.HEAD - 0.15, deck + 1.3)
        return finish(assembly, name, material)

    def footprint(self, segments=None):
        half = self.WIDTH / 2
        return [[half, self.BACK], [half, self.FRONT + 0.2], [-half, self.FRONT + 0.2], [-half, self.BACK]]

    def sockets(self):
        return timber.sockets(self.WIDTH / 2, self.DECK, self.FRONT - self.BACK, (self.WIDTH - 0.9, self.HEAD - 0.2))


PART_CLASSES = (
    *arches("roman", "roman", "roman-ashlar", CUTWATER="round", RING=0.7),
    *arches("late-roman", "late-roman", late_roman.MATERIAL, CUTWATER="round", RING=0.65,
            RING_COLORS=(BRICK, (0.86, 0.5, 0.38, 1.0))),
    *arches("high-medieval", "high-medieval-square", high_medieval.MATERIAL),
    *arches("late-medieval", "late-medieval", "masonry", FORM="pointed"),
    *arches("artillery", "artillery", artillery.MATERIAL, FORM="segmental", CUTWATER="round"),
    RomanWaterTower,
    LateRomanWaterTower,
    SquareWaterTower,
    RoundWaterTower,
    LateMedievalWaterTower,
    ArtilleryWaterTower,
    GrateNarrow,
    GrateWide,
    Winch,
    Boom,
    TimberWaterBay,
)
