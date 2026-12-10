"""High-fidelity reference: a 15th-century English jettied town house (end of a row), built without CE limits.

Sources (docs/plan/jetty-house-reference.md): Lady Row, Goodramgate, York (1316; RCHME York V, monument 222),
Abbey Lawn Cottages, Tewkesbury (C15; NHLE 1201209), 88 Church Street, Tewkesbury (late C15; NHLE 1205905).
Run: Blender --background --factory-startup --python jetty_town_house.py -- OUT_DIR [VIEWS]
x runs along the street front (0..W), y into the plot (front wall at y=0, jettied upper front at y=-J), z up.
"""
import math
import random
import sys

import bpy
import bmesh
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = ARGS[0] if ARGS else "/tmp/jetty-house"
VIEWS = (ARGS[1] if len(ARGS) > 1 else "street,aerial,gable,jetty").split(",")
rng = random.Random(1450)

# ---- Dimensions (metres) -------------------------------------------------------------------------------------
W = 4.2          # one-bay frontage (Lady Row bays ~3.5 m, Tewkesbury units one window bay)
D = 5.8          # depth of the front range (Lady Row: 18 ft = 5.5 m)
J = 0.5          # jetty projection, front only (18-24 in is usual)
PLINTH = 0.32    # stone sill wall
T = 0.2          # wall timber depth
G_TOP = 2.75     # top of ground-floor head beam / front jetty plate
JOIST = 0.18     # jetty joist depth (joists 2.75..2.93)
U0 = G_TOP + JOIST          # 2.93: underside of upper sill
U_SILL = 0.22               # upper sill (bressummer) depth
U1 = U0 + U_SILL            # 3.15: first-floor wall base
EAVE = 5.5                  # top of wall plate
PITCH = math.radians(50)
SPAN0, SPAN1 = -J, D        # eaves lines (front, back)
RIDGE_Y = (SPAN0 + SPAN1) / 2
RISE = (SPAN1 - SPAN0) / 2 * math.tan(PITCH)
RIDGE_Z = EAVE + RISE
EAVES_OUT = 0.32            # eaves overhang beyond wall plates
VERGE = 0.28                # verge overhang at the gables

# ---- Scene ---------------------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
coll = scene.collection


def material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    build(nt, bsdf)
    return m


def ramp_by(nt, factor_socket, stops):
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = stops[0][0], (*stops[0][1], 1)
    els[1].position, els[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, col in stops[1:-1]:
        e = els.new(pos)
        e.color = (*col, 1)
    nt.links.new(factor_socket, ramp.inputs[0])
    return ramp


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def mixed(nt, scale, detail, stops, rough, per_object=0.0, bump=0.0, stretch=None, attr=None):
    """Noise-driven colour; per_object shifts the noise per member so timbers differ."""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    src = tc.outputs["Object"]
    if stretch:
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = stretch
        nt.links.new(src, mp.inputs[0])
        src = mp.outputs[0]
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    nt.links.new(src, noise.inputs["Vector"])
    fac = noise.outputs["Fac"]
    if per_object:
        if attr:
            info = nt.nodes.new("ShaderNodeAttribute")
            info.attribute_name = attr
            rnd = info.outputs["Fac"]
        else:
            info = nt.nodes.new("ShaderNodeObjectInfo")
            rnd = info.outputs["Random"]
        add = nt.nodes.new("ShaderNodeMath")
        add.operation = "MULTIPLY_ADD"
        add.inputs[1].default_value = per_object
        nt.links.new(rnd, add.inputs[0])
        nt.links.new(fac, add.inputs[2])
        clamp = nt.nodes.new("ShaderNodeClamp")
        nt.links.new(add.outputs[0], clamp.inputs[0])
        fac = clamp.outputs[0]
    ramp = ramp_by(nt, fac, stops)
    return ramp, noise, fac


def oak(nt, bsdf):
    # Weathered, unpainted oak: silver-brown, with grain along the member (local x is the member axis).
    ramp, noise, fac = mixed(nt, 3.0, 8, [(0.25, srgb("#3F3228")), (0.5, srgb("#56463A")), (0.8, srgb("#6E5E4E"))],
                             0.8, per_object=0.35, stretch=(0.15, 3.0, 3.0))
    tc = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "Y"
    wave.inputs["Scale"].default_value = 9
    wave.inputs["Distortion"].default_value = 6
    nt.links.new(tc.outputs["Object"], wave.inputs[0])
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 0.25
    nt.links.new(ramp.outputs[0], mix.inputs[1])
    nt.links.new(wave.outputs["Color"], mix.inputs[2])
    nt.links.new(mix.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    bmp = nt.nodes.new("ShaderNodeBump")
    bmp.inputs["Strength"].default_value = 0.25
    nt.links.new(wave.outputs["Fac"], bmp.inputs["Height"])
    nt.links.new(bmp.outputs[0], bsdf.inputs["Normal"])


def daub(nt, bsdf):
    ramp, noise, fac = mixed(nt, 4.0, 10, [(0.3, srgb("#BFAF8E")), (0.55, srgb("#D3C6A8")), (0.8, srgb("#DED3BA"))],
                             0.95, per_object=0.15)
    nt.links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.95
    bmp = nt.nodes.new("ShaderNodeBump")
    bmp.inputs["Strength"].default_value = 0.15
    nt.links.new(noise.outputs["Fac"], bmp.inputs["Height"])
    nt.links.new(bmp.outputs[0], bsdf.inputs["Normal"])


def stone(nt, bsdf):
    ramp, noise, fac = mixed(nt, 6.0, 6, [(0.3, srgb("#8D8270")), (0.6, srgb("#A99C84")), (0.85, srgb("#BDB197"))],
                             0.9, per_object=0.4)
    nt.links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9


def brick(nt, bsdf):
    ramp, noise, fac = mixed(nt, 8.0, 4, [(0.3, srgb("#7E3F2C")), (0.6, srgb("#97543A")), (0.85, srgb("#A8684A"))],
                             0.9, per_object=0.5)
    nt.links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.9


def tile(nt, bsdf):
    # Hand-made plain clay tiles: each tile its own shade, darker and mossier lower down the slope.
    ramp, noise, fac = mixed(nt, 12.0, 4, [(0.15, srgb("#5E3122")), (0.45, srgb("#79402B")), (0.75, srgb("#8C4E33")),
                                          (0.95, srgb("#7E5A44"))], 0.85, per_object=0.45, attr="tile")
    nt.links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8


def plank(nt, bsdf):
    ramp, noise, fac = mixed(nt, 3.0, 6, [(0.3, srgb("#4A3626")), (0.7, srgb("#5E4532"))], 0.8, per_object=0.3,
                             stretch=(3.0, 0.2, 3.0))
    nt.links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85


def flat(colour, rough=0.9):
    def build(nt, bsdf):
        bsdf.inputs["Base Color"].default_value = (*srgb(colour), 1)
        bsdf.inputs["Roughness"].default_value = rough
    return build


M = {
    "oak": material("oak", oak),
    "daub": material("daub", daub),
    "stone": material("stone", stone),
    "brick": material("brick", brick),
    "tile": material("tile", tile),
    "plank": material("plank", plank),
    "dark": material("interior", flat("#2A221B")),
    "iron": material("iron", flat("#2B2724", 0.6)),
    "setts": material("setts", stone),
    "mortar": material("mortar", flat("#B3A890")),
}


def obj_from(name, verts, faces, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(M[mat])
    coll.objects.link(ob)
    return ob


BOX_FACES = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def beam(name, p0, p1, w, h, mat="oak", up=(0, 0, 1), chamfer=0.0):
    """A rectangular member from p0 to p1 (centre line), w across (horizontal), h in the 'up' direction.
    Built in local coordinates with local x along the member, so grain textures follow it."""
    p0, p1 = Vector(p0), Vector(p1)
    axis = p1 - p0
    L = axis.length
    a = axis.normalized()
    upv = Vector(up)
    if abs(a.dot(upv.normalized())) > 0.95:
        upv = Vector((0, 1, 0)) if abs(a.y) < 0.9 else Vector((1, 0, 0))
    side = a.cross(upv).normalized()
    upv = side.cross(a).normalized()
    hw, hh = w / 2, h / 2
    c = chamfer
    if c > 0:
        prof = [(-hw + c, -hh), (hw - c, -hh), (hw, -hh + c), (hw, hh - c), (hw - c, hh), (-hw + c, hh), (-hw, hh - c),
                (-hw, -hh + c)]
    else:
        prof = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]
    n = len(prof)
    verts = [Vector((x0, s, t)) for x0 in (0, L) for s, t in prof]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    ob = obj_from(name, verts, faces, mat)
    ob.matrix_world = Matrix.Translation(p0) @ Matrix((
        (a.x, side.x, upv.x, 0), (a.y, side.y, upv.y, 0), (a.z, side.z, upv.z, 0), (0, 0, 0, 1)))
    return ob


def block(name, lo, hi, mat):
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    return obj_from(name, v, BOX_FACES, mat)


def prism(name, poly, axis_from, axis_to, mat):
    """Extrude a planar polygon (list of 3D points) by the vector axis_to - axis_from."""
    off = Vector(axis_to) - Vector(axis_from)
    n = len(poly)
    verts = [Vector(p) for p in poly] + [Vector(p) + off for p in poly]
    faces = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    ob = obj_from(name, verts, faces, mat)
    # Make normals point outward whichever way the polygon winds.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


# ---- Wall framing --------------------------------------------------------------------------------------------
class Wall:
    """A framed wall in its own (u, z) plane: origin o, along unit u, outward unit n; timbers T deep, the outer
    face on the wall line. Daub panels sit 0.025 behind the timber face."""

    def __init__(self, name, o, u, n, length):
        self.name, self.o, self.u, self.n, self.L = name, Vector(o), Vector(u), Vector(n), length
        self.k = 0

    def p(self, s, z, depth=0.0):
        """Point at s along the wall, height z, depth inwards from the outer face."""
        return self.o + self.u * s + Vector((0, 0, z)) - self.n * depth

    def member(self, s0, z0, s1, z1, w, depth=T, proud=0.0, chamfer=0.012):
        self.k += 1
        mid = depth / 2 - proud
        return beam(f"{self.name}.t{self.k}", self.p(s0, z0, mid), self.p(s1, z1, mid), w, depth, "oak",
                    up=tuple(self.n), chamfer=chamfer)

    def post(self, s, z0, z1, w=0.22, jowl=0.0):
        self.member(s, z0, s, z1, w)
        if jowl:
            # Jowled head: the post swells to carry plate and tie beam, never past the corner of the wall.
            lj = jowl if s - w / 2 - jowl > 0 else 0.0
            rj = jowl if s + w / 2 + jowl < self.L else 0.0
            # Only the flaring wings are added, so they share no face with the post.
            for sgn, j in ((-1, lj), (1, rj)):
                if not j:
                    continue
                self.k += 1
                e = s + sgn * w / 2
                prism(f"{self.name}.jowl{self.k}",
                      [self.p(e, z1 - 0.45, 0), self.p(e + sgn * j, z1 - 0.18, 0), self.p(e + sgn * j, z1, 0),
                       self.p(e, z1, 0)],
                      self.p(0, 0, 0), self.p(0, 0, T), "oak")

    def brace(self, sa, za, sb, zb, smin, smax, zmin, zmax, w=0.16, depth=T * 0.9, proud=0.01):
        """A brace along the line a-b, cut square to the faces it meets: the band is clipped to the panel
        [smin, smax] x [zmin, zmax] between the post, plate and sill faces, so its ends sit flush on them."""
        ds, dz = sb - sa, zb - za
        L = math.hypot(ds, dz)
        us, uz = ds / L, dz / L
        ns, nz = -uz * w / 2, us * w / 2
        ext = 1.0
        a0 = (sa - us * ext, za - uz * ext)
        b0 = (sb + us * ext, zb + uz * ext)
        poly = [(a0[0] + ns, a0[1] + nz), (b0[0] + ns, b0[1] + nz), (b0[0] - ns, b0[1] - nz), (a0[0] - ns, a0[1] - nz)]
        for axis, bound, keep_above in ((0, smin, True), (0, smax, False), (1, zmin, True), (1, zmax, False)):
            out = []
            for i, p in enumerate(poly):
                q = poly[(i + 1) % len(poly)]
                pin = p[axis] >= bound if keep_above else p[axis] <= bound
                qin = q[axis] >= bound if keep_above else q[axis] <= bound
                if pin:
                    out.append(p)
                if pin != qin:
                    t = (bound - p[axis]) / (q[axis] - p[axis])
                    out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
            poly = out
        if len(poly) < 3:
            return
        self.k += 1
        front = -proud
        prism(f"{self.name}.brace{self.k}", [self.p(ps, pz, front) for ps, pz in poly], (0, 0, 0), tuple(-self.n * depth),
              "oak")

    def rail(self, z, s0=0.12, s1=None, h=0.16, depth=T * 0.92, proud=-0.008):
        # Rails are tenoned into the posts: they stop inside the corner posts and sit a little behind their face,
        # so no two members share a face.
        self.member(s0, z, self.L - 0.12 if s1 is None else s1, z, h, depth, proud=proud)

    def panel(self, s0, z0, s1, z1, mat="daub", inset=0.025, thick=0.09):
        if s1 - s0 < 0.01 or z1 - z0 < 0.01:
            return
        self.k += 1
        a = self.p(s0, z0, inset)
        b = self.p(s1, z0, inset)
        c = self.p(s1, z1, inset)
        d = self.p(s0, z1, inset)
        prism(f"{self.name}.p{self.k}", [a, b, c, d], (0, 0, 0), tuple(-self.n * thick), mat)

    def opening_back(self, s0, z0, s1, z1, depth=0.6):
        """A dark interior behind an opening."""
        self.k += 1
        a = self.p(s0, z0, T + 0.02)
        b = self.p(s1, z0, T + 0.02)
        c = self.p(s1, z1, T + 0.02)
        d = self.p(s0, z1, T + 0.02)
        prism(f"{self.name}.dark{self.k}", [a, b, c, d], (0, 0, 0), tuple(-self.n * 0.02), "dark")


def close_studded(wall, z0, z1, studs, rails, openings=(), braces=(), stud_w=0.15, skip=()):
    """Studs at the given s positions between z0 and z1, broken by rails and openings; daub between."""
    cuts = sorted(set([z0, z1] + [r for r in rails]))
    for r in rails:
        wall.rail(r, h=0.14)
    edges = sorted(set([0.0, wall.L] + list(studs)))
    for s in studs:
        if s in skip:
            continue
        for za, zb in zip(cuts, cuts[1:]):
            blocked = any(o[0] - 0.02 < s < o[1] + 0.02 and za >= o[2] - 0.01 and zb <= o[3] + 0.01 for o in openings)
            if not blocked:
                # Studs run into the sill and plate, and stop on the faces of the rails.
                wall.member(s, za + (0.07 if za != z0 else 0), s, zb - (0.07 if zb != z1 else 0), stud_w, depth=T * 0.85,
                            proud=-0.014)
    for sa, sb in zip(edges, edges[1:]):
        a, b = sa + (0.11 if sa == 0 else stud_w / 2), sb - (0.11 if sb == wall.L else stud_w / 2)
        for za, zb in zip(cuts, cuts[1:]):
            za2, zb2 = za + (0.07 if za != z0 else 0), zb - (0.07 if zb != z1 else 0)
            hit = [o for o in openings if o[0] < b and o[1] > a and o[2] < zb2 and o[3] > za2]
            if not hit:
                wall.panel(a, za2, b, zb2)
            else:
                for o in hit:
                    wall.panel(a, za2, b, max(za2, o[2]))
                    wall.panel(a, min(zb2, o[3]), b, zb2)
                    wall.panel(a, max(za2, o[2]), max(a, o[0]), min(zb2, o[3]))
                    wall.panel(min(b, o[1]), max(za2, o[2]), b, min(zb2, o[3]))
    for b in braces:
        wall.brace(*b)


def mullion_window(wall, s0, s1, z0, z1, lights, shutters=True):
    """Unglazed window: frame, diamond-set mullions, dark interior, inner sliding shutter half open."""
    wall.opening_back(s0, z0, s1, z1)
    wall.member(s0 - 0.05, z0 - 0.06, s1 + 0.05, z0 - 0.06, 0.12, proud=0.03)   # sill, proud
    wall.member(s0 - 0.04, z1 + 0.05, s1 + 0.04, z1 + 0.05, 0.1)
    step = (s1 - s0) / lights
    for i in range(1, lights):
        s = s0 + i * step
        mid = wall.p(s, 0, 0.09)
        ob = beam(f"{wall.name}.mul{i}{wall.k}", wall.p(s, z0 - 0.01, 0.09), wall.p(s, z1 + 0.01, 0.09), 0.075, 0.075,
                  "oak", up=tuple(wall.n))
        ob.matrix_world = ob.matrix_world @ Matrix.Rotation(math.radians(45), 4, "X")
    if shutters:
        # Inside sliding shutter, half across the lights.
        wall.k += 1
        a = wall.p(s0 + (s1 - s0) * 0.45, z0, T + 0.005)
        b = wall.p(s1, z0, T + 0.005)
        c = wall.p(s1, z1, T + 0.005)
        d = wall.p(s0 + (s1 - s0) * 0.45, z1, T + 0.005)
        prism(f"{wall.name}.shut{wall.k}", [a, b, c, d], (0, 0, 0), tuple(-wall.n * 0.03), "plank")


# ---- Ground, plinth --------------------------------------------------------------------------------------------
block("street", (-8, -9, -0.2), (W + 8, D + 6, 0.0), "setts")
# Stone sill walls under the ground sills, on all four sides; the front stops at the door.
DOOR0, DOOR1, DOORH = 0.32, 1.18, 2.05
THRESHOLD = 0.2   # the door opens over a stone threshold a step above the street
block("plinth.front.l", (0, 0, 0), (DOOR0 - 0.12, T, PLINTH), "stone")
block("plinth.front.r", (DOOR1 + 0.12, 0, 0), (W, T, PLINTH), "stone")
block("threshold", (DOOR0 - 0.12, 0, 0), (DOOR1 + 0.12, T, THRESHOLD), "stone")
block("plinth.back", (0, D - T, 0), (W, D, PLINTH), "stone")
block("plinth.left", (0, 0, 0), (T, D, PLINTH), "stone")
block("plinth.right", (W - T, 0, 0), (W, D, PLINTH), "stone")
# Door step (the Tewkesbury row has steps up to each door).
block("step", (0.3, -0.32, 0), (1.2, 0.0, 0.18), "stone")

# ---- Ground floor ----------------------------------------------------------------------------------------------
G0 = PLINTH + 0.2   # top of ground sill
GH = G_TOP - 0.2    # underside of head beam (2.55)
front_g = Wall("front.g", (0, 0, 0), (1, 0, 0), (0, -1, 0), W)
# The sill beam stops at the door posts: the doorway goes down to the threshold.
front_g.member(0, PLINTH + 0.1, DOOR0 - 0.12, PLINTH + 0.1, 0.2)
front_g.member(DOOR1 + 0.12, PLINTH + 0.1, W, PLINTH + 0.1, 0.2)
front_g.member(0, G_TOP - 0.1, W, G_TOP - 0.1, 0.2)                   # head beam = jetty plate
SHOP0, SHOP1, SHOPZ0, SHOPZ1 = 1.6, W - 0.32, 0.95, 2.2
for s in (0.11, W - 0.11):
    front_g.post(s, G0, GH, w=0.24)
front_g.post(DOOR1 + 0.1, G0, GH, w=0.2)
front_g.post(SHOP0 - 0.1, G0, GH, w=0.18)
# Door: plank door under a flat ogee-cut head (Tewkesbury), in an oak frame.
# No dark backing in the doorway: the open door and the hall behind it show through.
front_g.member(DOOR0 - 0.05, DOORH + 0.06, DOOR1 + 0.1, DOORH + 0.06, 0.16)
# Ogee spandrels: two shaped pieces in the head corners.
for side in (0, 1):
    s_out = DOOR0 if side == 0 else DOOR1
    sgn = 1 if side == 0 else -1
    pts = []
    for i in range(9):
        t = i / 8
        # Flat ogee: S-curve from the jamb (low) up to the head (centre).
        sx = s_out + sgn * t * (DOOR1 - DOOR0) * 0.42
        zz = DOORH - 0.22 + 0.22 * (3 * t * t - 2 * t * t * t)
        pts.append(front_g.p(sx, zz, 0.01))
    pts += [front_g.p(s_out + sgn * (DOOR1 - DOOR0) * 0.42, DOORH, 0.01), front_g.p(s_out, DOORH, 0.01)]
    prism(f"door.spandrel{side}", pts, (0, 0, 0), (0, 0.14, 0), "oak")
# The plank door, a little open.
door_w = DOOR1 - DOOR0
# The door hangs on the inner face of the frame and opens inwards, clear of the threshold and posts.
hinge = front_g.p(DOOR0, THRESHOLD + 0.02, T + 0.03)
planks = 5
for i in range(planks):
    s0 = i * door_w / planks
    pb = beam(f"door.plank{i}", (s0 + door_w / planks / 2, 0, 0), (s0 + door_w / planks / 2, 0, DOORH - 0.24 - THRESHOLD),
              door_w / planks - 0.008, 0.04, "plank", up=(0, -1, 0))
    pb.parent = None
    pb.matrix_world = Matrix.Translation(hinge) @ Matrix.Rotation(math.radians(30), 4, "Z") @ pb.matrix_world
for zz in (0.35, DOORH - THRESHOLD - 0.6):
    ledge = beam("door.ledge", (0.03, 0.035, zz), (door_w - 0.03, 0.035, zz), 0.12, 0.03, "plank", up=(0, -1, 0))
    ledge.matrix_world = Matrix.Translation(hinge) @ Matrix.Rotation(math.radians(30), 4, "Z") @ ledge.matrix_world
    strap = beam("door.strap", (0.0, 0.055, zz), (door_w * 0.7, 0.055, zz), 0.04, 0.008, "iron", up=(0, -1, 0))
    strap.matrix_world = Matrix.Translation(hinge) @ Matrix.Rotation(math.radians(30), 4, "Z") @ strap.matrix_world
# Shop opening: lower shutter dropped to a counter on brackets, upper shutter propped up as a pentice.
front_g.opening_back(SHOP0, SHOPZ0, SHOP1, SHOPZ1)
front_g.member(SHOP0, SHOPZ0 - 0.07, SHOP1, SHOPZ0 - 0.07, 0.14)
front_g.member(SHOP0, SHOPZ1 + 0.06, SHOP1, SHOPZ1 + 0.06, 0.12)
# Studded panels under the shop counter only; the door bay is filled separately.
close_studded(front_g, G0, SHOPZ0 - 0.14, [SHOP0 + 0.55, SHOP0 + 1.1, SHOP0 + 1.65], [],
              openings=[(0.0, SHOP0, 0.0, 10.0)])
front_g.panel(DOOR1 + 0.2, G0, SHOP0 - 0.19, GH)
front_g.panel(0.23, DOORH + 0.14, DOOR1 + 0.0, GH)
front_g.panel(SHOP0, SHOPZ1 + 0.12, SHOP1, GH)
front_g.panel(SHOP1, G0, W - 0.23, GH)
counter_d = 0.62
for i in range(6):
    w6 = (SHOP1 - SHOP0) / 6
    block(f"counter.board{i}", (SHOP0 + i * w6 + 0.004, -counter_d, SHOPZ0 - 0.045),
          (SHOP0 + (i + 1) * w6 - 0.004, -0.02, SHOPZ0), "plank")
# The counter rests on a bearer carried by raking struts tenoned into the wall below the sill: no loose legs.
block("counter.bearer", (SHOP0 + 0.05, -0.52, SHOPZ0 - 0.105), (SHOP1 - 0.05, -0.42, SHOPZ0 - 0.045), "oak")
for s in (SHOP0 + 0.15, SHOP1 - 0.15):
    beam("counter.strut", (s, -0.02, SHOPZ0 - 0.6), (s, -0.47, SHOPZ0 - 0.1), 0.06, 0.06, "oak")
upper_h = SHOPZ1 - SHOPZ0 - counter_d  # the two shutters together close the opening
# Hooked up a little below level, so rain off the jetty runs to the street, not into the shop.
ang = math.radians(-15)
for i in range(6):
    w6 = (SHOP1 - SHOP0) / 6
    pb = beam(f"pentice.board{i}", (SHOP0 + (i + 0.5) * w6, 0, 0), (SHOP0 + (i + 0.5) * w6, -upper_h, 0), w6 - 0.008, 0.035,
              "plank")
    pb.matrix_world = Matrix.Translation((0, -0.02, SHOPZ1 + 0.02)) @ Matrix.Rotation(-ang, 4, "X") @ pb.matrix_world
for s in (SHOP0 + 0.15, SHOP1 - 0.15):
    tip = Vector((s, -upper_h * math.cos(ang), SHOPZ1 + 0.02 - upper_h * math.sin(-ang)))
    # Hooked up from the wall above the head: an iron hanger to the outer edge, no prop on the counter.
    beam("pentice.hanger", (s, -0.015, SHOPZ1 + 0.32), (s, tip.y + 0.03, tip.z + 0.01), 0.018, 0.018, "iron")
    block("pentice.staple", (s - 0.03, -0.025, SHOPZ1 + 0.29), (s + 0.03, 0.0, SHOPZ1 + 0.35), "iron")

# Side and back walls, ground floor (side = end of the row, box framed with tension braces down to the sill).
left_g = Wall("left.g", (0, D, 0), (0, -1, 0), (-1, 0, 0), D)
left_g.member(0, PLINTH + 0.1, D, PLINTH + 0.1, 0.2)
left_g.member(0, G_TOP - 0.1, D, G_TOP - 0.1, 0.2)
for s in (0.11, D / 2, D - 0.11):
    left_g.post(s, G0, GH, w=0.22)
mullion_window(left_g, 1.0, 1.9, 1.15, 1.85, 3)
close_studded(left_g, G0, GH, [0.7, 1.95, 2.45, 3.45, 4.05, 4.65, 5.25], [1.1],
              openings=[(1.0, 1.9, 1.15, 1.85)],
              braces=[(D / 2 - 0.11, GH, D / 2 - 1.05, G0, 0.11, D / 2 - 0.11, G0, GH),
                      (D - 0.22, GH, D - 1.15, G0, 0.11, D - 0.22, G0, GH)])
right_g = Wall("right.g", (W, 0, 0), (0, 1, 0), (1, 0, 0), D)
right_g.member(0, PLINTH + 0.1, D, PLINTH + 0.1, 0.2)
right_g.member(0, G_TOP - 0.1, D, G_TOP - 0.1, 0.2)
for s in (0.11, D / 2, D - 0.11):
    right_g.post(s, G0, GH, w=0.22)
close_studded(right_g, G0, GH, [0.7, 1.3, 1.9, 2.4, 3.5, 4.1], [1.1],
              braces=[(0.22, GH, 1.15, G0, 0.22, D, G0, GH)])
back_g = Wall("back.g", (W, D, 0), (-1, 0, 0), (0, 1, 0), W)
back_g.member(0, PLINTH + 0.1, W, PLINTH + 0.1, 0.2)
back_g.member(0, G_TOP - 0.1, W, G_TOP - 0.1, 0.2)
for s in (0.11, W - 0.11):
    back_g.post(s, G0, GH, w=0.22)
back_g.opening_back(W - 1.25, PLINTH, W - 0.45, 2.0)
back_g.member(W - 1.35, 2.06, W - 0.35, 2.06, 0.12)
mullion_window(back_g, 0.8, 1.6, 1.2, 1.8, 2)
close_studded(back_g, G0, GH, [0.7, 1.7, 2.3, W - 1.35, W - 0.35], [1.1],
              openings=[(0.8, 1.6, 1.2, 1.8), (W - 1.25, W - 0.45, PLINTH, 2.0)],
              braces=[])
block("back.door", (W - 1.25, D - 0.1, PLINTH), (W - 0.45, D - 0.06, 2.0), "plank")

# ---- Jetty: joists over the front plate, sill on their ends, brackets at the posts ---------------------------
JOIST_W, JOIST_STEP = 0.14, 0.42
n_j = int(round((W - 0.3) / JOIST_STEP))
xs = [0.07 + i * (W - 0.14) / n_j for i in range(n_j + 1)]
for i, x in enumerate(xs):
    # Each joist runs from the jetty sill back to the summer beam; its end shows on the front.
    beam(f"jetty.joist{i}", (x, -J, G_TOP + JOIST / 2), (x, D / 2, G_TOP + JOIST / 2), JOIST_W, JOIST, "oak", chamfer=0.015)
# The floor frame's outer members: end joists along the side walls and a back girt, closing the joist band.
for xe in (T / 2, W - T / 2):
    beam(f"floor.endjoist{xe:.2f}", (xe, -J, G_TOP + JOIST / 2), (xe, D, G_TOP + JOIST / 2), T, JOIST, "oak", chamfer=0.015)
beam("floor.backgirt", (0, D - T / 2, G_TOP + JOIST / 2), (W, D - T / 2, G_TOP + JOIST / 2), T, JOIST, "oak")
# Between the joists over the front plate the floor void is stopped with daub.
block("jetty.stop", (T, 0.02, G_TOP), (W - T, T, G_TOP + JOIST - 0.03), "daub")
# Floorboards seen from below between the joists.
block("jetty.boards", (0.0, -J, G_TOP + JOIST - 0.03), (W, 0.0, G_TOP + JOIST), "plank")
# Bressummer (upper front sill), moulded along its lower arris.
beam("jetty.bressummer", (0, -J + T / 2, U0 + U_SILL / 2), (W, -J + T / 2, U0 + U_SILL / 2), T, U_SILL, "oak", up=(0, 0, 1),
     chamfer=0.03)
beam("jetty.moulding", (0, -J - 0.015, U0 + 0.03), (W, -J - 0.015, U0 + 0.03), 0.05, 0.05, "oak", up=(0, 0, 1),
     chamfer=0.015)
# Curved jetty brackets: from the ground posts up under the joists to the sill.
for k, s in enumerate((0.11, DOOR1 + 0.1, W - 0.11)):
    pts = []
    r_out, r_in = J + 0.05, J - 0.12
    for i in range(10):
        t = i / 9 * math.pi / 2
        pts.append(Vector((0, -r_out * math.sin(t) + 0.0, G_TOP - 0.02 - r_out * math.cos(t) + 0.0 + (r_out - 0.62))))
    outer = [Vector((s - 0.07, -J * math.sin(i / 9 * math.pi / 2), G_TOP - 0.7 * math.cos(i / 9 * math.pi / 2)))
             for i in range(10)]
    inner = [Vector((s - 0.07, -(J - 0.16) * math.sin(i / 9 * math.pi / 2) - 0.0, G_TOP - 0.16 - (0.7 - 0.16) * math.cos(i / 9 * math.pi / 2)))
             for i in reversed(range(10))]
    poly = [Vector((s - 0.07, 0.0, G_TOP - 0.85))] + outer + [Vector((s - 0.07, -J, G_TOP)), Vector((s - 0.07, 0.0, G_TOP))]
    poly = [Vector((s - 0.07, 0.0, G_TOP - 0.85)), Vector((s - 0.07, 0.0, G_TOP))]
    curve = []
    for i in range(12):
        t = i / 11
        # Bracket outer edge: from the post face at G_TOP-0.85 sweeping out to the sill line at G_TOP.
        y = -J * (1 - math.cos(t * math.pi / 2))
        z = G_TOP - 0.85 + 0.85 * math.sin(t * math.pi / 2)
        curve.append(Vector((s - 0.07, y, z)))
    poly = [Vector((s - 0.07, 0.0, G_TOP))] + curve
    prism(f"jetty.bracket{k}", poly, (0, 0, 0), (0.14, 0, 0), "oak")

# ---- First floor ---------------------------------------------------------------------------------------------
UH = EAVE - 0.2       # underside of wall plate (5.3)
front_u = Wall("front.u", (0, -J, 0), (1, 0, 0), (0, -1, 0), W)
front_u.member(0, UH + 0.1, W, UH + 0.1, 0.2)                          # wall plate
front_u.post(0.11, U1, UH, w=0.24, jowl=0.06)
front_u.post(W - 0.11, U1, UH, w=0.24, jowl=0.06)
WIN0, WIN1, WINZ0, WINZ1 = 1.25, 3.05, 4.0, 4.85
WIN_B0, WIN_B1 = 0.42, 0.88
mullion_window(front_u, WIN0, WIN1, WINZ0, WINZ1, 4)
mullion_window(front_u, WIN_B0, WIN_B1, WINZ0 + 0.1, WINZ1, 2)
studs = [0.42 + 0.0, 0.88, 1.25, 1.7, 2.15, 2.6, 3.05, 3.5, 3.85]
close_studded(front_u, U1, UH, studs, [WINZ0 - 0.07],
              openings=[(WIN0, WIN1, WINZ0, WINZ1), (WIN_B0, WIN_B1, WINZ0 + 0.1, WINZ1)],
              braces=[(0.23, UH, 0.95, WINZ0, 0.23, W, WINZ0, UH), (W - 0.23, UH, W - 0.75, WINZ0, 0.0, W - 0.23, WINZ0, UH)])
left_u = Wall("left.u", (0, D, 0), (0, -1, 0), (-1, 0, 0), D + J)
left_u.member(0, U0 + U_SILL / 2, D + J - T, U0 + U_SILL / 2, U_SILL)
left_u.member(0, UH + 0.1, D + J - T, UH + 0.1, 0.2)
for s in (0.11, D / 2, D + J - 0.11):
    left_u.post(s, U1, UH, w=0.22, jowl=0.05)
mullion_window(left_u, 3.6, 4.4, 4.0, 4.7, 3)
close_studded(left_u, U1, UH, [0.75, 1.4, 2.25, 3.6, 4.4, 5.1, 5.75], [4.0 - 0.07],
              openings=[(3.6, 4.4, 4.0, 4.7)],
              braces=[(D / 2 - 0.11, UH, D / 2 - 1.1, U1, 0.0, D / 2 - 0.11, U1, UH), (0.22, UH, 1.2, U1, 0.22, D, U1, UH)])
right_u = Wall("right.u", (W, -J, 0), (0, 1, 0), (1, 0, 0), D + J)
right_u.member(T, U0 + U_SILL / 2, D + J, U0 + U_SILL / 2, U_SILL)
right_u.member(T, UH + 0.1, D + J, UH + 0.1, 0.2)
for s in (0.11, (D + J) / 2, D + J - 0.11):
    right_u.post(s, U1, UH, w=0.22, jowl=0.05)
close_studded(right_u, U1, UH, [0.75, 1.4, 2.1, 3.7, 4.4, 5.6], [4.0 - 0.07],
              braces=[(0.22, UH, 1.2, U1, 0.22, D + J, U1, UH)])
back_u = Wall("back.u", (W, D, 0), (-1, 0, 0), (0, 1, 0), W)
back_u.member(0, U0 + U_SILL / 2, W, U0 + U_SILL / 2, U_SILL)
back_u.member(0, UH + 0.1, W, UH + 0.1, 0.2)
for s in (0.11, W - 0.11):
    back_u.post(s, U1, UH, w=0.22, jowl=0.05)
mullion_window(back_u, 1.6, 2.4, 4.0, 4.7, 2)
close_studded(back_u, U1, UH, [0.75, 1.6, 2.4, 3.4], [4.0 - 0.07],
              openings=[(1.6, 2.4, 4.0, 4.7)],
              braces=[(0.22, U1 + 1.0, 0.95, UH, 0.22, W, U1, UH)])   # the back has upward braces only (Lady Row)

# ---- Gables and roof ---------------------------------------------------------------------------------------------
def gable(x, out_sign, name):
    """Tie-beam truss with collar and studded daub infill, on the gable wall at x."""
    wall = Wall(name, (x, SPAN1, 0), (0, -1, 0), (out_sign, 0, 0), SPAN1 - SPAN0)
    if out_sign > 0:
        wall = Wall(name, (x, SPAN0, 0), (0, 1, 0), (1, 0, 0), SPAN1 - SPAN0)
    L = wall.L
    # Tie beam on the plates; it stops short of the eaves so it stays under the tiles.
    wall.member(0.32, EAVE + 0.12, L - 0.32, EAVE + 0.12, 0.24)
    ridge_s = L / 2
    zr = RIDGE_Z - 0.05
    rafter_h = 0.18
    # Principal rafters sit under the battens and tiles: their top edge on the roof line.
    drop = 0.03 + rafter_h / 2 / math.cos(PITCH)
    wall.member(0.05, EAVE + 0.05 * math.tan(PITCH) - drop, ridge_s, RIDGE_Z - drop, rafter_h)
    wall.member(L - 0.05, EAVE + 0.05 * math.tan(PITCH) - drop, ridge_s, RIDGE_Z - drop, rafter_h)
    collar_z = EAVE + RISE * 0.62
    half = (RIDGE_Z - collar_z) / math.tan(PITCH) - 0.3  # the collar ends under the rafters
    wall.member(ridge_s - half, collar_z, ridge_s + half, collar_z, 0.16)
    wall.member(ridge_s, EAVE + 0.24, ridge_s, collar_z - 0.08, 0.2)       # crown post / king stud
    # Studs and daub up to the rafters.
    for s in (0.9, 1.75, ridge_s - 0.75, ridge_s + 0.75, L - 1.75, L - 0.9):
        top = EAVE + min(s, L - s) * math.tan(PITCH) - 0.12
        if s > ridge_s - half and s < ridge_s + half:
            top = min(top, collar_z - 0.08)
        wall.member(s, EAVE + 0.24, s, top, 0.13, depth=T * 0.85)
    # Infill: the triangle below the rafters, as one recessed daub prism.
    tri = [wall.p(0.4, EAVE + 0.24, 0.025), wall.p(L - 0.4, EAVE + 0.24, 0.025),
           wall.p(ridge_s, RIDGE_Z - 0.2, 0.025)]
    prism(name + ".daub", tri, (0, 0, 0), tuple(-wall.n * 0.09), "daub")
    return wall


gable(0.0, -1, "gable.left")
gable(W, 1, "gable.right")

# Eaves soffit boards close the overhang between the wall plates and the tiles.
for y_w, sgn in ((SPAN0, -1), (SPAN1, 1)):
    block(f"eaves.soffit{sgn}", (-VERGE, min(y_w, y_w + sgn * (EAVES_OUT - 0.02)), EAVE - EAVES_OUT * math.tan(PITCH) + 0.06),
          (W + VERGE, max(y_w, y_w + sgn * (EAVES_OUT - 0.02)), EAVE - EAVES_OUT * math.tan(PITCH) + 0.09), "plank")
# Ridge piece and purlins visible at the verges.
beam("ridge.piece", (-VERGE, RIDGE_Y, RIDGE_Z - 0.02), (W + VERGE, RIDGE_Y, RIDGE_Z - 0.02), 0.1, 0.2, "oak")


def slope(sign):
    """Plain clay tiles, course by course, on the slope falling towards y = SPAN0 (sign -1) or SPAN1 (+1)."""
    run = (SPAN1 - SPAN0) / 2 + EAVES_OUT
    length = run / math.cos(PITCH)
    gauge, tile_w, tile_l, th = 0.1, 0.165, 0.265, 0.014
    courses = int(length / gauge)
    x0, x1 = -VERGE, W + VERGE
    down = Vector((0, sign * math.cos(PITCH), -math.sin(PITCH)))       # down the slope
    normal = Vector((0, sign * math.sin(PITCH), math.cos(PITCH)))
    ridge = Vector((0, RIDGE_Y, RIDGE_Z + 0.04))
    verts, faces, tiles = [], [], []
    me = bpy.data.meshes.new(f"tiles{sign}")
    bm = bmesh.new()
    for c in range(courses + 1):
        d = length - c * gauge                       # distance of the tile's lower edge from the ridge
        offset = (tile_w / 2) * (c % 2)
        x = x0 - offset
        while x < x1:
            xa, xb = max(x0, x), min(x1, x + tile_w)
            if xb - xa > 0.03:
                tilt = math.radians(4 + rng.uniform(-1.5, 1.5))
                lower = ridge + down * d + normal * (th + 0.012)
                upper = lower - down * tile_l
                lift = normal * (math.sin(tilt) * tile_l)
                jitter = Vector((0, 0, 0)) + normal * rng.uniform(-0.004, 0.004)
                a = lower + Vector((xa + 0.003, 0, 0)) + jitter
                b = lower + Vector((xb - 0.003, 0, 0)) + jitter
                c2 = upper + Vector((xb - 0.003, 0, 0)) - lift
                d2 = upper + Vector((xa + 0.003, 0, 0)) - lift
                quad = [a, b, c2, d2]
                vs = [bm.verts.new(p) for p in quad] + [bm.verts.new(p - normal * th) for p in quad]
                for f in BOX_FACES:
                    bm.faces.new([vs[i] for i in f])
            x += tile_w
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    # Per-tile shade: one random value for the six faces of each tile.
    shade = me.attributes.new("tile", "FLOAT", "FACE")
    values = []
    for f in range(len(me.polygons) // 6):
        v = rng.random()
        values += [v] * 6
    shade.data.foreach_set("value", values)
    ob = bpy.data.objects.new(f"roof.tiles{sign}", me)
    ob.data.materials.append(M["tile"])
    coll.objects.link(ob)
    # Sarking boards under the tiles so the roof is closed from below.
    lo = ridge + down * length
    prism(f"roof.boards{sign}", [ridge + Vector((x0, 0, -0.03)), ridge + Vector((x1, 0, -0.03)),
                                 lo + Vector((x1, 0, -0.03)), lo + Vector((x0, 0, -0.03))],
          (0, 0, 0), tuple(-normal * 0.025), "plank")


slope(-1)
slope(1)
# Half-round ridge tiles.
seg = 0.42
x = -VERGE
i = 0
while x < W + VERGE - 0.01:
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.11, depth=min(seg, W + VERGE - x) - 0.01,
                                        location=(x + min(seg, W + VERGE - x) / 2, RIDGE_Y, RIDGE_Z + 0.09),
                                        rotation=(0, math.pi / 2, 0))
    rt = bpy.context.active_object
    rt.name = f"ridge.tile{i}"
    rt.data.materials.append(M["tile"])
    x += seg
    i += 1
# Bargeboards on the gables, under the verge.
for xg in (-VERGE + 0.02, W + VERGE - 0.02):
    for y_end in (SPAN0 - EAVES_OUT + 0.2, SPAN1 + EAVES_OUT - 0.2):
        z_end = EAVE - (EAVES_OUT - 0.2) * math.tan(PITCH) - 0.02
        # A vertical board in the gable plane, its top edge just under the tiles.
        beam("barge", (xg, y_end, z_end - 0.1), (xg, RIDGE_Y, RIDGE_Z - 0.1), 0.04, 0.22, "oak", up=(0, 0, 1))
# Fascia at the eaves (88 Church St: a plain board at the eaves).
for y_e, sgn in ((SPAN0 - EAVES_OUT, -1), (SPAN1 + EAVES_OUT, 1)):
    z_e = EAVE - EAVES_OUT * math.tan(PITCH) + 0.0
    beam("fascia", (-VERGE, y_e - sgn * 0.02, z_e), (W + VERGE, y_e - sgn * 0.02, z_e), 0.03, 0.16, "oak", up=(0, 0, 1))

# ---- Chimney: ashlar stack on the right gable below the eaves, brick above (88 Church Street) -----------------
CX0, CX1 = W, W + 0.75
CY0, CY1 = D - 2.3, D - 0.9
course = 0.3
z = 0.0
level = 0
while z < EAVE + 0.2:
    inset = 0.0 if z < 2.2 else (0.08 if z < 4.0 else 0.16)
    for k in range(3):
        ya = CY0 + inset + k * (CY1 - CY0 - 2 * inset) / 3 + (0.15 if level % 2 else 0) * (1 if k == 0 else 0)
        yb = CY0 + inset + (k + 1) * (CY1 - CY0 - 2 * inset) / 3
        block(f"stack.ashlar{level}.{k}", (CX0 - 0.05, ya + 0.004, z + 0.004), (CX1 - inset, yb - 0.004, z + course),
              "stone")
    if z < 4.0 <= z + course or z < 2.2 <= z + course:
        block(f"stack.weathering{level}", (CX0, CY0 - 0.02, z + course), (CX1 + 0.02, CY1 + 0.02, z + course + 0.06),
              "stone")
    z += course
    level += 1
SX0, SX1, SY0, SY1 = W + 0.05, W + 0.55, CY0 + 0.3, CY1 - 0.3
top = RIDGE_Z + 0.7
bz = z
bh = 0.075
row = 0
while bz < top:
    block(f"stack.brick{row}", (SX0, SY0, bz), (SX1, SY1, bz + bh - 0.008), "brick")
    bz += bh
    row += 1
block("stack.mortar", (SX0 + 0.004, SY0 + 0.004, z), (SX1 - 0.004, SY1 - 0.004, bz), "mortar")
block("stack.cap", (SX0 - 0.06, SY0 - 0.06, bz), (SX1 + 0.06, SY1 + 0.06, bz + 0.1), "stone")
# The flue: a 0.26 x 0.34 m shaft cut through cap, bricks and ashlar down to the hearth on the ground floor.
FLUE_X = (W + 0.17, W + 0.43)
FLUE_Y = ((SY0 + SY1) / 2 - 0.17, (SY0 + SY1) / 2 + 0.17)
HEARTH_Z = PLINTH + 0.1
cutter = block("flue.cutter", (FLUE_X[0], FLUE_Y[0], HEARTH_Z), (FLUE_X[1], FLUE_Y[1], bz + 1.0), "dark")
for ob in [o for o in coll.objects if o.name.startswith("stack.")]:
    if not (ob.name.startswith(("stack.brick", "stack.mortar", "stack.cap")) or
            ob.matrix_world.translation.z + max(v.co.z for v in ob.data.vertices) > HEARTH_Z):
        continue
    mod = ob.modifiers.new("flue", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier="flue")
    # Soot on the flue lining: the vertical faces the cut left inside the shaft.
    ob.data.materials.append(M["dark"])
    soot = len(ob.data.materials) - 1
    mw = ob.matrix_world
    for poly in ob.data.polygons:
        c = mw @ poly.center
        n = (mw.to_3x3() @ poly.normal).normalized()
        if abs(n.z) < 0.1 and FLUE_X[0] - 1e-3 <= c.x <= FLUE_X[1] + 1e-3 and FLUE_Y[0] - 1e-3 <= c.y <= FLUE_Y[1] + 1e-3:
            poly.material_index = soot
bpy.data.objects.remove(cutter)
# Soot: the flue's lining is blackened, and its floor is the hearth.
block("flue.hearth", (FLUE_X[0], FLUE_Y[0], HEARTH_Z - 0.05), (FLUE_X[1], FLUE_Y[1], HEARTH_Z), "dark")

# Interior: dark shell so openings read as rooms, and floors.
# Behind the door the dark interior starts further back, leaving room for the door to swing in.
block("interior", (DOOR1 + 0.25, T + 0.05, PLINTH), (W - T - 0.05, D - T - 0.05, G_TOP - 0.05), "dark")
block("interior.hall", (T + 0.05, 1.2, PLINTH), (DOOR1 + 0.25, D - T - 0.05, G_TOP - 0.05), "dark")
block("interior.floor", (T + 0.05, T, THRESHOLD - 0.02), (DOOR1 + 0.25, 1.2, THRESHOLD), "plank")
block("interior.u", (T + 0.05, -J + T + 0.05, U1), (W - T - 0.05, D - T - 0.05, UH), "dark")

# ---- Light, camera, render ----------------------------------------------------------------------------------
world = bpy.data.worlds.new("sky")
scene.world = world
world.use_nodes = True
wn = world.node_tree
bg = wn.nodes["Background"]
bg.inputs["Color"].default_value = (0.55, 0.65, 0.8, 1)
bg.inputs["Strength"].default_value = 0.9
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.0
sun.data.angle = math.radians(1.5)
sun.rotation_euler = (math.radians(50), 0, math.radians(-145))
coll.objects.link(sun)

scene.render.engine = "CYCLES"
scene.cycles.samples = int(ARGS[2]) if len(ARGS) > 2 else 96
scene.cycles.use_denoising = True
try:
    scene.cycles.device = "GPU"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for dev in prefs.devices:
        dev.use = True
except Exception:
    scene.cycles.device = "CPU"
scene.view_settings.view_transform = "AgX"
scene.render.resolution_x, scene.render.resolution_y = 1400, 950
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
coll.objects.link(cam)
scene.camera = cam

SHOTS = {
    "street": ((-4.5, -9.5, 1.65), (W * 0.55, 0.5, 3.6), 30),
    "aerial": ((-9.0, -14.0, 13.0), (W / 2, D / 2, 3.2), 32),
    "gable": ((-9.5, 2.0, 3.0), (W / 2, D / 2 - 0.5, 4.0), 34),
    "back": ((W + 9.0, D + 9.0, 5.0), (W / 2, D / 2, 4.0), 34),
    "jetty": ((-1.2, -3.2, 1.6), (0.6, -0.3, 2.8), 24),
    "flue": ((W + 2.2, D - 1.6 - 1.2, RIDGE_Z + 3.2), (W + 0.3, D - 1.6, RIDGE_Z + 0.5), 40),
}
bpy.ops.wm.save_as_mainfile(filepath=f"{OUT}/jetty-house.blend")
for view in VIEWS:
    pos, target, lens = SHOTS[view]
    cam.location = pos
    direction = Vector(target) - Vector(pos)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    scene.render.filepath = f"{OUT}/{view}.png"
    bpy.ops.render.render(write_still=True)
    print("[jetty] rendered", view, flush=True)
print("[jetty] done", flush=True)
