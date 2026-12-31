"""Building blocks of the fort's parts (run inside Blender).

Coordinates are the model's own: x right, y up, z toward the front (+z: the entrance, or the field for walls), metres.
Blender is z up with -y in front, so a point goes to Blender as (x, -z, y); the glTF export turns it back.

A `Part` holds closed solids that openings are cut into, and loose pieces that stand on or against them, each in one of
the shared materials. `finish` joins them into one mesh per material, cuts large faces into a grid and darkens the
vertices by the light that reaches them, so eaves, reveals and corners read without a texture of their own.
"""

import math
from contextlib import contextmanager

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

from common import TILE_METERS

ASHLAR = "masonry"
RUBBLE = "high-medieval-rubble"
TIMBER = "timber"
TILES = "roof-tile"
SLATES = "roof-slate"
PLASTER = "lime-plaster"
THATCH = "thatch"
KAWARA = "kawara"
SHIKKUI = "shikkui"
ISHIGAKI = "ishigaki"
LIMESTONE = "limestone"

WHITE = (1.0, 1.0, 1.0)
# Multipliers on the shared maps.
DRESSED = (1.22, 1.2, 1.16)
WORN = (0.82, 0.8, 0.76)
OAK = (0.78, 0.7, 0.62)
OLD_OAK = (0.55, 0.5, 0.45)
DOOR = (0.62, 0.5, 0.4)
IRON = (0.16, 0.17, 0.19)
HOLLOW = (0.05, 0.047, 0.045)


# The frame pieces are laid in (Blender axes): the last of `Part.placed`, or the model's own.
_FRAMES = [Matrix.Identity(4)]


def blender(x, y, z):
    return _FRAMES[-1] @ Vector((x, -z, y))


class Pieces:
    """A bmesh with real-scale UVs and a linear vertex colour."""

    def __init__(self, material):
        self.material = material
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.color = self.bm.loops.layers.float_color.new("Col")
        self.cuts = []

    def face(self, points, color=WHITE, upright=False, centre=None):
        """One planar face from MV points; its normal is turned away from `centre` when given."""
        verts = [self.bm.verts.new(blender(*p)) for p in points]
        return self.face_of(verts, color, upright, blender(*centre) if centre else None)

    def face_of(self, verts, color, upright=False, centre=None):
        face = self.bm.faces.new(verts)
        face.normal_update()
        if centre is not None and face.normal.dot(face.calc_center_median() - centre) < 0:
            face.normal_flip()
        self.map(face, color, upright)
        return face

    def map(self, face, color, upright=False):
        n = face.normal
        along = Vector((-n.y, n.x, 0.0))
        along = along.normalized() if along.length > 1e-3 else Vector((1, 0, 0))
        up = n.cross(along)
        if up.z < -1e-6 or (abs(up.z) <= 1e-6 and up.y > 0):
            up, along = -up, -along
        if self.material == TIMBER:
            # The grain runs along u: a beam's length, or up a boarded wall.
            size = [max(loop.vert.co.dot(d) for loop in face.loops) - min(loop.vert.co.dot(d) for loop in face.loops)
                    for d in (along, up)]
            if upright or size[1] > size[0]:
                along, up = up, -along
        for loop in face.loops:
            co = loop.vert.co
            loop[self.uv].uv = (co.dot(along) / TILE_METERS, co.dot(up) / TILE_METERS)
            loop[self.color] = (*color, 1.0)

    def hull(self, bottom, top, color=WHITE, upright=False):
        """A closed convex solid between two rings of MV points in matching order."""
        rings = [[self.bm.verts.new(blender(*p)) for p in ring] for ring in (bottom, top)]
        centre = sum((v.co for ring in rings for v in ring), Vector()) / (2 * len(bottom))
        self.face_of(rings[0], color, upright, centre)
        self.face_of(rings[1], color, upright, centre)
        n = len(bottom)
        for i in range(n):
            j = (i + 1) % n
            self.face_of([rings[0][i], rings[0][j], rings[1][j], rings[1][i]], color, upright, centre)

    def box(self, x0, x1, y0, y1, z0, z1, color=WHITE, upright=False):
        ring = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        self.hull([(x, y0, z) for x, z in ring], [(x, y1, z) for x, z in ring], color, upright)

    def beam(self, a, b, width, depth=None, color=OAK, side=(0.0, 0.0, 1.0)):
        """A squared timber from a to b, `width` across `side` x axis and `depth` along `side`."""
        a, b = Vector(a), Vector(b)
        depth = depth or width
        axis = (b - a).normalized()
        w = axis.cross(Vector(side))
        if w.length < 1e-3:
            w = axis.cross(Vector((1.0, 0.0, 0.0)))
        w = w.normalized() * width / 2
        d = axis.cross(w).normalized() * depth / 2
        ring = [-w - d, w - d, w + d, -w + d]
        self.hull([tuple(a + r) for r in ring], [tuple(b + r) for r in ring], color)

    def sheet(self, points, uvs, color=WHITE, up=True):
        """A grid of quads through rows of MV points with given (metres) UVs, facing up or down."""
        verts = [[self.bm.verts.new(blender(*p)) for p in row] for row in points]
        for i in range(len(points) - 1):
            for j in range(len(points[0]) - 1):
                corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
                ring = [verts[a][b] for a, b in corners]
                if (ring[0].co - ring[2].co).length < 1e-5:
                    continue
                face = self.bm.faces.new(ring)
                face.normal_update()
                if (face.normal.z > 0) != up:
                    face.normal_flip()
                for loop in face.loops:
                    a, b = corners[ring.index(loop.vert)]
                    loop[self.uv].uv = (uvs[a][b][0] / TILE_METERS, uvs[a][b][1] / TILE_METERS)
                    loop[self.color] = (*color, 1.0)

    def tube(self, x, z, rows, segments, color=WHITE, phase=0.0, squash=1.0, top=True, bottom=True):
        """A closed round (or polygonal) solid from (height, radius) rows, bottom up."""
        rings = []
        for y, r in rows:
            rings.append([self.bm.verts.new(blender(
                x + r * math.cos(phase + 2 * math.pi * k / segments), y,
                z + r * squash * math.sin(phase + 2 * math.pi * k / segments))) for k in range(segments)])
        distance = 0.0
        widest = max(r for _, r in rows)
        repeat = 2 * math.pi * widest / TILE_METERS
        for (y0, r0), (y1, r1), low, high in zip(rows, rows[1:], rings, rings[1:]):
            run = math.hypot(y1 - y0, r1 - r0)
            steep = abs(y1 - y0) >= abs(r1 - r0) * 0.2
            v0, v1 = (y0, y1) if steep and abs(r1 - r0) < abs(y1 - y0) * 0.35 else (distance, distance + run)
            distance += run
            for k in range(segments):
                j = (k + 1) % segments
                # Angle grows from +x toward +z, which is clockwise seen from above: this order faces out.
                face = self.bm.faces.new([low[j], low[k], high[k], high[j]])
                u0, u1 = -repeat * k / segments, -repeat * (k + 1) / segments
                uvs = [(u1, v0 / TILE_METERS), (u0, v0 / TILE_METERS), (u0, v1 / TILE_METERS), (u1, v1 / TILE_METERS)]
                for loop, uv in zip(face.loops, uvs):
                    loop[self.uv].uv = (uv[1], uv[0]) if self.material == TIMBER else uv
                    loop[self.color] = (*color, 1.0)
        if bottom:
            self.face_of(rings[0], color, centre=rings[0][0].co + Vector((0, 0, 1)))
        if top:
            self.face_of(rings[-1], color, centre=rings[-1][0].co - Vector((0, 0, 1)))

    def object(self, name, material):
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


class Face:
    """A vertical wall face: `s` runs to the right as one looks at it, `y` up, `d` out of it."""

    def __init__(self, part, solid, x, z, nx, nz):
        length = math.hypot(nx, nz)
        self.part, self.solid, self.frame = part, solid, _FRAMES[-1]
        self.x, self.z, self.nx, self.nz = x, z, nx / length, nz / length

    def at(self, s, y, d=0.0):
        return (self.x + self.nz * s + self.nx * d, y, self.z - self.nx * s + self.nz * d)

    @contextmanager
    def local(self):
        """Lay pieces in the frame this face was made in, wherever the caller stands."""
        _FRAMES.append(self.frame)
        try:
            yield
        finally:
            _FRAMES.pop()

    def prism(self, material, outline, d0, d1, color=WHITE, upright=False):
        with self.local():
            self.part.loose(material).hull(
                [self.at(s, y, d0) for s, y in outline], [self.at(s, y, d1) for s, y in outline], color, upright)

    def box(self, material, s0, s1, y0, y1, d0, d1, color=WHITE, upright=False):
        self.prism(material, [(s0, y0), (s1, y0), (s1, y1), (s0, y1)], d0, d1, color, upright)

    def cut(self, outline, depth, back=HOLLOW):
        """Cut `outline` into the solid behind this face, its back in the `back` colour."""
        self.solid.cuts.append((self, outline, depth, back))

    # Openings -------------------------------------------------------------------------------------------------

    def slit(self, s, y0, y1, cross=False):
        lod = self.part.lod
        if lod == 2:
            return
        if lod == 1:
            self.box(ASHLAR, s - 0.12, s + 0.12, y0, y1, -0.05, 0.03, HOLLOW)
            return
        self.cut([(s - 0.12, y0), (s + 0.12, y0), (s + 0.12, y1), (s - 0.12, y1)], 0.55)
        if cross:
            mid = y0 + (y1 - y0) * 0.55
            self.cut([(s - 0.32, mid - 0.08), (s + 0.32, mid - 0.08), (s + 0.32, mid + 0.08), (s - 0.32, mid + 0.08)],
                     0.55)
        for a, b, c, d in ((s - 0.34, s - 0.12, y0 - 0.12, y1 + 0.12), (s + 0.12, s + 0.34, y0 - 0.12, y1 + 0.12)):
            if cross:
                mid = y0 + (y1 - y0) * 0.55
                self.box(ASHLAR, a, b, c, mid - 0.08, -0.05, 0.035, DRESSED)
                self.box(ASHLAR, a, b, mid + 0.08, d, -0.05, 0.035, DRESSED)
            else:
                self.box(ASHLAR, a, b, c, d, -0.05, 0.035, DRESSED)

    def window(self, s, y, width, height, shutters=False, bars=False, cross=True, glazed=False):
        """A square-headed window with a dressed surround, `s` its middle and `y` its sill."""
        lod, a, b, top = self.part.lod, s - width / 2, s + width / 2, y + height
        if lod == 2:
            self.box(ASHLAR, a, b, y, top, -0.05, 0.03, HOLLOW)
            return
        if lod == 1:
            self.box(ASHLAR, a - 0.16, b + 0.16, y - 0.14, top + 0.2, -0.05, 0.05, DRESSED)
            self.box(ASHLAR, a, b, y, top, 0.0, 0.07, HOLLOW)
        else:
            self.cut([(a, y), (b, y), (b, top), (a, top)], 0.42)
            for side in (a - 0.18, b):
                self.box(ASHLAR, side, side + 0.18, y, top, -0.06, 0.05, DRESSED)
            self.box(ASHLAR, a - 0.26, b + 0.26, y - 0.16, y, -0.06, 0.13, DRESSED)
            self.box(ASHLAR, a - 0.26, b + 0.26, top, top + 0.24, -0.06, 0.07, DRESSED)
            if bars:
                count = max(2, round(width / 0.22))
                for k in range(1, count):
                    q = a + width * k / count
                    self.box(TIMBER, q - 0.018, q + 0.018, y, top, -0.16, -0.12, IRON)
                for k in (1, 2):
                    self.box(TIMBER, a, b, y + height * k / 3 - 0.018, y + height * k / 3 + 0.018, -0.17, -0.13, IRON)
            elif cross:
                self.box(ASHLAR, s - 0.06, s + 0.06, y, top, -0.24, -0.1, DRESSED)
                self.box(ASHLAR, a, b, y + height * 0.62, y + height * 0.62 + 0.11, -0.24, -0.1, DRESSED)
            if glazed:
                self.box(TIMBER, a, b, y, top, -0.32, -0.28, (0.13, 0.17, 0.18))
        if shutters:
            for x0, x1 in ((a - 0.2 - width / 2, a - 0.2), (b + 0.2, b + 0.2 + width / 2)):
                self.box(TIMBER, x0, x1, y, top, 0.02, 0.09, DOOR, upright=True)
                if lod == 0:
                    for k in (0.2, 0.8):
                        self.box(TIMBER, x0 + 0.03, x1 - 0.03, y + height * k - 0.04, y + height * k + 0.04, 0.09, 0.12,
                                 IRON)

    def arched(self, s, y, width, height, pointed=True, steps=5):
        """The outline of an arched opening `height` high to its crown."""
        r = width / 2
        rise = min(height * 0.6, width * (0.87 if pointed else 0.5))
        spring = y + height - rise
        points = [(s - r, y), (s + r, y)]
        for k in range(steps * 2 + 1):
            t = k / (steps * 2)
            if pointed:
                # Two arcs of radius `width`, each struck from the other springing.
                q = 1 - abs(2 * t - 1)
                angle = q * math.pi / 3
                x = width * math.cos(angle) - r
                points.append((s + (x if t <= 0.5 else -x), spring + rise * math.sin(angle) / math.sin(math.pi / 3)))
            else:
                angle = t * math.pi
                points.append((s + r * math.cos(angle), spring + rise * math.sin(angle)))
        return points

    def arch(self, s, y, width, height, pointed=True, ring=0.2, depth=0.45, back=HOLLOW, hood=True):
        """An arched recess with a dressed ring of voussoirs."""
        lod = self.part.lod
        if lod == 2:
            self.box(ASHLAR, s - width / 2, s + width / 2, y, y + height * 0.85, -0.05, 0.03, back)
            return
        steps = 2 if lod or width < 0.65 else 5 if width > 0.9 else 3
        inner = self.arched(s, y, width, height, pointed, steps)
        if lod == 1:
            self.prism(ASHLAR, self.arched(s, y, width + 2 * ring, height + ring, pointed, steps), -0.05, 0.05, DRESSED)
            self.prism(ASHLAR, inner, 0.0, 0.07, back)
            return
        self.cut(inner, depth, back)
        outer = self.arched(s, y, width + 2 * ring, height + ring, pointed, steps)
        n = len(inner)
        for i in range(1, n):
            j = (i + 1) % n
            quad = [inner[i], outer[i], outer[j], inner[j]]
            self.prism(ASHLAR, quad, -0.05, 0.05, DRESSED if i % 2 else (1.08, 1.06, 1.02))
        if hood:
            over = self.arched(s, y, width + 2 * ring + 0.16, height + ring + 0.08, pointed, steps)
            for i in range(2, n - 1):
                self.prism(ASHLAR, [outer[i], over[i], over[i + 1], outer[i + 1]], -0.05, 0.12, DRESSED)

    def lancets(self, s, y, width, height, lights=2):
        """A pointed window of `lights` lancets under one arch."""
        self.arch(s, y, width, height, back=(0.12, 0.15, 0.17))
        if self.part.lod == 0:
            for k in range(1, lights):
                q = s - width / 2 + width * k / lights
                self.box(ASHLAR, q - 0.055, q + 0.055, y, y + height * 0.72, -0.22, -0.08, DRESSED)
            self.box(ASHLAR, s - width / 2 - 0.24, s + width / 2 + 0.24, y - 0.16, y, -0.05, 0.14, DRESSED)

    def door(self, s, y, width, height, pointed=False, steps=0):
        """A boarded door in an arched, dressed doorway; `steps` stone steps lead down from its sill."""
        lod = self.part.lod
        self.arch(s, y, width, height, pointed=pointed, ring=0.26, depth=0.3, back=(0.2, 0.16, 0.13))
        if lod == 0:
            leaf = self.arched(s, y, width - 0.02, height - 0.01, pointed, 5)
            self.prism(TIMBER, leaf, -0.28, -0.2, DOOR, upright=True)
            for k in (0.18, 0.66):
                q = y + height * k
                self.box(TIMBER, s - width * 0.46, s + width * 0.4, q - 0.05, q + 0.05, -0.2, -0.17, IRON)
            self.box(TIMBER, s + width * 0.28, s + width * 0.36, y + height * 0.42, y + height * 0.5, -0.2, -0.14, IRON)
        elif lod == 1:
            self.prism(TIMBER, self.arched(s, y, width, height, pointed, 2), 0.02, 0.1, DOOR, upright=True)
        for k in range(steps):
            top = y - 0.17 * k
            self.box(ASHLAR, s - width / 2 - 0.35, s + width / 2 + 0.35, -1.0, top, -0.05, 0.3 * (k + 1), WORN)


class Part:
    def __init__(self, lod):
        self.lod = lod
        self.solids = []
        self.pieces = {}

    @contextmanager
    def placed(self, x, y, z, degrees=0.0):
        """Lay what follows in a frame of its own: moved to (x, y, z), turned counter-clockwise seen from above."""
        _FRAMES.append(_FRAMES[-1] @ Matrix.Translation((x, -z, y)) @ Matrix.Rotation(math.radians(degrees), 4, "Z"))
        try:
            yield
        finally:
            _FRAMES.pop()

    def solid(self, material):
        pieces = Pieces(material)
        self.solids.append(pieces)
        return pieces

    def loose(self, material):
        if material not in self.pieces:
            self.pieces[material] = Pieces(material)
        return self.pieces[material]

    def face(self, solid, x, z, nx, nz):
        return Face(self, solid, x, z, nx, nz)

    def faces(self, solid, x0, x1, z0, z1):
        """The four faces of a rectangular block: front (+z), back, right (+x), left; `s` = 0 at each middle."""
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        return (self.face(solid, mx, z1, 0, 1), self.face(solid, mx, z0, 0, -1),
                self.face(solid, x1, mz, 1, 0), self.face(solid, x0, mz, -1, 0))

    # Walls and roofs ------------------------------------------------------------------------------------------

    def quoins(self, x0, x1, z0, z1, y0, y1, proud=0.04):
        """Long and short dressed stones up the four corners."""
        if self.lod:
            return
        height, stones = 0.42, self.loose(ASHLAR)
        for cx, sx in ((x0, 1), (x1, -1)):
            for cz, sz in ((z0, 1), (z1, -1)):
                y, k = y0, 0
                while y + height <= y1 + 1e-6:
                    long, short = (0.7, 0.36) if k % 2 else (0.36, 0.7)
                    xs = sorted((cx - sx * proud, cx + sx * long))
                    zs = sorted((cz - sz * proud, cz + sz * short))
                    stones.box(xs[0], xs[1], y + 0.012, y + height - 0.012, zs[0], zs[1], DRESSED)
                    y, k = y + height, k + 1

    def band(self, x0, x1, z0, z1, y0, y1, proud, front=True):
        """A string course round a rectangular block."""
        if self.lod == 2:
            return
        p, color = self.loose(ASHLAR), DRESSED
        if front:
            p.box(x0 - proud, x1 + proud, y0, y1, z1 - 0.05, z1 + proud, color)
        p.box(x0 - proud, x1 + proud, y0, y1, z0 - proud, z0 + 0.05, color)
        p.box(x0 - proud, x0 + 0.05, y0, y1, z0 + 0.05, z1 - 0.05, color)
        p.box(x1 - 0.05, x1 + proud, y0, y1, z0 + 0.05, z1 - 0.05, color)

    def plinth(self, x0, x1, z0, z1, top=0.55, out=0.22, depth=2.0, material=RUBBLE):
        """The footing: battered masonry from `depth` below the ground to `top`."""
        self.loose(material).hull(
            [(x0 - out, -depth, z0 - out), (x1 + out, -depth, z0 - out), (x1 + out, -depth, z1 + out),
             (x0 - out, -depth, z1 + out)],
            [(x0 - out * 0.35, top, z0 - out * 0.35), (x1 + out * 0.35, top, z0 - out * 0.35),
             (x1 + out * 0.35, top, z1 + out * 0.35), (x0 - out * 0.35, top, z1 + out * 0.35)], WORN)

    def slope(self, material, eave0, eave1, ridge1, ridge0, thickness=0.16, color=WHITE):
        """A roof plane laid on the four corners given (its underside)."""
        a, b, c, d = (Vector(p) for p in (eave0, eave1, ridge1, ridge0))
        n = (b - a).cross(d - a).normalized()
        if n.y < 0:
            n = -n
        lift = n * thickness
        ring = [a, b, c, d]
        self.loose(material).hull([tuple(p) for p in ring], [tuple(p + lift) for p in ring], color)

    def ridge(self, material, a, b, radius=0.15, color=(0.9, 0.88, 0.85)):
        """Half-round ridge tiles, each lapping the next."""
        if self.lod == 2:
            return
        a, b = Vector(a), Vector(b)
        length = (b - a).length
        axis = (b - a).normalized()
        side = Vector((0, 1, 0)).cross(axis).normalized()
        up = axis.cross(side)
        count = max(1, round(length / 0.45)) if self.lod == 0 else 1
        segments = 4 if self.lod == 0 else 2
        for k in range(count):
            p, q = a + axis * (length * k / count), a + axis * (length * (k + 1) / count)
            r0, r1 = radius, radius * (0.88 if self.lod == 0 else 1)
            def ring(o, r):
                return [tuple(o + side * (r * 1.15 * math.cos(math.pi * i / segments)) +
                              up * (r * math.sin(math.pi * i / segments) - 0.02)) for i in range(segments + 1)]
            self.loose(material).hull(ring(p, r0), ring(q, r1), color)

    def gable_roof(self, material, x0, x1, z0, z1, eave, top, over=0.35, verge=0.3):
        """A roof with its ridge along x. `eave` is the wall head, `top` the ridge's outer height."""
        thickness = 0.16
        mid, half = (z0 + z1) / 2, (z1 - z0) / 2
        rise = top - thickness * 1.25 - eave
        drop = rise * over / half
        for sign in (-1, 1):
            z = mid + sign * (half + over)
            self.slope(material, (x0 - verge, eave - drop, z), (x1 + verge, eave - drop, z),
                       (x1 + verge, eave + rise, mid), (x0 - verge, eave + rise, mid), thickness)
            if self.lod == 0:
                # Rafter feet under the eaves, a fascia, and barge boards at the gables.
                count = max(2, round((x1 - x0) / 0.8))
                slope = rise / half
                for k in range(count + 1):
                    x = x0 + 0.1 + (x1 - x0 - 0.2) * k / count
                    self.loose(TIMBER).beam((x, eave - drop - 0.02, z - sign * 0.05),
                                            (x, eave + 0.25 * slope - 0.08, mid + sign * (half - 0.25)), 0.11, 0.13, OLD_OAK,
                                            side=(1.0, 0.0, 0.0))
            if self.lod < 2:
                for x in (x0 - verge + 0.03, x1 + verge - 0.03):
                    self.loose(TIMBER).beam((x, eave - drop - 0.07, z), (x, eave + rise - 0.07, mid), 0.07, 0.24, OAK,
                                            side=(1.0, 0.0, 0.0))
        self.ridge(material, (x0 - verge, eave + rise + thickness, mid), (x1 + verge, eave + rise + thickness, mid))

    def gabled_block(self, material, x0, x1, z0, z1, eave, top, base=0.0):
        """A closed block with gables at both ends, under `gable_roof` with the same figures."""
        solid = self.solid(material)
        mid = (z0 + z1) / 2
        peak = top - 0.16 * 1.25
        profile = [(z0, base), (z1, base), (z1, eave), (mid, peak), (z0, eave)]
        solid.hull([(x0, y, z) for z, y in profile], [(x1, y, z) for z, y in profile])
        return solid

    def hipped_roof(self, material, x0, x1, z0, z1, eave, top, over=0.3, thickness=0.14, inset=None):
        """Four slopes to a ridge along x (a point where the plan is square)."""
        ax0, ax1, az0, az1 = x0 - over, x1 + over, z0 - over, z1 + over
        mid = (az0 + az1) / 2
        half = (az1 - az0) / 2 if inset is None else inset
        rx0, rx1 = min(ax0 + half, (ax0 + ax1) / 2), max(ax1 - half, (ax0 + ax1) / 2)
        pieces = self.loose(material)
        centre = ((ax0 + ax1) / 2, eave, mid)
        a, b, c, d = (ax0, eave, az0), (ax1, eave, az0), (ax1, eave, az1), (ax0, eave, az1)
        p, q = (rx0, top, mid), (rx1, top, mid)
        pieces.face([a, b, q, p] if rx1 - rx0 > 0.01 else [a, b, p], centre=centre)
        pieces.face([c, d, p, q] if rx1 - rx0 > 0.01 else [c, d, p], centre=centre)
        pieces.face([d, a, p], centre=centre)
        pieces.face([b, c, q], centre=centre)
        pieces.face([a, b, c, d], (0.35, 0.33, 0.3), centre=(centre[0], top, mid))
        if self.lod == 0:
            t = self.loose(TIMBER)
            for m, n in ((a, b), (b, c), (c, d), (d, a)):
                t.beam(m, n, 0.1, 0.16, OAK)
        if rx1 - rx0 > 0.3:
            self.ridge(material, p, q)

    def crenels(self, x0, x1, z0, z1, y, breast=1.0, merlon=0.9, thickness=0.45, pitch=1.75, sides="fbrl"):
        """A breastwork and capped merlons on the edge of a rectangular roof; the plan is its outer line."""
        p = self.loose(ASHLAR)
        if self.lod == 2:
            breast, merlon = breast + merlon * 0.5, 0
        runs = {"f": (x0, x1, z1 - thickness, z1, 0), "b": (x0, x1, z0, z0 + thickness, 0),
                "r": (z0 + thickness, z1 - thickness, x1 - thickness, x1, 1),
                "l": (z0 + thickness, z1 - thickness, x0, x0 + thickness, 1)}
        for side in sides:
            a, b, c, d, turned = runs[side]
            def put(s0, s1, y0, y1, grow=0.0, color=WHITE):
                if turned:
                    p.box(c - grow, d + grow, y0, y1, s0, s1, color)
                else:
                    p.box(s0, s1, y0, y1, c - grow, d + grow, color)
            put(a, b, y, y + breast)
            if not merlon:
                continue
            length = b - a
            count = max(1, round(length / pitch))
            step = length / count
            for k in range(count):
                m = a + step * (k + 0.5)
                w = step * 0.3
                put(m - w, m + w, y + breast, y + breast + merlon)
                if self.lod == 0:
                    put(m - w - 0.05, m + w + 0.05, y + breast + merlon, y + breast + merlon + 0.1, 0.05, DRESSED)

    def corbels(self, face, s0, s1, y, out, drop=0.8, pitch=1.05, width=0.36):
        """Stepped corbels under a parapet that stands `out` metres proud of the face at height `y`."""
        if self.lod:
            return
        count = max(2, round((s1 - s0) / pitch))
        for k in range(count):
            s = s0 + (s1 - s0) * (k + 0.5) / count
            for i in range(3):
                face.box(ASHLAR, s - width / 2, s + width / 2, y - drop + drop * i / 3, y - drop + drop * (i + 1) / 3,
                         -0.05, out * (i + 1) / 3, DRESSED if i == 2 else WHITE)

    def chimney(self, x, z, base, top, width=1.0, depth=0.8):
        """A stone stack with a moulded cap and an open flue."""
        p = self.loose(ASHLAR)
        w, d = width / 2, depth / 2
        if self.lod == 2:
            p.box(x - w, x + w, base, top, z - d, z + d)
            return
        p.box(x - w, x + w, base, top - 0.32, z - d, z + d)
        p.box(x - w - 0.09, x + w + 0.09, top - 0.62, top - 0.48, z - d - 0.09, z + d + 0.09, DRESSED)
        # The head is a frame round the flue.
        c = 0.17
        for x0, x1, z0, z1 in ((x - w - 0.06, x + w + 0.06, z - d - 0.06, z - d + c),
                               (x - w - 0.06, x + w + 0.06, z + d - c, z + d + 0.06),
                               (x - w - 0.06, x - w + c, z - d + c, z + d - c),
                               (x + w - c, x + w + 0.06, z - d + c, z + d - c)):
            p.box(x0, x1, top - 0.32, top, z0, z1, DRESSED)
        p.face([(x - w + c, top - 0.31, z - d + c), (x + w - c, top - 0.31, z - d + c), (x + w - c, top - 0.31, z + d - c),
                (x - w + c, top - 0.31, z + d - c)], (0.05, 0.045, 0.04), centre=(x, base, z))

    def barrel(self, x, y, z, radius=0.32, height=0.85):
        p = self.loose(TIMBER)
        n = 12 if self.lod == 0 else 7
        p.tube(x, z, [(y, radius * 0.82), (y + height * 0.5, radius), (y + height, radius * 0.82)], n, OAK)
        if self.lod == 0:
            for t, r in ((0.16, 0.9), (0.38, 0.99), (0.62, 0.99), (0.84, 0.9)):
                p.tube(x, z, [(y + height * t - 0.025, radius * r + 0.015), (y + height * t + 0.025, radius * r + 0.015)],
                       n, IRON)

    # Finishing ------------------------------------------------------------------------------------------------

    def finish(self, name, materials, max_edge, ground=True):
        """One mesh object per material, named `<name>.<material>`."""
        groups = {}
        for index, pieces in enumerate(self.solids):
            cuts, material = pieces.cuts, pieces.material
            bmesh.ops.remove_doubles(pieces.bm, verts=pieces.bm.verts, dist=1e-4)
            obj = pieces.object(f"{name}-solid-{index}", materials[material])
            carve(obj, cuts, materials[material], material)
            groups.setdefault(material, []).append(obj)
        for material, pieces in self.pieces.items():
            if not pieces.bm.faces:
                pieces.bm.free()
                continue
            groups.setdefault(material, []).append(pieces.object(f"{name}-{material}", materials[material]))
        objects = []
        for material, members in sorted(groups.items()):
            target = members[0]
            if len(members) > 1:
                with bpy.context.temp_override(active_object=target, object=target, selected_objects=members,
                                               selected_editable_objects=members):
                    bpy.ops.object.join()
            target.name = f"{name}.{material}"
            target.data.name = target.name
            objects.append(target)
        for obj in objects:
            grid(obj, max_edge)
        shade(objects, ground)
        for obj in objects:
            mesh = obj.data
            mesh.shade_smooth()
            mesh.set_sharp_from_angle(angle=math.radians(35))
            mesh.color_attributes.active_color = mesh.color_attributes["Col"]
            mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")
        return objects


def carve(obj, cuts, material, material_id):
    """Cut every opening out of a closed solid at once (exact boolean difference)."""
    if not cuts:
        return
    cutter = Pieces(material_id)
    for face, outline, depth, back in cuts:
        before = len(cutter.bm.faces)
        with face.local():
            cutter.hull([face.at(s, y, -depth) for s, y in outline], [face.at(s, y, 0.3) for s, y in outline], DRESSED)
        cutter.bm.faces.ensure_lookup_table()
        out = face.frame.to_3x3() @ Vector((face.nx, -face.nz, 0))
        for f in list(cutter.bm.faces)[before:]:
            if f.normal.dot(out) < -0.9:
                for loop in f.loops:
                    loop[cutter.color] = (*back, 1.0)
    tool = cutter.object(f"{obj.name}-cutter", material)
    modifier = obj.modifiers.new("openings", "BOOLEAN")
    modifier.operation = "DIFFERENCE"
    modifier.solver = "EXACT"
    modifier.object = tool
    modifier.use_self = True
    modifier.use_hole_tolerant = True
    modifier.material_mode = "TRANSFER"
    with bpy.context.temp_override(active_object=obj, object=obj):
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    bpy.data.objects.remove(tool)


def grid(obj, max_edge):
    """Cut the mesh by axis planes `max_edge` apart, so the shading has vertices to live on; then triangles."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if max_edge:
        for axis in range(3):
            low = min(v.co[axis] for v in bm.verts)
            high = max(v.co[axis] for v in bm.verts)
            cuts = int((high - low) / max_edge)
            normal = Vector((0, 0, 0))
            normal[axis] = 1.0
            for i in range(1, cuts + 1):
                co = Vector((0, 0, 0))
                co[axis] = low + (high - low) * i / (cuts + 1)
                # Only faces larger than a cell are worth cutting: small pieces keep their few triangles.
                large = [f for f in bm.faces if f.calc_area() > max_edge * max_edge * 0.6]
                geom = list({v for f in large for v in f.verts}) + list({e for f in large for e in f.edges}) + large
                if geom:
                    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-4, plane_co=co, plane_no=normal)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(obj.data)
    bm.free()


def _hemisphere(count):
    golden = math.pi * (3 - math.sqrt(5))
    out = []
    for i in range(count):
        r = math.sqrt((i + 0.5) / count)
        out.append(Vector((r * math.cos(i * golden), r * math.sin(i * golden), math.sqrt(max(0.0, 1 - r * r)))))
    return out


RAYS = _hemisphere(40)
REACH = 1.5


def shade(objects, ground):
    """Darken each corner by the sky it cannot see, and by damp and splashed mud near the ground."""
    vertices, polygons = [], []
    for obj in objects:
        offset = len(vertices)
        vertices.extend(v.co.copy() for v in obj.data.vertices)
        polygons.extend([offset + i for i in p.vertices] for p in obj.data.polygons)
    tree = BVHTree.FromPolygons(vertices, polygons)
    for obj in objects:
        mesh = obj.data
        colors = mesh.color_attributes["Col"]
        known = {}
        for polygon in mesh.polygons:
            normal = polygon.normal
            frame = normal.to_track_quat("Z", "Y").to_matrix()
            centre = polygon.center
            for index in polygon.loop_indices:
                co = mesh.vertices[mesh.loops[index].vertex_index].co
                key = (round(co.x, 3), round(co.y, 3), round(co.z, 3), *(round(c, 2) for c in normal))
                value = known.get(key)
                if value is None:
                    # From just inside the face, so a corner is not blinded by the piece it touches.
                    start = co.lerp(centre, 0.04) + normal * 0.01
                    light = 0.0
                    for ray in RAYS:
                        direction = frame @ ray
                        if ground and direction.z < 0 <= start.z and -start.z / direction.z < REACH:
                            light += 0.25
                            continue
                        hit = tree.ray_cast(start, direction, REACH)
                        if hit[0] is None:
                            light += 1.0
                        else:
                            light += 0.35 * (hit[3] / REACH)
                    light /= len(RAYS)
                    value = 0.48 + 0.52 * light
                    value *= 1 + 0.09 * noise.noise(co * 0.55) + 0.05 * noise.noise(co * 2.1)
                    if ground and -0.1 <= co.z < 1.4:
                        value *= 1 - 0.2 * (1 - max(co.z, 0) / 1.4)
                    known[key] = value
                base = colors.data[index].color
                colors.data[index].color = (*(max(0.0, c * value) for c in base[:3]), 1.0)
