"""Late-Roman town wall parts (late antiquity and the early Middle Ages, style `late-roman`): a U-shaped tower
projecting far into the field and a gate between two square towers, in opus mixtum (stone bands laced with brick).
Plan coordinates as in towers.py: (a, f), a along the curtain, f toward the field; heights above the footing.
"""

import math

from roman import front_window, window
from towers import Assembly, DOutline, RectOutline, Shifted, along, block, cuboid, loft

MATERIAL = "late-roman-mixtum"


def flat_top_profile(plinth, shaft_top, parapet_top, platform, lod):
    """Plinth, plain shaft, a string course, a flush parapet and the platform behind it."""
    rows = [(0.0, plinth), (0.8, plinth), (0.8, 0.0)] if lod["plinth"] else [(0.0, 0.0)]
    top = parapet_top if lod["merlons"] else parapet_top + 0.55
    return rows + [(shaft_top, 0.0), (shaft_top, 0.15), (shaft_top + 0.25, 0.15), (shaft_top + 0.25, 0.0),
                   (top, 0.0), (top, -0.6), (platform, -0.6)]


class UTower:
    """Late-Roman U-shaped interval tower, 3rd-5th century (Le Mans, Lugo, the Theodosian Walls): long straight
    flanks and a semicircular front projecting far into the field so its loops sweep the curtain, an upper storey
    with round-headed windows for bolt-throwers, a flush parapet and square merlons."""

    PART_ID = "late-roman.u-tower"
    STYLE = "late-roman"
    KIND = "tower"
    MATERIAL = MATERIAL
    RADIUS = 4.5
    CENTRE = 4.0
    BACK = 1.8
    PLINTH = 0.3
    SHAFT_TOP = 13.0
    PARAPET_TOP = 14.4
    PLATFORM = 13.6
    MERLON_TOP = 15.5
    WALK = 8.0
    CURTAIN = 2.8
    LODS = {
        "lod0": {"arc": 40, "plinth": True, "merlons": True, "windows": True, "recess": True},
        "lod1": {"arc": 20, "plinth": False, "merlons": True, "windows": True},
        "lod2": {"arc": 10, "plinth": False, "merlons": False, "windows": False},
    }

    def outline(self, lod):
        return DOutline(self.RADIUS, self.CENTRE, self.BACK, lod["arc"])

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        solid, details = assembly.solid(), assembly.details
        outline = self.outline(lod)
        loft(solid, outline, flat_top_profile(self.PLINTH, self.SHAFT_TOP, self.PARAPET_TOP, self.PLATFORM, lod),
             base=True)
        if lod["merlons"]:
            along(outline, 2.0, 1.0, lambda piece, s0, s1: block(
                details, outline, piece, s0, s1, -0.6, 0.0, self.PARAPET_TOP, self.MERLON_TOP))
        if lod["windows"]:
            cut = solid if lod.get("recess") else None
            r = self.RADIUS
            for theta in (30, 90, 150):
                window(details, outline, "arc", math.radians(theta) * r, 10.6, 12.2, solid=cut)
            for theta in (60, 120):
                window(details, outline, "arc", math.radians(theta) * r, 4.6, 5.6, 0.4, solid=cut)
            # Flank windows look along the curtain from beyond its parapet.
            flank = self.BACK + self.CENTRE
            window(details, outline, "right", flank - 1.2, 10.6, 12.2, solid=cut)
            window(details, outline, "left", 1.2, 10.6, 12.2, solid=cut)
        return assembly.finish(name, material)

    def footprint(self, segments=40):
        outline = self.outline({"arc": segments})
        return [[round(v, 3) for v in outline.point(st, self.PLINTH)] for st in outline.stations]

    def sockets(self):
        return [{
            "name": f"socket-curtain-{side}",
            "kind": "curtain",
            "side": side,
            "position": [sign * self.RADIUS, self.WALK, 0.0],
            "curtainWidth": self.CURTAIN,
            "walkHeight": self.WALK,
        } for side, sign in (("left", -1), ("right", 1))]


class LateRomanGate:
    """Late-Roman gate between two square towers (Porta Nigra's plan reduced to one passage; the gates of Le Mans
    and the Theodosian Walls): a single round-arched passage in a recessed facade, a storey of windows over it and
    crenellated parapets throughout."""

    PART_ID = "late-roman.gate"
    STYLE = "late-roman"
    KIND = "gate"
    MATERIAL = MATERIAL
    PASSAGE = 4.4
    PIER = 0.6
    HALF = 4.0
    FRONT = 6.5
    BACK = 2.0
    FACADE = 1.5
    PLINTH = 0.3
    SPRING = 4.4
    TOP = 12.0
    SHAFT_TOP = 14.0
    PARAPET_TOP = 15.4
    PLATFORM = 14.6
    WALK = 8.0
    CURTAIN = 2.8
    LODS = {
        "lod0": {"steps": 8, "plinth": True, "merlons": True, "windows": True, "recess": True},
        "lod1": {"steps": 4, "plinth": False, "merlons": True, "windows": True},
        "lod2": {"steps": 0, "plinth": False, "merlons": False, "windows": False},
    }

    def __init__(self):
        self.inner = self.PASSAGE / 2 + self.PIER
        self.offset = self.inner + self.HALF

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        details = assembly.details
        for sign in (-1, 1):
            outline = Shifted(RectOutline(self.HALF, self.FRONT, self.BACK), sign * self.offset)
            solid = assembly.solid()
            loft(solid, outline, flat_top_profile(self.PLINTH, self.SHAFT_TOP, self.PARAPET_TOP, self.PLATFORM, lod),
                 base=True)
            if lod["merlons"]:
                along(outline, 2.0, 1.0, lambda piece, s0, s1, o=outline: block(
                    details, o, piece, s0, s1, -0.6, 0.0, self.PARAPET_TOP, self.PARAPET_TOP + 1.1))
            if lod["windows"]:
                cut = solid if lod.get("recess") else None
                for s in (self.HALF - 1.5, self.HALF + 1.5):
                    window(details, outline, "front", s, 10.8, 12.4, solid=cut)
                window(details, outline, "front", self.HALF, 4.6, 5.6, 0.4, solid=cut)
                depth = self.FRONT + self.BACK
                outer = "right" if sign > 0 else "left"
                window(details, outline, outer, depth - 2.0 if outer == "right" else 2.0, 10.8, 12.4, solid=cut)
        inner, front, back = self.inner, self.FACADE, -self.BACK
        r = self.PASSAGE / 2
        crown = self.SPRING + r
        for sign in (-1, 1):
            a0, a1 = sorted((sign * r, sign * inner))
            cuboid(details, a0, a1, back, front, 0.0, self.SPRING)
        steps = lod["steps"]
        if steps == 0:
            cuboid(details, -r, r, back, front, self.SPRING + r * 0.7, crown)
        for k in range(steps):
            x0, x1 = -r + 2 * r * k / steps, -r + 2 * r * (k + 1) / steps
            far = max(abs(x0), abs(x1))
            y0 = self.SPRING + math.sqrt(max(0.0, r * r - far * far))
            if crown - y0 > 0.02:
                cuboid(details, x0, x1, back, front, y0, crown)
        facade = assembly.solid()
        cuboid(facade, -inner, inner, back, front, crown, self.TOP)
        if lod["windows"]:
            cut = facade if lod.get("recess") else None
            for a in (-1.6, 0.0, 1.6):
                front_window(details, a, front, 8.0, 9.6, solid=cut)
        cuboid(details, -inner, inner, front, front + 0.15, self.TOP - 0.25, self.TOP)
        cuboid(details, -inner, inner, front - 0.7, front, self.TOP, self.TOP + 1.2)
        cuboid(details, -inner, inner, back, back + 0.7, self.TOP, self.TOP + 1.2)
        if lod["merlons"]:
            for f0, f1 in ((front - 0.7, front), (back, back + 0.7)):
                for a in (-1.8, 0.0, 1.8):
                    cuboid(details, a - 0.5, a + 0.5, f0, f1, self.TOP + 1.2, self.TOP + 2.3)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        p, h, o = self.PLINTH, self.HALF, self.offset
        ring = [
            (-(o + h + p), -self.BACK - p),
            (o + h + p, -self.BACK - p),
            (o + h + p, self.FRONT + p),
            (o - h - p, self.FRONT + p),
            (o - h - p, self.FACADE),
            (-(o - h - p), self.FACADE),
            (-(o - h - p), self.FRONT + p),
            (-(o + h + p), self.FRONT + p),
        ]
        return [[round(a, 3), round(f, 3)] for a, f in ring]

    def sockets(self):
        width = self.offset + self.HALF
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
            "passageWidth": self.PASSAGE,
            "clearHeight": self.SPRING,
        })
        return out
