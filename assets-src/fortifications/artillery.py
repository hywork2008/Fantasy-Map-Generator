"""Town wall parts of the gunpowder age (the age of exploration onward, style `artillery`) for towns that were not
refortified with bastions: a low, broad roundel (battery tower) and a gate between two smaller roundels, in
rusticated sandstone. Plan coordinates as in towers.py: (a, f), a along the curtain, f toward the field; heights
above the footing.

Walls are thick and low against shot: a steep battered footing under a roll cordon, gun ports (casemates) low in
the drum, and a thick rounded parapet cut by wide embrasures round an open gun platform.
"""

import math

from high_medieval import TwinRoundGate, passage_socket, vault
from towers import (
    SLIT,
    Assembly,
    CircleOutline,
    Shifted,
    block,
    cuboid,
    front_recess,
    loft,
    piece_recess,
)

MATERIAL = "rusticated-sandstone"
LODS = {
    "lod0": {"arc": 48, "recess": True, "ports": True, "cordon": True, "steps": 8},
    "lod1": {"arc": 24, "recess": False, "ports": True, "cordon": True, "steps": 4},
    "lod2": {"arc": 12, "recess": False, "ports": False, "cordon": False, "steps": 0},
}


def port(assembly, solid, outline, s, y0, y1, lod, width=0.8):
    """A gun port: a plain rectangular opening with straight reveals, dark at the back (LOD0), or a dark patch (LOD1).
    Town gun ports mostly splayed inward, behind the face, so nothing widens toward the field."""
    if lod["recess"]:
        piece_recess(solid, outline, "arc", s - width / 2, s + width / 2, y0, y1, 0.7)
    else:
        block(assembly.details, outline, "arc", s - width / 2, s + width / 2, -0.02, 0.03, y0, y1, SLIT)


class Roundel:
    """A low artillery roundel of c. 1450-1560 (the round towers of Nuremberg's walls, Schaffhausen's Munot, the
    battery towers added to medieval circuits): a broad drum barely higher than the curtain, so it offers shot a small
    target, with casemate gun ports sweeping the ditch and an open gun platform behind a thick rounded parapet with
    wide embrasures."""

    PART_ID = "artillery.roundel"
    STYLE = "artillery"
    KIND = "tower"
    MATERIAL = MATERIAL
    RADIUS = 6.0
    CENTRE = 2.5
    TALUS = 1.0
    TALUS_TOP = 3.0
    FACE_TOP = 10.0
    PARAPET = 2.0
    PLATFORM = 9.2
    WALK = 8.0
    CURTAIN = 3.0
    PORTS = (35, 90, 145)
    EMBRASURES = (8, 45, 90, 135, 172)
    LODS = LODS

    def outline(self, lod):
        return CircleOutline(self.RADIUS, self.CENTRE, lod["arc"])

    def profile(self, lod):
        top, p = self.FACE_TOP, self.PARAPET
        face = [(3.7, 0.0), (5.0, 0.0), (top - 0.4, 0.0)] if lod["recess"] else []
        # Extra rings bound the band of the gun ports and the foot of the parapet, so the cuts there leave the
        # tall faces of the drum whole (no smoothing streaks down the wall).
        return [(0.0, self.TALUS), (self.TALUS_TOP, 0.0), *face, (top, 0.0), (top + 0.4, -0.25), (top + 0.55, -0.8),
                (top + 0.45, -p + 0.2), (top + 0.2, -p), (self.PLATFORM, -p)]

    def drum(self, assembly, outline, lod):
        solid = assembly.solid()
        loft(solid, outline, self.profile(lod), base=True)
        circle = outline.outline if isinstance(outline, Shifted) else outline
        if lod["cordon"]:
            y = self.TALUS_TOP
            loft(assembly.details, outline, [(y - 0.05, -0.02), (y, 0.18), (y + 0.25, 0.18), (y + 0.3, -0.02)],
                 cap=False)
        if lod["ports"]:
            for degrees in self.PORTS:
                port(assembly, solid, outline, circle.at(degrees), 4.0, 4.7, lod)
        if lod["recess"]:
            for degrees in self.EMBRASURES:
                s = circle.at(degrees)
                piece_recess(solid, outline, "arc", s - 0.55, s + 0.55, self.FACE_TOP - 0.25, self.FACE_TOP + 1.0,
                             self.PARAPET + 0.4)
        return solid

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        self.drum(assembly, self.outline(lod), lod)
        return assembly.finish(name, material)

    def footprint(self, segments=48):
        outline = CircleOutline(self.RADIUS, self.CENTRE, segments)
        return [[round(v, 3) for v in outline.point(st, self.TALUS)] for st in outline.stations]

    def sockets(self):
        half = math.sqrt(self.RADIUS**2 - self.CENTRE**2)
        return [{
            "name": f"socket-curtain-{side}",
            "kind": "curtain",
            "side": side,
            "position": [round(sign * half, 3), self.WALK, 0.0],
            "curtainWidth": self.CURTAIN,
            "walkHeight": self.WALK,
        } for side, sign in (("left", -1), ("right", 1))]


class ArtilleryGate(TwinRoundGate):
    """A gate of the gunpowder age between two roundels (the roundel gates of Nuremberg's and Schaffhausen's
    refortifications, reduced): a round-arched passage under a low gate block whose thick parapet has one wide
    embrasure, flanked by drums with gun ports that sweep the approach."""

    PART_ID = "artillery.gate"
    STYLE = "artillery"
    KIND = "gate"
    MATERIAL = MATERIAL
    TRIM = None  # no timberwork, unlike the high-medieval gate it is built like
    PASSAGE = 4.4
    SPRING = 4.0
    BLOCK_TOP = 9.2
    BACK = 3.0
    LODS = LODS

    class Drum(Roundel):
        RADIUS = 5.0
        CENTRE = 1.5
        TALUS = 0.8
        TALUS_TOP = 2.6
        PORTS = (40, 90, 140)
        EMBRASURES = (30, 90, 150)

    def __init__(self):
        super().__init__()
        # The drums' battered footings stand clear of the passage.
        self.offset += self.drum.TALUS

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        details = assembly.details
        d = self.drum
        for sign in (-1, 1):
            d.drum(assembly, Shifted(CircleOutline(d.RADIUS, d.CENTRE, lod["arc"]), sign * self.offset), lod)
        p, front, back = self.PASSAGE / 2, d.CENTRE + 1.0, -self.BACK
        crown = self.SPRING + p
        # Side walls of the passage, closing the gap behind the drums.
        for sign in (-1, 1):
            a0, a1 = sorted((sign * p, sign * (p + 3.8)))
            cuboid(details, a0, a1, back, front, 0.0, self.BLOCK_TOP)
        vault(details, p, back, front, self.SPRING, crown, lod["steps"])
        head = assembly.solid()
        cuboid(head, -p, p, back, front, crown, self.BLOCK_TOP)
        if lod["recess"]:
            front_recess(head, -0.4, 0.4, front, crown + 1.3, crown + 2.0, 0.7)
        elif lod["ports"]:
            cuboid(details, -0.4, 0.4, front - 0.02, front + 0.03, crown + 1.3, crown + 2.0, SLIT)
        # A thick parapet on the gate block with one wide embrasure over the passage; a low breastwork behind.
        top = self.BLOCK_TOP
        span = p + 3.8
        for a0, a1 in ((-span, -0.6), (0.6, span)):
            cuboid(details, a0, a1, front - 1.6, front, top, top + 1.2)
        cuboid(details, -0.6, 0.6, front - 1.6, front, top, top + 0.5)
        cuboid(details, -span, span, back, back + 0.5, top, top + 1.0)
        return assembly.finish(name, material)

    def sockets(self):
        d = self.drum
        half = self.offset + math.sqrt(d.RADIUS**2 - d.CENTRE**2)
        return [{
            "name": f"socket-curtain-{side}",
            "kind": "curtain",
            "side": side,
            "position": [round(sign * half, 3), d.WALK, 0.0],
            "curtainWidth": d.CURTAIN,
            "walkHeight": d.WALK,
        } for side, sign in (("left", -1), ("right", 1))] + [passage_socket(self.PASSAGE, self.SPRING)]
