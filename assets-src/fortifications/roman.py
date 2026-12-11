"""Roman town wall parts (classical antiquity, style `roman`): a square interval tower with a tiled pyramid roof and
a double-arched gate between two semicircular towers, in opus quadratum ashlar. Plan coordinates as in towers.py:
(a, f), a along the curtain, f toward the field; heights in metres above the footing.
"""

import math

from common import TILE_METERS  # noqa: F401  (UVs come from the shared builder at TILE_METERS)
from towers import (
    SLIT,
    STONE,
    Assembly,
    DOutline,
    RectOutline,
    Shifted,
    along,
    block,
    cuboid,
    front_recess,
    loft,
    piece_recess,
)

# Terracotta: multiplies the ashlar albedo on roof faces (the shared material tints by vertex colour).
ROOF = (1.0, 0.5, 0.36, 1.0)


def window(builder, outline, piece, s, y0, y1, width=0.9, solid=None):
    """A round-headed window with a narrower head: recessed into `solid` when given (LOD0), else a dark patch a few
    centimetres proud of the face."""
    head = y1 + width * 0.3
    if solid is not None:
        piece_recess(solid, outline, piece, s - width / 2, s + width / 2, y0, y1)
        piece_recess(solid, outline, piece, s - width * 0.33, s + width * 0.33, y1 - 0.05, head)
        return
    block(builder, outline, piece, s - width / 2, s + width / 2, -0.02, 0.03, y0, y1, SLIT)
    block(builder, outline, piece, s - width * 0.33, s + width * 0.33, -0.02, 0.03, y1, head, SLIT)


def front_window(builder, a, f, y0, y1, width=0.9, solid=None):
    """A round-headed window on a face of constant f (toward the field)."""
    head = y1 + width * 0.3
    if solid is not None:
        front_recess(solid, a - width / 2, a + width / 2, f, y0, y1)
        front_recess(solid, a - width * 0.33, a + width * 0.33, f, y1 - 0.05, head)
        return
    cuboid(builder, a - width / 2, a + width / 2, f - 0.02, f + 0.03, y0, y1, SLIT)
    cuboid(builder, a - width * 0.33, a + width * 0.33, f - 0.02, f + 0.03, y1, head, SLIT)


class RomanTower:
    """Roman square interval tower, 1st-3rd century: a plain ashlar shaft projecting a little into the field, an
    upper chamber lit by round-headed windows above the wall-walk, a moulded cornice and a tiled pyramid roof."""

    PART_ID = "roman.square-tower"
    STYLE = "roman"
    KIND = "tower"
    MATERIAL = "roman-ashlar"
    HALF = 3.0
    FRONT = 4.0
    BACK = 2.0  # FRONT + BACK = 2 HALF, so the roof closes to one apex
    WALK = 8.0
    CURTAIN = 2.4
    PLINTH = 0.25
    PLINTH_TOP = 0.6
    EAVE = 11.6
    CORNICE = 0.22
    CORNICE_TOP = 11.9
    APEX = 14.6
    LODS = {
        "lod0": {"plinth": True, "windows": True, "recess": True},
        "lod1": {"plinth": False, "windows": True},
        "lod2": {"plinth": False, "windows": False},
    }

    def outline(self, lod=None):
        return RectOutline(self.HALF, self.FRONT, self.BACK)

    def profile(self, lod):
        rows = [(0.0, self.PLINTH), (self.PLINTH_TOP, self.PLINTH), (self.PLINTH_TOP, 0.0)] if lod["plinth"] else [
            (0.0, 0.0)
        ]
        rows += [(self.EAVE, 0.0), (self.EAVE, self.CORNICE), (self.CORNICE_TOP, self.CORNICE),
                 (self.APEX, -self.HALF)]
        colors = [STONE] * (len(rows) - 2) + [ROOF]
        return rows, colors

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        solid, builder = assembly.solid(), assembly.details
        outline = self.outline()
        rows, colors = self.profile(lod)
        loft(solid, outline, rows, colors, cap=False, base=True)
        if lod["windows"]:
            cut = solid if lod.get("recess") else None
            depth = self.FRONT + self.BACK
            for s in (self.HALF - 1.4, self.HALF + 1.4):
                window(builder, outline, "front", s, 8.9, 10.3, solid=cut)
            # Flank windows look along the curtain, clear of its parapet.
            window(builder, outline, "right", depth - 1.6, 8.9, 10.3, solid=cut)
            window(builder, outline, "left", 1.6, 8.9, 10.3, solid=cut)
            window(builder, outline, "front", self.HALF, 4.2, 5.0, 0.35, solid=cut)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        outline = self.outline()
        return [[round(v, 3) for v in outline.point(st, self.PLINTH)] for st in outline.stations]

    def sockets(self):
        return [{
            "name": f"socket-curtain-{side}",
            "kind": "curtain",
            "side": side,
            "position": [sign * self.HALF, self.WALK, 0.0],
            "curtainWidth": self.CURTAIN,
            "walkHeight": self.WALK,
        } for side, sign in (("left", -1), ("right", 1))]


class RomanGate:
    """Roman double gate, Augustan type (Porta Palatina, Turin; Porta dei Borsari, Verona): two semicircular towers
    flank a facade pierced by two round-arched carriageways, with two galleries of round-headed windows above and a
    crenellated parapet."""

    PART_ID = "roman.gate"
    STYLE = "roman"
    KIND = "gate"
    MATERIAL = "roman-ashlar"
    ARCH = 4.0
    PIER = 1.2
    SIDE = 0.8
    RADIUS = 4.0
    CENTRE = 0.6
    BACK = 3.0
    PLINTH = 0.25
    SPRING = 4.4
    GALLERY = 9.4
    TOP = 12.2
    TOWER_TOP = 14.6
    WALK = 8.0
    CURTAIN = 2.4
    LODS = {
        "lod0": {"arc": 32, "steps": 8, "merlons": True, "windows": True, "plinth": True, "recess": True},
        "lod1": {"arc": 16, "steps": 4, "merlons": True, "windows": True, "plinth": False},
        "lod2": {"arc": 8, "steps": 0, "merlons": False, "windows": False, "plinth": False},
    }

    def __init__(self):
        self.half = self.ARCH + self.PIER / 2 + self.SIDE
        self.offset = self.half + self.RADIUS

    def tower_profile(self, lod):
        rows = [(0.0, self.PLINTH), (0.6, self.PLINTH), (0.6, 0.0)] if lod["plinth"] else [(0.0, 0.0)]
        top = self.TOWER_TOP if lod["merlons"] else self.TOWER_TOP + 0.55
        return rows + [(13.4, 0.0), (13.4, 0.18), (13.7, 0.18), (13.7, 0.0), (top, 0.0), (top, -0.55),
                       (13.9, -0.55)]

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        builder = assembly.details
        for sign in (-1, 1):
            outline = Shifted(DOutline(self.RADIUS, self.CENTRE, self.BACK, lod["arc"]), sign * self.offset)
            solid = assembly.solid()
            cut = solid if lod.get("recess") else None
            loft(solid, outline, self.tower_profile(lod), base=True)
            if lod["merlons"]:
                along(outline, 1.9, 0.95, lambda piece, s0, s1, o=outline: block(
                    builder, o, piece, s0, s1, -0.55, 0.0, self.TOWER_TOP, self.TOWER_TOP + 1.1))
            if lod["windows"]:
                for theta in (45, 90, 135):
                    window(builder, outline, "arc", math.radians(theta) * self.RADIUS, 9.6, 11.2, solid=cut)
                window(builder, outline, "arc", math.radians(90) * self.RADIUS, 5.2, 6.0, 0.35, solid=cut)
        half, front, back = self.half, self.CENTRE, -self.BACK
        crown = self.SPRING + self.ARCH / 2
        # Piers to the springing.
        for a0, a1 in ((-half, -half + self.SIDE), (-self.PIER / 2, self.PIER / 2), (half - self.SIDE, half)):
            cuboid(builder, a0, a1, back, front, 0.0, self.SPRING)
        # Each round arch: vertical strips filled from the intrados to the crown.
        r = self.ARCH / 2
        for centre in (-(self.PIER / 2 + r), self.PIER / 2 + r):
            steps = lod["steps"]
            if steps == 0:
                cuboid(builder, centre - r, centre + r, back, front, self.SPRING + r * 0.7, crown)
                continue
            for k in range(steps):
                x0, x1 = -r + 2 * r * k / steps, -r + 2 * r * (k + 1) / steps
                far = max(abs(x0), abs(x1))
                y0 = self.SPRING + math.sqrt(max(0.0, r * r - far * far))
                if crown - y0 > 0.02:
                    cuboid(builder, centre + x0, centre + x1, back, front, y0, crown)
        # The facade over the arches is a solid, so its gallery windows can be recessed.
        facade = assembly.solid()
        cuboid(facade, -half, half, back, front, crown, self.TOP)
        # Cornices between the storeys, and the galleries' windows.
        cuboid(builder, -half, half, front, front + 0.18, self.GALLERY - 0.2, self.GALLERY)
        cuboid(builder, -half, half, front, front + 0.18, self.TOP - 0.25, self.TOP)
        if lod["windows"]:
            count = 6
            for i in range(count):
                a = -half + 2 * half * (i + 0.5) / count
                cut = facade if lod.get("recess") else None
                front_window(builder, a, front, 7.1, 8.5, solid=cut)
                front_window(builder, a, front, 10.0, 11.3, solid=cut)
        cuboid(builder, -half, half, front - 0.6, front, self.TOP, self.TOP + 1.0)
        cuboid(builder, -half, half, back, back + 0.6, self.TOP, self.TOP + 1.0)
        if lod["merlons"]:
            count = 6
            for f0, f1 in ((front - 0.6, front), (back, back + 0.6)):
                for i in range(count):
                    a = -half + 2 * half * (i + 0.5) / count
                    cuboid(builder, a - 0.5, a + 0.5, f0, f1, self.TOP + 1.0, self.TOP + 2.1)
        return assembly.finish(name, material)

    def footprint(self, segments=32):
        d = self.PLINTH
        right = DOutline(self.RADIUS, self.CENTRE, self.BACK, segments)
        ring = [(-self.offset - self.RADIUS - d, -self.BACK - d), (self.offset + self.RADIUS + d, -self.BACK - d)]
        for station in right.stations:
            if station[0] == "arc":
                a, f = right.point(station, d)
                ring.append((a + self.offset, f))
        for station in right.stations:
            if station[0] == "arc":
                a, f = right.point(station, d)
                ring.append((a - self.offset, f))
        return [[round(a, 3), round(f, 3)] for a, f in ring]

    def sockets(self):
        width = self.offset + self.RADIUS
        out = [{
            "name": f"socket-curtain-{side}",
            "kind": "curtain",
            "side": side,
            "position": [sign * width, self.WALK, 0.0],
            "curtainWidth": self.CURTAIN,
            "walkHeight": self.WALK,
        } for side, sign in (("left", -1), ("right", 1))]
        out.append({
            "name": "socket-passage",
            "kind": "passage",
            "side": "centre",
            "position": [0.0, 0.0, 0.0],
            "passageWidth": round(2 * self.ARCH + self.PIER, 3),
            "clearHeight": self.SPRING,
            "lanes": 2,
        })
        return out
