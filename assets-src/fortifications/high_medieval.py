"""High-medieval town wall parts (c. 1000-1300, styles `high-medieval-square` and `high-medieval-round`): an
open-backed square tower and a round tower, a square gate tower and a gate between two round towers, all in coursed
rubble and crowned with timber hoardings under shingled roofs. Plan coordinates as in towers.py: (a, f), a along the
curtain, f toward the field; heights above the footing.

Timberwork goes to the Assembly's trim mesh in the shared `timber` material: hoarding walls of upright boards
on knee braces and beam ends, with shuttered loops, under roofs of shingles (the same boards, squeezed).
"""

import math

from common import TILE_METERS
from towers import (
    SLIT,
    Assembly,
    CircleOutline,
    RectOutline,
    Shifted,
    along,
    blender,
    block,
    cuboid,
    flank_recess,
    front_recess,
    loft,
    piece_recess,
    slit,
)

MATERIAL = "high-medieval-rubble"
TRIM = "timber"
BOARDS = (1.0, 1.0, 1.0, 1.0)
SHINGLES = (0.78, 0.76, 0.74, 1.0)
BEAMS = (0.72, 0.68, 0.64, 1.0)
# Shingles are the timber boards cut this many times shorter along the eave.
SHINGLE_SQUEEZE = 3.0
LODS_ROUND = {
    "lod0": {"arc": 40, "slits": True, "recess": True, "putlogs": True, "merlons": True, "steps": 8},
    "lod1": {"arc": 20, "slits": True, "recess": False, "putlogs": False, "merlons": True, "steps": 4},
    "lod2": {"arc": 10, "slits": False, "recess": False, "putlogs": False, "merlons": False, "steps": 0},
}


def hoarding_rows(top, out, hoard_top, apex_d, apex):
    """(height, offset) rows and per-segment kinds from the wall head: the hoarding's floor and board wall `out`
    metres proud, the eave, and a shingled roof to the apex."""
    rows = [(top, 0.0), (top, out), (hoard_top, out), (hoard_top, out + 0.25), (apex, apex_d)]
    return rows, ["floor", "boards", "shingles", "shingles"]


def hoarding(assembly, outline, lod, top, out, hoard_top, apex_d, apex, floor=True):
    """The timber crown in the trim mesh: board walls, roof, and on LOD0 beam ends, knee braces and shuttered
    loops. `floor` closes the hoarding underneath (an open-backed tower shows it from the town side)."""
    builder = assembly.trim
    rows, kinds = hoarding_rows(top, out, hoard_top, apex_d, apex)
    lengths, total = outline.lengths()
    n = len(outline.stations)
    rings = [[builder.bm.verts.new(blender(outline.point(st, d), y)) for st in outline.stations] for y, d in rows]
    slope = 0.0
    for i, kind in enumerate(kinds):
        (y0, d0), (y1, d1) = rows[i], rows[i + 1]
        run = math.hypot(y1 - y0, d1 - d0)
        v0, v1 = slope / TILE_METERS, (slope + run) / TILE_METERS
        slope += run
        for j in range(n):
            k = (j + 1) % n
            u0 = lengths[j] / TILE_METERS
            u1 = (lengths[j + 1] if j + 1 < n else total) / TILE_METERS
            if kind == "boards":
                # Upright boards: the tile's courses run up the wall.
                uvs = [(v0, u0), (v1, u0), (v1, u1), (v0, u1)]
                color = BOARDS
            elif kind == "shingles":
                q = SHINGLE_SQUEEZE
                uvs = [(u0 * q, v0), (u0 * q, v1), (u1 * q, v1), (u1 * q, v0)]
                color = SHINGLES
            else:
                uvs = [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]
                color = BEAMS
            builder.face([rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k]], uvs, color)
    if floor:
        bottom = rings[0]
        builder.face(bottom, [(v.co.x / TILE_METERS, v.co.y / TILE_METERS) for v in bottom], BEAMS)
    if not lod["putlogs"]:
        return
    along(outline, 1.2, 0.24, lambda piece, s0, s1: block(
        builder, outline, piece, s0, s1, -0.02, out + 0.12, top - 0.32, top - 0.02, BEAMS))

    def brace(piece, s0, s1):
        corners = []
        for y, d0, d1 in ((top - 1.5, -0.02, 0.16), (top - 0.32, out - 0.18, out - 0.02)):
            for s, d in ((s0, d0), (s1, d0), (s1, d1), (s0, d1)):
                corners.append(blender(outline.piece_point(piece, s, d)[0], y))
        builder.box(corners, BEAMS)

    along(outline, 2.4, 0.16, brace)
    loop_y0, loop_y1 = top + 0.55, top + 1.1
    along(outline, 2.4, 0.3, lambda piece, s0, s1: block(
        builder, outline, piece, s0, s1, out - 0.01, out + 0.03, loop_y0, loop_y1, SLIT))


def front_slit(solid, a, f, y0, y1):
    front_recess(solid, a - 0.08, a + 0.08, f, y0, y1, 0.35)
    mid = (y0 + y1) / 2
    front_recess(solid, a - 0.28, a + 0.28, f, mid - 0.08, mid + 0.08, 0.35)


def flank_slit(solid, a, sign, f, y0, y1):
    flank_recess(solid, a, sign, f - 0.08, f + 0.08, y0, y1, 0.35)
    mid = (y0 + y1) / 2
    flank_recess(solid, a, sign, f - 0.28, f + 0.28, mid - 0.08, mid + 0.08, 0.35)


def vault(builder, half, back, front, spring, crown, steps):
    """A round arch over a passage of width 2*half, as strips from the intrados to the crown."""
    r = half
    if steps == 0:
        cuboid(builder, -r, r, back, front, spring + r * 0.7, crown)
        return
    for k in range(steps):
        x0, x1 = -r + 2 * r * k / steps, -r + 2 * r * (k + 1) / steps
        far = max(abs(x0), abs(x1))
        y0 = spring + math.sqrt(max(0.0, r * r - far * far))
        if crown - y0 > 0.02:
            cuboid(builder, x0, x1, back, front, y0, crown)


def curtain_sockets(half):
    return [{
        "name": f"socket-curtain-{side}",
        "kind": "curtain",
        "side": side,
        "position": [round(sign * half, 3), 8.0, 0.0],
        "curtainWidth": 2.4,
        "walkHeight": 8.0,
    } for side, sign in (("left", -1), ("right", 1))]


def passage_socket(width, height):
    return {
        "name": "socket-passage",
        "kind": "passage",
        "side": "centre",
        "position": [0.0, 0.0, 0.0],
        "passageWidth": round(width, 3),
        "clearHeight": height,
    }


class OpenSquareTower:
    """High-medieval open-backed square tower (Carcassonne's inner circuit, many 12th-13th-century town walls): three
    rubble walls pierced by arrow loops, open toward the town so an attacker who took it found no cover, crowned by a
    timber hoarding on beam ends under a hipped shingle roof."""

    PART_ID = "high-medieval.square-tower"
    STYLE = "high-medieval-square"
    KIND = "tower"
    MATERIAL = MATERIAL
    TRIM = TRIM
    HALF = 3.5
    FRONT = 5.0
    BACK = 1.4
    WALL = 1.2
    TOP = 12.4
    OUT = 0.8
    HOARD_TOP = 14.2
    APEX = 17.6
    LODS = LODS_ROUND

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        details = assembly.details
        h, f, b, w = self.HALF, self.FRONT, self.BACK, self.WALL
        front = assembly.solid()
        cuboid(front, -h, h, f - w, f, 0.0, self.TOP)
        flanks = []
        for sign in (-1, 1):
            flank = assembly.solid()
            a0, a1 = sorted((sign * h, sign * (h - w)))
            cuboid(flank, a0, a1, -b, f - w, 0.0, self.TOP)
            flanks.append((sign, flank))
        if lod["slits"]:
            recess = lod["recess"]
            if recess:
                front_slit(front, 0.0, f, 4.0, 5.6)
                for a in (-1.8, 1.8):
                    front_slit(front, a, f, 8.4, 10.0)
                for sign, flank in flanks:
                    flank_slit(flank, sign * h, sign, f - 2.6, 6.2, 7.8)
            else:
                outline = RectOutline(h, f, b)
                for s, y0 in ((h, 4.0), (h - 1.8, 8.4), (h + 1.8, 8.4)):
                    slit(details, outline, "front", s, y0, y0 + 1.6)
                slit(details, outline, "right", b + f - 2.6, 6.2, 7.8)
                slit(details, outline, "left", 2.6, 6.2, 7.8)
        outline = RectOutline(h, f, b)
        hoarding(assembly, outline, lod, self.TOP, self.OUT, self.HOARD_TOP, -(f + b) / 2, self.APEX)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        outline = RectOutline(self.HALF, self.FRONT, self.BACK)
        return [[round(v, 3) for v in outline.point(st, 0.0)] for st in outline.stations]

    def sockets(self):
        return curtain_sockets(self.HALF)


class RoundTower:
    """High-medieval round tower (Philippe Auguste's walls, Avila, the Welsh town walls): a battered drum projecting
    into the field, arrow loops on its front half, and a timber hoarding under a conical shingle roof."""

    PART_ID = "high-medieval.round-tower"
    STYLE = "high-medieval-round"
    KIND = "tower"
    MATERIAL = MATERIAL
    TRIM = TRIM
    RADIUS = 4.2
    CENTRE = 2.0
    TALUS = 0.6
    TALUS_TOP = 2.0
    TOP = 12.6
    OUT = 0.9
    HOARD_TOP = 14.4
    APEX = 18.6
    LODS = LODS_ROUND

    def outline(self, lod):
        return CircleOutline(self.RADIUS, self.CENTRE, lod["arc"])

    def drum(self, assembly, outline, lod):
        solid = assembly.solid()
        loft(solid, outline, [(0.0, self.TALUS), (self.TALUS_TOP, 0.0), (self.TOP, 0.0)], base=True)
        if lod["slits"]:
            circle = outline.outline if isinstance(outline, Shifted) else outline
            loops = [(30, 4.2), (90, 4.2), (150, 4.2), (60, 8.6), (120, 8.6)]
            for degrees, y0 in loops:
                s = circle.at(degrees)
                if lod["recess"]:
                    piece_recess(solid, outline, "arc", s - 0.08, s + 0.08, y0, y0 + 1.6, 0.35)
                    piece_recess(solid, outline, "arc", s - 0.28, s + 0.28, y0 + 0.72, y0 + 0.88, 0.35)
                else:
                    slit(assembly.details, outline, "arc", s, y0, y0 + 1.6)
        hoarding(assembly, outline, lod, self.TOP, self.OUT, self.HOARD_TOP, -self.RADIUS, self.APEX, floor=False)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        self.drum(assembly, self.outline(lod), lod)
        return assembly.finish(name, material)

    def footprint(self, segments=40):
        outline = CircleOutline(self.RADIUS, self.CENTRE, segments)
        return [[round(v, 3) for v in outline.point(st, self.TALUS)] for st in outline.stations]

    def sockets(self):
        return curtain_sockets(math.sqrt(self.RADIUS**2 - self.CENTRE**2))


class SquareGateTower:
    """High-medieval square gate tower (the tower gates of Provins, York's bars before their barbicans): the passage
    runs through a tall rubble tower straddling the curtain, under a round arch, with arrow loops above and a timber
    hoarding under a hipped shingle roof."""

    PART_ID = "high-medieval.gate-tower"
    STYLE = "high-medieval-square"
    KIND = "gate"
    MATERIAL = MATERIAL
    TRIM = TRIM
    HALF = 4.5
    FRONT = 4.5
    BACK = 3.5
    PASSAGE = 4.0
    SPRING = 3.6
    TOP = 13.2
    OUT = 0.8
    HOARD_TOP = 15.0
    APEX = 19.0
    LODS = LODS_ROUND

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        details = assembly.details
        h, f, b, p = self.HALF, self.FRONT, self.BACK, self.PASSAGE / 2
        crown = self.SPRING + p
        piers = []
        for sign in (-1, 1):
            pier = assembly.solid()
            a0, a1 = sorted((sign * h, sign * p))
            cuboid(pier, a0, a1, -b, f, 0.0, self.TOP)
            piers.append((sign, pier))
        head = assembly.solid()
        cuboid(head, -p, p, -b, f, crown, self.TOP)
        vault(details, p, -b, f, self.SPRING, crown, lod["steps"])
        if lod["slits"]:
            if lod["recess"]:
                for sign, pier in piers:
                    front_slit(pier, sign * 3.25, f, 5.0, 6.6)
                    front_slit(pier, sign * 3.25, f, 9.0, 10.6)
                    flank_slit(pier, sign * h, sign, 2.4, 9.0, 10.6)
                front_slit(head, 0.0, f, 9.0, 10.6)
            else:
                outline = RectOutline(h, f, b)
                for s, y0 in ((h - 3.25, 5.0), (h + 3.25, 5.0), (h - 3.25, 9.0), (h + 3.25, 9.0), (h, 9.0)):
                    slit(details, outline, "front", s, y0, y0 + 1.6)
        outline = RectOutline(h, f, b)
        hoarding(assembly, outline, lod, self.TOP, self.OUT, self.HOARD_TOP, -(f + b) / 2, self.APEX)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        outline = RectOutline(self.HALF, self.FRONT, self.BACK)
        return [[round(v, 3) for v in outline.point(st, 0.0)] for st in outline.stations]

    def sockets(self):
        return curtain_sockets(self.HALF) + [passage_socket(self.PASSAGE, self.SPRING)]


class TwinRoundGate:
    """High-medieval gate between two round towers (the Porte Narbonnaise's forerunners, the town gates of Avila):
    battered drums with hoardings and conical roofs flank a round-arched passage under a crenellated gate block."""

    PART_ID = "high-medieval.twin-round-gate"
    STYLE = "high-medieval-round"
    KIND = "gate"
    MATERIAL = MATERIAL
    TRIM = TRIM
    PASSAGE = 4.4
    SPRING = 3.8
    BLOCK_TOP = 12.0
    BACK = 2.0
    LODS = {
        "lod0": {"arc": 32, "slits": True, "recess": True, "putlogs": True, "merlons": True, "steps": 8},
        "lod1": {"arc": 16, "slits": True, "recess": False, "putlogs": False, "merlons": True, "steps": 4},
        "lod2": {"arc": 8, "slits": False, "recess": False, "putlogs": False, "merlons": False, "steps": 0},
    }

    class Drum(RoundTower):
        RADIUS = 3.8
        CENTRE = 1.2
        TALUS = 0.3
        TALUS_TOP = 1.6
        TOP = 13.0
        OUT = 0.8
        HOARD_TOP = 14.8
        APEX = 19.0

    def __init__(self):
        self.drum = self.Drum()
        self.offset = self.PASSAGE / 2 + self.drum.RADIUS

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        details = assembly.details
        d = self.drum
        for sign in (-1, 1):
            d.drum(assembly, Shifted(CircleOutline(d.RADIUS, d.CENTRE, lod["arc"]), sign * self.offset), lod)
        p, front, back = self.PASSAGE / 2, d.CENTRE, -self.BACK
        crown = self.SPRING + p
        # Side walls of the passage, closing the gap behind the drums.
        for sign in (-1, 1):
            a0, a1 = sorted((sign * p, sign * (p + 2.3)))
            cuboid(details, a0, a1, back, front, 0.0, self.BLOCK_TOP)
        vault(details, p, back, front, self.SPRING, crown, lod["steps"])
        head = assembly.solid()
        cuboid(head, -p, p, back, front, crown, self.BLOCK_TOP)
        if lod["slits"] and lod["recess"]:
            front_slit(head, 0.0, front, 8.0, 9.6)
        elif lod["slits"]:
            cuboid(details, -0.08, 0.08, front - 0.02, front + 0.03, 8.0, 9.6, (0.07, 0.065, 0.06, 1.0))
        cuboid(details, -p, p, front - 0.6, front, self.BLOCK_TOP, self.BLOCK_TOP + 1.0)
        cuboid(details, -p, p, back, back + 0.6, self.BLOCK_TOP, self.BLOCK_TOP + 1.0)
        if lod["merlons"]:
            for f0, f1 in ((front - 0.6, front), (back, back + 0.6)):
                for a in (-1.5, 0.0, 1.5):
                    cuboid(details, a - 0.5, a + 0.5, f0, f1, self.BLOCK_TOP + 1.0, self.BLOCK_TOP + 2.2)
        return assembly.finish(name, material)

    def footprint(self, segments=32):
        """Both drums outside the talus as one ring: the right drum from its back point round its outer side and
        front to its inner side, across the passage, then the left drum from its inner side round to its back."""
        d = self.drum
        circle = CircleOutline(d.RADIUS, d.CENTRE, segments)
        k = segments // 4
        points = [circle.point(st, d.TALUS) for st in circle.stations]  # counter-clockwise from the back point
        ring = [(a + self.offset, f) for a, f in points[: 3 * k + 1]]
        ring += [(a - self.offset, f) for a, f in points[k:] + points[:1]]
        return [[round(a, 3), round(f, 3)] for a, f in ring]

    def sockets(self):
        d = self.drum
        width = self.offset + math.sqrt(d.RADIUS**2 - d.CENTRE**2)
        return curtain_sockets(width) + [passage_socket(self.PASSAGE - 2 * d.TALUS, self.SPRING)]
