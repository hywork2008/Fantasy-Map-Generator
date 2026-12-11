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


class RectOutline:
    """A rectangular plan: a front face `front` metres toward the field, a back face `back` metres inside, and
    flanks at a = +-half. The stations run in the same order as DOutline's, so lofts wind the same way."""

    def __init__(self, half, front, back):
        self.half, self.front, self.back = half, front, back
        self.stations = [("back", 0.0), ("corner", (1, -1)), ("corner", (1, 1)), ("corner", (-1, 1)), ("corner", (-1, -1))]
        depth = front + back
        self.pieces = [("back", -half, half), ("right", 0.0, depth), ("front", 0.0, 2 * half), ("left", 0.0, depth)]
        self.total = 4 * half + 2 * depth

    def point(self, station, d):
        kind, value = station
        if kind == "back":
            return (0.0, -self.back - d)
        sx, sy = value
        return (sx * (self.half + d), self.front + d if sy > 0 else -self.back - d)

    def lengths(self):
        out, s, previous = [], 0.0, None
        for station in self.stations:
            p = self.point(station, 0.0)
            if previous is not None:
                s += math.hypot(p[0] - previous[0], p[1] - previous[1])
            out.append(s)
            previous = p
        return out, self.total

    def piece_point(self, piece, s, d):
        h, b, f = self.half, self.back, self.front
        if piece == "back":
            base, normal = (-s, -b), (0.0, -1.0)
        elif piece == "right":
            base, normal = (h, -b + s), (1.0, 0.0)
        elif piece == "front":
            base, normal = (h - s, f), (0.0, 1.0)
        else:
            base, normal = (-h, f - s), (-1.0, 0.0)
        return (base[0] + normal[0] * d, base[1] + normal[1] * d), normal


class CircleOutline:
    """A round plan of radius r centred `centre` metres toward the field, from the back point round to it again."""

    def __init__(self, radius, centre, segments):
        self.r, self.c = radius, centre
        self.stations = [("arc", -math.pi / 2 + 2 * math.pi * k / segments) for k in range(segments)]
        self.total = 2 * math.pi * radius
        self.pieces = [("arc", 0.0, self.total)]

    def point(self, station, d):
        theta = station[1]
        return ((self.r + d) * math.cos(theta), self.c + (self.r + d) * math.sin(theta))

    def lengths(self):
        return [self.r * (st[1] + math.pi / 2) for st in self.stations], self.total

    def piece_point(self, piece, s, d):
        theta = -math.pi / 2 + s / self.r
        normal = (math.cos(theta), math.sin(theta))
        return ((self.r + d) * normal[0], self.c + (self.r + d) * normal[1]), normal

    def at(self, degrees):
        """Line length of the point at `degrees` (0 along +a, 90 straight toward the field)."""
        return self.r * (math.radians(degrees) + math.pi / 2)


class Shifted:
    """An outline moved `dx` metres along the curtain."""

    def __init__(self, outline, dx):
        self.outline, self.dx = outline, dx
        self.stations, self.pieces = outline.stations, outline.pieces

    def point(self, station, d):
        a, f = self.outline.point(station, d)
        return (a + self.dx, f)

    def lengths(self):
        return self.outline.lengths()

    def piece_point(self, piece, s, d):
        (a, f), normal = self.outline.piece_point(piece, s, d)
        return (a + self.dx, f), normal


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


RECESS_DEPTH = 0.5
# The Blender material of Assembly.trim, made by build.py before a part with a TRIM material builds its LODs.
TRIM_MATERIAL = "trim"


class Assembly:
    """One LOD built from closed solids, which window and loop recesses are carved into, plus details (merlons,
    corbels, piers) that stand on or against them. Recesses are cut into the wall to RECESS_DEPTH, never through:
    their reveals keep the masonry and their backs are dark, so the opening reads from any angle without alpha or
    see-through geometry."""

    def __init__(self):
        self.solids = []
        self.details = Builder()
        # Timberwork (hoardings, roofs) in the part's trim material: a second mesh `<name>-trim`.
        self.trim = Builder()

    def solid(self):
        builder = Builder()
        builder.cuts = []
        self.solids.append(builder)
        return builder

    def finish(self, name, material):
        objects = []
        for index, builder in enumerate(self.solids):
            # A loft closed to an apex leaves coincident vertices; weld them so the solid is closed.
            bmesh.ops.remove_doubles(builder.bm, verts=builder.bm.verts, dist=1e-4)
            cuts = builder.cuts
            obj = builder.finish(f"{name}-solid-{index}", material)
            carve(obj, cuts, material)
            objects.append(obj)
        if self.details.bm.faces:
            objects.append(self.details.finish(f"{name}-details", material))
        else:
            self.details.bm.free()
        target = objects[0]
        if len(objects) > 1:
            self._join(target, objects)
        target.name = name
        target.data.name = name
        for polygon in target.data.polygons:
            polygon.use_smooth = True
        target.data.set_sharp_from_angle(angle=math.radians(40))
        if self.trim.bm.faces:
            self.trim.finish(f"{name}-trim", bpy.data.materials[TRIM_MATERIAL])
        else:
            self.trim.bm.free()
        return target

    @staticmethod
    def _join(target, objects):
        with bpy.context.temp_override(
            active_object=target, object=target, selected_objects=objects, selected_editable_objects=objects
        ):
            bpy.ops.object.join()


def recess(builder, corners, normal):
    """Record a recess on a solid: a box from 8 corners (4 at the face's depth, 4 standing proud of it)."""
    builder.cuts.append((corners, normal))


def carve(obj, cuts, material):
    """Cut every recess out of a closed solid at once (exact boolean difference)."""
    if not cuts:
        return
    cutter = Builder()
    for corners, normal in cuts:
        before = len(cutter.bm.faces)
        cutter.box(corners, STONE)
        cutter.bm.faces.ensure_lookup_table()
        for face in list(cutter.bm.faces)[before:]:
            # The box face deepest in the wall becomes the dark back of the opening.
            if face.normal.dot(normal) < -0.9:
                for loop in face.loops:
                    loop[cutter.color] = SLIT
    tool = cutter.finish(f"{obj.name}-cutter", material)
    modifier = obj.modifiers.new("recesses", "BOOLEAN")
    modifier.operation = "DIFFERENCE"
    modifier.solver = "EXACT"
    modifier.object = tool
    modifier.use_self = True
    modifier.use_hole_tolerant = True
    modifier.material_mode = "TRANSFER"
    with bpy.context.temp_override(active_object=obj, object=obj):
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(tool)


def piece_recess(builder, outline, piece, s0, s1, y0, y1, depth=RECESS_DEPTH):
    """A recess in a straight or curved face of the outline between line lengths s0..s1 and heights y0..y1."""
    corners = []
    for y in (y0, y1):
        for s, d in ((s0, -depth), (s1, -depth), (s1, 0.3), (s0, 0.3)):
            corners.append(blender(outline.piece_point(piece, s, d)[0], y))
    n = outline.piece_point(piece, (s0 + s1) / 2, 0.0)[1]
    recess(builder, corners, Vector((n[0], -n[1], 0.0)))


def front_recess(builder, a0, a1, f, y0, y1, depth=RECESS_DEPTH):
    """A recess in a face of constant f facing the field."""
    corners = [blender((a, ff), y) for y in (y0, y1) for a, ff in ((a0, f - depth), (a1, f - depth), (a1, f + 0.3),
                                                                    (a0, f + 0.3))]
    recess(builder, corners, Vector((0.0, -1.0, 0.0)))


def flank_recess(builder, a, sign, f0, f1, y0, y1, depth=RECESS_DEPTH):
    """A recess in a face of constant a facing +a (sign 1) or -a (sign -1)."""
    a0, a1 = sorted((a - sign * depth, a + sign * 0.3))
    corners = [blender((aa, f), y) for y in (y0, y1) for aa, f in ((a0, f0), (a1, f0), (a1, f1), (a0, f1))]
    recess(builder, corners, Vector((float(sign), 0.0, 0.0)))


def loft(builder, outline, profile, colors=None, cap=True, base=False):
    """Sweep the (height, offset) profile around the outline; one face winding gives outward normals throughout.
    `colors` gives each profile segment's vertex colour (default stone); `cap` closes the top ring and `base` the bottom one, so a solid can be carved (Assembly)."""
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
                colors[i] if colors else STONE,
            )
    if base:
        bottom = rings[0]
        builder.face(
            bottom,
            [(v.co.x / TILE_METERS, v.co.y / TILE_METERS) for v in bottom],
            colors[0] if colors else STONE,
        )
    if not cap:
        return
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


def slit(builder, outline, piece, s, y0, y1, color=SLIT, solid=None):
    """A cross-shaped arrow loop: recessed into `solid` when given (LOD0), else a dark patch a few centimetres proud
    of the face."""
    mid = (y0 + y1) / 2
    if solid is not None:
        piece_recess(solid, outline, piece, s - 0.08, s + 0.08, y0, y1, 0.35)
        piece_recess(solid, outline, piece, s - 0.3, s + 0.3, mid - 0.08, mid + 0.08, 0.35)
        return
    block(builder, outline, piece, s - 0.08, s + 0.08, -0.02, 0.03, y0, y1, color)
    block(builder, outline, piece, s - 0.3, s + 0.3, -0.02, 0.03, mid - 0.08, mid + 0.08, color)


def cuboid(builder, a0, a1, f0, f1, y0, y1, color=STONE):
    """An axis-aligned box in plan coordinates (a along the curtain, f toward the field)."""
    corners = [blender((a, f), y) for y in (y0, y1) for a, f in ((a0, f0), (a1, f0), (a1, f1), (a0, f1))]
    builder.box(corners, color)


class CorbelledTower:
    """A late-medieval curtain tower, c. 1300-1450: battered talus with a roll cordon, a closed shaft pierced by
    cross-shaped arrow loops, and a crenellated parapet corbelled out over continuous machicolations. Subclasses
    give the plan (`outline`) and where the loops go (`loops`)."""

    STYLE = "late-medieval"
    KIND = "tower"
    WALK = 8.0
    CURTAIN = 2.6
    TALUS = 0.9
    TALUS_TOP = 2.8
    CORBEL_BASE = 12.6
    SHAFT_TOP = 13.3
    OVERHANG = 0.55
    INNER = -0.05
    PLATFORM = 14.2
    PARAPET_TOP = 15.0
    MERLON_TOP = 16.2
    LODS = {
        "lod0": {"arc": 48, "corbels": True, "merlons": True, "slits": True, "recess": True},
        "lod1": {"arc": 24, "corbels": False, "merlons": True, "slits": True},
        "lod2": {"arc": 12, "corbels": False, "merlons": False, "slits": False},
    }

    def profile(self, lod):
        cordon = self.TALUS_TOP
        base = [(0.0, self.TALUS), (cordon, 0.0)]
        if lod["corbels"]:
            base += [(cordon, 0.18), (cordon + 0.25, 0.18), (cordon + 0.25, 0.0), (self.SHAFT_TOP, 0.0),
                     (self.SHAFT_TOP, self.OVERHANG)]
        elif lod["merlons"]:
            base += [(cordon, 0.18), (cordon + 0.25, 0.18), (cordon + 0.25, 0.0), (self.CORBEL_BASE, 0.0),
                     (self.SHAFT_TOP, self.OVERHANG)]
        else:
            base += [(self.CORBEL_BASE, 0.0), (self.SHAFT_TOP, self.OVERHANG)]
        top = self.PARAPET_TOP if lod["merlons"] else (self.PARAPET_TOP + self.MERLON_TOP) / 2
        return base + [(top, self.OVERHANG), (top, self.INNER), (self.PLATFORM, self.INNER)]

    def shaft(self, assembly, outline, lod):
        """Loft, corbels, merlons and loops of one shaft."""
        solid = assembly.solid()
        builder = assembly.details
        loft(solid, outline, self.profile(lod), base=True)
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
            for piece, s, y0, y1 in self.loops(outline):
                slit(builder, outline, piece, s, y0, y1, solid=solid if lod.get("recess") else None)

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        self.shaft(assembly, self.outline(lod), lod)
        return assembly.finish(name, material)

    def footprint(self, segments=48):
        """The plan at ground level (outside the talus), in the glTF frame: [x, z] with +z toward the field."""
        outline = self.outline({"arc": segments})
        return [[round(v, 3) for v in outline.point(st, self.TALUS)] for st in outline.stations]

    def half_width(self):
        return self.RADIUS

    def sockets(self):
        """Where the curtain meets the tower: left and right flanks, on the curtain centre line at walk height."""
        out = []
        for side, sign in (("left", -1), ("right", 1)):
            out.append({
                "name": f"socket-curtain-{side}",
                "kind": "curtain",
                "side": side,
                "position": [sign * self.half_width(), self.WALK, 0.0],
                "curtainWidth": self.CURTAIN,
                "walkHeight": self.WALK,
            })
        return out


class DTower(CorbelledTower):
    """Late-medieval D-shaped curtain tower: a semicircular drum projecting into the field."""

    PART_ID = "late-medieval.d-tower"
    RADIUS = 5.0
    CENTRE = 1.5
    BACK = 1.6

    def outline(self, lod):
        return DOutline(self.RADIUS, self.CENTRE, self.BACK, lod["arc"])

    def loops(self, outline):
        r = self.RADIUS
        return [("arc", math.radians(t) * r, 4.2, 5.8) for t in (35, 90, 145)] + [
            ("arc", math.radians(t) * r, 9.2, 10.8) for t in (62, 118)
        ]


class SquareTower(CorbelledTower):
    """Late-medieval square flanking tower: a rectangular shaft projecting into the field, a little taller than the
    D-shaped tower, with loops in the front and both flanks to rake the curtain."""

    PART_ID = "late-medieval.square-tower"
    RADIUS = 4.0
    FRONT = 6.0
    BACK = 1.6
    TALUS = 0.7
    CORBEL_BASE = 13.4
    SHAFT_TOP = 14.0
    OVERHANG = 0.45
    PLATFORM = 14.9
    PARAPET_TOP = 15.7
    MERLON_TOP = 16.9

    def outline(self, lod):
        return RectOutline(self.RADIUS, self.FRONT, self.BACK)

    def loops(self, outline):
        depth = self.FRONT + self.BACK
        flank = depth - 2.2
        return [
            ("front", self.RADIUS, 4.2, 5.8),
            ("front", self.RADIUS - 2.0, 9.6, 11.2),
            ("front", self.RADIUS + 2.0, 9.6, 11.2),
            ("right", flank, 6.8, 8.4),
            ("left", depth - flank, 6.8, 8.4),
        ]


class GateTower(CorbelledTower):
    """One flanking drum of the twin-tower gatehouse; taller and slimmer than the curtain towers."""

    RADIUS = 3.6
    CENTRE = 1.4
    BACK = 2.0
    # A slight batter: the talus must not narrow the passage between the drums.
    TALUS = 0.3
    TALUS_TOP = 2.4
    CORBEL_BASE = 14.0
    SHAFT_TOP = 14.7
    OVERHANG = 0.5
    PLATFORM = 15.4
    PARAPET_TOP = 16.2
    MERLON_TOP = 17.4

    def outline(self, lod):
        return DOutline(self.RADIUS, self.CENTRE, self.BACK, lod["arc"])

    def loops(self, outline):
        r = self.RADIUS
        return [("arc", math.radians(t) * r, 4.6, 6.2) for t in (50, 130)] + [
            ("arc", math.radians(90) * r, 9.6, 11.2)
        ]


class Gatehouse:
    """Late-medieval twin-tower gatehouse: two D-shaped drums flank a vaulted passage under a crenellated gate block
    whose front parapet is corbelled out as a machicolation over the gate."""

    PART_ID = "late-medieval.gatehouse"
    STYLE = "late-medieval"
    KIND = "gate"
    PASSAGE = 4.4
    SPRING = 3.8
    CROWN = 5.0
    BLOCK_TOP = 13.6
    WALK = 8.0
    CURTAIN = 2.6
    LODS = {
        "lod0": {"arc": 32, "corbels": True, "merlons": True, "slits": True, "vault": True, "recess": True},
        "lod1": {"arc": 16, "corbels": False, "merlons": True, "slits": True, "vault": True},
        "lod2": {"arc": 8, "corbels": False, "merlons": False, "slits": False, "vault": False},
    }

    def __init__(self):
        self.tower = GateTower()
        self.offset = self.PASSAGE / 2 + self.tower.RADIUS

    def towers(self, lod):
        return [Shifted(self.tower.outline(lod), sign * self.offset) for sign in (-1, 1)]

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        builder = assembly.details
        for outline in self.towers(lod):
            self.tower.shaft(assembly, outline, lod)
        t = self.tower
        half, front, back = self.PASSAGE / 2, t.CENTRE, -t.BACK
        # The gate block over the passage; its sides are the drums' inner flanks.
        cuboid(builder, -half, half, back, front, self.CROWN, self.BLOCK_TOP)
        if lod["vault"]:
            # A stepped pointed vault from the springing to the crown.
            steps = ((self.SPRING, 0.3), (self.SPRING + 0.5, 0.75), (self.SPRING + 0.95, 1.3))
            for k, (y0, inset) in enumerate(steps):
                y1 = steps[k + 1][0] if k + 1 < len(steps) else self.CROWN
                for sign in (-1, 1):
                    a0, a1 = sorted((sign * half, sign * (half - inset)))
                    cuboid(builder, a0, a1, back, front, y0, y1)
        else:
            for sign in (-1, 1):
                a0, a1 = sorted((sign * half, sign * (half - 0.75)))
                cuboid(builder, a0, a1, back, front, self.SPRING, self.CROWN)
        overhang = t.OVERHANG if lod["corbels"] else 0.0
        parapet = self.BLOCK_TOP + 0.9
        cuboid(builder, -half, half, front - 0.5, front + overhang, self.BLOCK_TOP, parapet)
        cuboid(builder, -half, half, back, back + 0.5, self.BLOCK_TOP, parapet)
        if lod["corbels"]:
            count = 4
            for i in range(count):
                a = -half + self.PASSAGE * (i + 0.5) / count
                for k in range(3):
                    rise = 0.7 / 3
                    cuboid(builder, a - 0.21, a + 0.21, front - 0.02, front + overhang * (k + 1) / 3,
                           self.BLOCK_TOP - 0.7 + rise * k, self.BLOCK_TOP - 0.7 + rise * (k + 1))
        if lod["merlons"]:
            for f0, f1 in ((front - 0.5, front + overhang), (back, back + 0.5)):
                for i in range(2):
                    a = -half + self.PASSAGE * (i + 0.5) / 2
                    cuboid(builder, a - 0.5, a + 0.5, f0, f1, parapet, parapet + 1.2)
        return assembly.finish(name, material)

    def footprint(self, segments=32):
        """Both drums and the passage front, outside the talus, as one ring: [x, z] with +z toward the field."""
        t = self.tower
        right, left = (DOutline(t.RADIUS, t.CENTRE, t.BACK, segments) for _ in range(2))
        d = t.TALUS
        ring = [(-self.offset - t.RADIUS - d, -t.BACK - d), (self.offset + t.RADIUS + d, -t.BACK - d)]
        for station in right.stations:
            if station[0] == "arc":
                a, f = right.point(station, d)
                ring.append((a + self.offset, f))
        for station in left.stations:
            if station[0] == "arc":
                a, f = left.point(station, d)
                ring.append((a - self.offset, f))
        return [[round(a, 3), round(f, 3)] for a, f in ring]

    def sockets(self):
        width = self.offset + self.tower.RADIUS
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
            "passageWidth": round(self.PASSAGE - 2 * self.tower.TALUS, 3),
            "clearHeight": self.SPRING,
        })
        return out


def add_sockets(sockets):
    objects = []
    for socket in sockets:
        x, y, z = socket["position"]
        empty = bpy.data.objects.new(socket["name"], None)
        empty.empty_display_type = "ARROWS"
        empty.location = (x, -z, y)
        for key in ("kind", "side", "curtainWidth", "walkHeight", "passageWidth", "clearHeight"):
            if key in socket:
                empty[key] = socket[key]
        bpy.context.scene.collection.objects.link(empty)
        objects.append(empty)
    return objects
