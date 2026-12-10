"""Curtain towers. Plan coordinates (a, f): a along the curtain, f toward the field; the curtain centre line is
f = 0. Blender is Z-up, so a plan point maps to Blender (a, -f, height); the glTF export turns that into
(a, height, f), which is the project's frame: +Y up, +Z toward the field.
"""

import math

import bmesh
import bpy
from mathutils import Vector

from common import TILE_METERS

STONE = (1.0, 1.0, 1.0, 1.0)
SLIT = (0.07, 0.065, 0.06, 1.0)


class DOutline:
    """A D-shaped plan: a semicircular drum of radius r in front of straight flanks and a flat back."""

    def __init__(self, radius, centre, back, arc):
        self.r, self.c, self.b, self.arc = radius, centre, back, arc
        # Stations: back centre, right back corner, the drum from the right flank (0) to the left flank (pi),
        # left back corner. The ring closes back to the back centre.
        self.stations = [("back", 0.0), ("corner", 1.0)]
        self.stations += [("arc", math.pi * k / arc) for k in range(arc + 1)]
        self.stations += [("corner", -1.0)]
        flank = back + centre
        self.pieces = [
            ("back", -radius, radius),  # s measured from the left back corner, wrapping through the back centre
            ("right", 0.0, flank),
            ("arc", 0.0, math.pi * radius),
            ("left", 0.0, flank),
        ]
        self.total = 2 * radius + 2 * flank + math.pi * radius

    def point(self, station, d):
        kind, value = station
        r = self.r + d
        if kind == "back":
            return (0.0, -self.b - d)
        if kind == "corner":
            return (value * r, -self.b - d)
        return (r * math.cos(value), self.c + r * math.sin(value))

    def lengths(self):
        """Arc length at d = 0 of every station, plus the closing length."""
        out, s = [], 0.0
        previous = None
        for station in self.stations:
            p = self.point(station, 0.0)
            if previous is not None:
                if station[0] == "arc" and previous[0] == "arc":
                    s += self.r * (station[1] - previous[1])
                else:
                    q = self.point(previous, 0.0)
                    s += math.hypot(p[0] - q[0], p[1] - q[1])
            out.append(s)
            previous = station
        return out, self.total

    def piece_point(self, piece, s, d):
        """Point and outward normal at s metres along a straight or curved piece, offset d."""
        r = self.r
        if piece == "back":
            base, normal = (-s, -self.b), (0.0, -1.0)
        elif piece == "right":
            base, normal = (r, -self.b + s), (1.0, 0.0)
        elif piece == "left":
            base, normal = (-r, self.c - s), (-1.0, 0.0)
        else:
            theta = s / r
            base, normal = (r * math.cos(theta), self.c + r * math.sin(theta)), (math.cos(theta), math.sin(theta))
        return (base[0] + normal[0] * d, base[1] + normal[1] * d), normal


def blender(p, height):
    return Vector((p[0], -p[1], height))


class Builder:
    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.color = self.bm.loops.layers.color.new("Col")

    def face(self, verts, uvs, color):
        face = self.bm.faces.new(verts)
        for loop, uv in zip(face.loops, uvs):
            loop[self.uv].uv = uv
            loop[self.color] = color
        return face

    def box(self, corners, color):
        """A closed convex box from 4 bottom and 4 top corners in matching order, normals facing out."""
        centre = sum(corners, Vector()) / 8
        verts = [self.bm.verts.new(c) for c in corners]
        for quad in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            face = self.bm.faces.new([verts[i] for i in quad])
            face.normal_update()
            if face.normal.dot(face.calc_center_median() - centre) < 0:
                face.normal_flip()
            n = face.normal
            tangent = Vector((-n.y, n.x, 0.0))
            tangent = tangent.normalized() if tangent.length > 1e-6 else Vector((1, 0, 0))
            for loop in face.loops:
                co = loop.vert.co
                if abs(n.z) > 0.7:
                    loop[self.uv].uv = (co.x / TILE_METERS, co.y / TILE_METERS)
                else:
                    loop[self.uv].uv = ((co.x * tangent.x + co.y * tangent.y) / TILE_METERS, co.z / TILE_METERS)
                loop[self.color] = color

    def finish(self, name, material):
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for polygon in mesh.polygons:
            polygon.use_smooth = True
        mesh.set_sharp_from_angle(angle=math.radians(40))
        mesh.color_attributes.active_color = mesh.color_attributes["Col"]
        mesh.color_attributes.render_color_index = 0
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def loft(builder, outline, profile):
    """Sweep the (height, offset) profile around the outline; one face winding gives outward normals throughout."""
    lengths, total = outline.lengths()
    n = len(outline.stations)
    rings = [[builder.bm.verts.new(blender(outline.point(st, d), y)) for st in outline.stations] for y, d in profile]
    for i in range(len(profile) - 1):
        (y0, d0), (y1, d1) = profile[i], profile[i + 1]
        vertical = abs(y1 - y0) >= abs(d1 - d0)
        for j in range(n):
            k = (j + 1) % n
            s0, s1 = lengths[j], lengths[j + 1] if j + 1 < n else total
            u0, u1 = s0 / TILE_METERS, s1 / TILE_METERS
            if vertical:
                v0, v1 = y0 / TILE_METERS, y1 / TILE_METERS
            else:
                v0, v1 = d0 / TILE_METERS, d1 / TILE_METERS
            builder.face(
                [rings[i][j], rings[i + 1][j], rings[i + 1][k], rings[i][k]],
                [(u0, v0), (u0, v1), (u1, v1), (u1, v0)],
                STONE,
            )
    top = rings[-1]
    y, d = profile[-1]
    builder.face(
        list(reversed(top)),
        [(v.co.x / TILE_METERS, v.co.y / TILE_METERS) for v in reversed(top)],
        STONE,
    )


def along(outline, pitch, width, fn):
    """Call fn(piece, s0, s1) for blocks of `width` centred in each `pitch` of every straight or curved piece."""
    for piece, start, end in outline.pieces:
        length = end - start
        count = max(1, round(length / pitch))
        step = length / count
        for i in range(count):
            mid = start + step * (i + 0.5)
            fn(piece, mid - width / 2, mid + width / 2)


def block(builder, outline, piece, s0, s1, d0, d1, y0, y1, color=STONE):
    corners = []
    for y in (y0, y1):
        for s, d in ((s0, d0), (s1, d0), (s1, d1), (s0, d1)):
            corners.append(blender(outline.piece_point(piece, s, d)[0], y))
    builder.box(corners, color)


def slit(builder, outline, theta, y0, y1, color=SLIT):
    """A cross-shaped arrow loop on the drum, a few centimetres proud of the face, dark inside."""
    s = theta * outline.r
    block(builder, outline, "arc", s - 0.08, s + 0.08, -0.02, 0.03, y0, y1, color)
    mid = (y0 + y1) / 2
    block(builder, outline, "arc", s - 0.3, s + 0.3, -0.02, 0.03, mid - 0.08, mid + 0.08, color)


class DTower:
    """Late-medieval D-shaped curtain tower, c. 1300–1450: battered talus with a roll cordon, a closed drum
    pierced by cross-shaped arrow loops, and a crenellated parapet corbelled out over continuous machicolations."""

    PART_ID = "late-medieval.d-tower"
    STYLE = "late-medieval"
    RADIUS = 5.0
    CENTRE = 1.5
    BACK = 1.6
    WALK = 8.0
    CURTAIN = 2.6
    TALUS = 0.9
    CORBEL_BASE = 12.6
    SHAFT_TOP = 13.3
    OVERHANG = 0.55
    INNER = -0.05
    PLATFORM = 14.2
    PARAPET_TOP = 15.0
    MERLON_TOP = 16.2
    LODS = {
        "lod0": {"arc": 48, "corbels": True, "merlons": True, "slits": True},
        "lod1": {"arc": 24, "corbels": False, "merlons": True, "slits": True},
        "lod2": {"arc": 12, "corbels": False, "merlons": False, "slits": False},
    }

    def profile(self, lod):
        base = [(0.0, self.TALUS), (2.8, 0.0)]
        if lod["corbels"]:
            base += [(2.8, 0.18), (3.05, 0.18), (3.05, 0.0), (self.SHAFT_TOP, 0.0), (self.SHAFT_TOP, self.OVERHANG)]
        elif lod["merlons"]:
            base += [(2.8, 0.18), (3.05, 0.18), (3.05, 0.0), (self.CORBEL_BASE, 0.0), (self.SHAFT_TOP, self.OVERHANG)]
        else:
            base += [(self.CORBEL_BASE, 0.0), (self.SHAFT_TOP, self.OVERHANG)]
        top = self.PARAPET_TOP if lod["merlons"] else (self.PARAPET_TOP + self.MERLON_TOP) / 2
        return base + [(top, self.OVERHANG), (top, self.INNER), (self.PLATFORM, self.INNER)]

    def build_lod(self, name, lod, material):
        outline = DOutline(self.RADIUS, self.CENTRE, self.BACK, lod["arc"])
        builder = Builder()
        loft(builder, outline, self.profile(lod))
        if lod["corbels"]:
            # Three-step corbels carry the parapet; the open slots between them are the machicolations.
            def corbel(piece, s0, s1):
                steps = 3
                rise = (self.SHAFT_TOP - self.CORBEL_BASE) / steps
                for k in range(steps):
                    block(
                        builder, outline, piece, s0, s1, -0.02, self.OVERHANG * (k + 1) / steps,
                        self.CORBEL_BASE + rise * k, self.CORBEL_BASE + rise * (k + 1),
                    )

            along(outline, 1.15, 0.42, corbel)
        if lod["merlons"]:
            along(
                outline, 1.6, 0.95,
                lambda piece, s0, s1: block(
                    builder, outline, piece, s0, s1, self.INNER, self.OVERHANG, self.PARAPET_TOP, self.MERLON_TOP
                ),
            )
        if lod["slits"]:
            for theta in (35, 90, 145):
                slit(builder, outline, math.radians(theta), 4.2, 5.8)
            for theta in (62, 118):
                slit(builder, outline, math.radians(theta), 9.2, 10.8)
        return builder.finish(name, material)

    def footprint(self, segments=48):
        """The plan at ground level (outside the talus), in the glTF frame: [x, z] with +z toward the field."""
        outline = DOutline(self.RADIUS, self.CENTRE, self.BACK, segments)
        return [list(map(lambda v: round(v, 3), outline.point(st, self.TALUS))) for st in outline.stations]

    def sockets(self):
        """Where the curtain meets the tower: left and right flanks, on the curtain centre line at walk height."""
        out = []
        for side, sign in (("left", -1), ("right", 1)):
            out.append({
                "name": f"socket-curtain-{side}",
                "kind": "curtain",
                "side": side,
                "position": [sign * self.RADIUS, self.WALK, 0.0],
                "curtainWidth": self.CURTAIN,
                "walkHeight": self.WALK,
            })
        return out


def add_sockets(sockets):
    objects = []
    for socket in sockets:
        x, y, z = socket["position"]
        empty = bpy.data.objects.new(socket["name"], None)
        empty.empty_display_type = "ARROWS"
        empty.location = (x, -z, y)
        for key in ("kind", "side", "curtainWidth", "walkHeight"):
            empty[key] = socket[key]
        bpy.context.scene.collection.objects.link(empty)
        objects.append(empty)
    return objects
