"""Open ground in summer: the ploughed soil of the fallow, the trodden grass of the headlands, and what grows on both.

`soil` and `turf` are pictures from straight above that repeat both ways, the height of what is seen in their alpha; in
`soil` the plough's slices run along the width. The plants are modelled at their real size (sources in
docs/plan/ce-meshless-crop-fields.md §2) and drawn as the corn's weeds are: the model near by, pictures of it further off.
"""

import json
import math
import os

import bpy
import numpy as np

import crop_kit
from atlas import write_atlas
from crop_kit import Piece, Studio, export_pieces, painted_mesh, rounded, srgb, unit, write_plain
from weeds import UP, Plant, tip
from wheat import weed_facts, weed_sprites

ID = "ground"
SOIL_M, TURF_M, GROUND_PX = 3.0, 3.0, 768
SPRITE, SPRITE_TOP, SPRITE_GRID = (0.42, 0.84), 0.83, 4
PLANTS_PX = (768, 1536)
# Heights at which the alpha is full.
SOIL_RELIEF, TURF_RELIEF = 0.15, 0.12

EARTH, EARTH_DRY, EARTH_DEEP = srgb("866a4a"), srgb("a88c67"), srgb("5f4731")
STRAW, STRAW_GREY = srgb("cdb47c"), srgb("a3946f")
GRASS, GRASS_LIGHT, GRASS_DRY, GRASS_DEEP = srgb("748546"), srgb("93a058"), srgb("bfad71"), srgb("55683a")
WHITE, YOLK = srgb("f1eee2"), srgb("d9a92c")
DOCK_LEAF, DOCK_RED, RUST = srgb("6f8145"), srgb("94604a"), srgb("86492d")
THISTLE, THISTLE_PALE, PURPLE, PURPLE_LIGHT = srgb("83895a"), srgb("b1af86"), srgb("83508c"), srgb("b27fb8")


# ------------------------------------------------------------------ plants


class Weed(Plant):
    def ribbon(self, at, turn, length, width, low, high, rise, droop, steps=4, fold=0.4):
        """A grass blade: folded along its middle, bending over towards its tip."""
        out, across, p = np.array([math.cos(turn), math.sin(turn), 0]), np.array([-math.sin(turn), math.cos(turn), 0]), np.array(at, float)
        pts, cols, faces = [], [], []
        for k in range(steps + 1):
            t = k / steps
            half = width / 2 * (0.75 + 0.5 * t if t < 0.4 else 1.58 * (1 - t) ** 0.8)
            shade = low * (1 - t) + high * t
            if k < steps:
                pts += [p - across * half, p - UP * half * fold, p + across * half]
                cols += [shade * 1.05, shade * 0.75, shade]
            else:
                pts.append(p)
                cols.append(shade)
            bend = rise - droop * t
            p = p + (out * math.cos(bend) + UP * math.sin(bend)) * length / steps
            p[2] = max(p[2], 0.004)
            b = 3 * k
            if 0 < k < steps:
                faces += [(b - 3, b - 2, b + 1), (b - 3, b + 1, b), (b - 2, b - 1, b + 2), (b - 2, b + 2, b + 1)]
            elif k:
                faces += [(b - 3, b - 2, b), (b - 2, b - 1, b)]
        self.add(pts, faces, cols)

    def leaf(self, at, turn, length, width, colour, rise, droop, wave=0.0, lobes=0, steps=6):
        """A broad leaf with a paler midrib; `wave` crimps its margin, `lobes` cuts it into spiny points."""
        out, across, p = np.array([math.cos(turn), math.sin(turn), 0]), np.array([-math.sin(turn), math.cos(turn), 0]), np.array(at, float)
        pts, cols, faces = [], [], []
        for k in range(steps + 1):
            t = k / steps
            half = width / 2 * math.sin(math.pi * min(0.97, 0.1 + t * 0.88)) ** 0.8
            if lobes:
                half *= 1.35 if k % 2 else 0.5
            bend = rise - droop * t
            step = out * math.cos(bend) + UP * math.sin(bend)
            lift = np.cross(step, across)
            lift = lift if lift[2] > 0 else -lift
            ripple = wave * half * (1 if k % 2 else -1)
            shade = colour * (0.82 + 0.3 * t) * (0.93 + self.rng.random() * 0.14)
            pts += [p - across * half + lift * (half * 0.35 + ripple), p, p + across * half + lift * (half * 0.35 - ripple)]
            cols += [shade, shade * 1.35, shade * 0.92]
            p = p + step * length / steps
            p[2] = max(p[2], 0.006)
            if k:
                b = 3 * k
                faces += [(b - 3, b - 2, b + 1), (b - 3, b + 1, b), (b - 2, b - 1, b + 2), (b - 2, b + 2, b + 1)]
        self.add(pts, faces, cols)

    def stalk(self, foot, top, bow, r0, r1, low, high, sides=4):
        turn = self.rng.random() * 2 * math.pi
        side = np.array([math.cos(turn), math.sin(turn), 0]) * bow
        points = [foot + (top - foot) * t + side * math.sin(math.pi * t) for t in (0, 0.25, 0.5, 0.75, 1)]
        self.tube(points, r0, r1, low, high, sides)
        return points


def tuft(p, count, reach, length, dry, flat):
    """`flat`: how far the blades lie down, 0..1."""
    rng = p.rng
    for i in range(count):
        turn, r = i * 2.39996 + rng.random() * 0.7, reach * math.sqrt((i + 0.5) / count)
        at = np.array([math.cos(turn) * r, math.sin(turn) * r, 0])
        brown = rng.random() < dry
        low = (GRASS_DRY * 0.7 if brown else GRASS_DEEP) * (0.75 + rng.random() * 0.3)
        high = (GRASS_DRY if brown else GRASS * (1 - (k := rng.random())) + GRASS_LIGHT * k) * (0.85 + rng.random() * 0.3)
        p.ribbon(at, turn + (rng.random() - 0.5) * 1.4, length * (0.55 + rng.random() * 0.6), 0.0035 + rng.random() * 0.003, low, high, 1.45 - flat * rng.random() * 1.0, 1.0 + rng.random() * 1.1)


def grass_low(p):
    tuft(p, 30, 0.075, 0.12, 0.25, 0.9)


def grass_tall(p):
    tuft(p, 26, 0.06, 0.25, 0.35, 0.5)


def grass_seeding(p):
    tuft(p, 18, 0.05, 0.2, 0.45, 0.6)
    rng = p.rng
    for i in range(5):
        turn = i * 2.39996
        out = np.array([math.cos(turn), math.sin(turn), 0])
        top = out * (0.05 + rng.random() * 0.07) + UP * (0.36 + rng.random() * 0.14)
        points = p.stalk(out * 0.02, top, 0.015, 0.0011, 0.0006, GRASS_DRY * 0.7, GRASS_DRY, 3)
        # A loose panicle of small spikelets.
        d = unit(points[-1] - points[-2])
        for k in range(11):
            t, a = k / 11, k * 2.39996
            root = points[-1] - d * 0.09 * (1 - t)
            branch = unit(np.array([math.cos(a), math.sin(a), 0.7])) * 0.024 * (1.1 - t)
            p.lathe(root + branch, unit(branch + UP * 0.01), ((-0.001, 0.0004, GRASS_DRY, GRASS_DRY), (0.003, 0.0014, STRAW * 1.05, GRASS_DRY), (0.0075, 0.0003, STRAW, STRAW)), 3)
            w = unit(np.cross(branch, d)) * 0.0003
            p.add([root - w, root + w, root + branch], [(0, 1, 2)], GRASS_DRY)


def mayweed(p):
    """Branched and feathery, with daisies whose white rays hang back from a domed yellow middle."""
    rng = p.rng
    for i in range(5):
        turn = i * 2.39996 + 0.5
        out = np.array([math.cos(turn), math.sin(turn), 0])
        top = out * (0.05 + 0.028 * i) + UP * (0.33 - 0.028 * i)
        points = p.stalk(out * 0.008, top, 0.012, 0.0018, 0.0011, GRASS_DEEP, GRASS_LIGHT, 3)
        for k in range(9):
            t, a = 0.15 + 0.08 * k, k * 2.39996
            foot = points[0] + (points[-1] - points[0]) * t
            for side in (-0.6, 0, 0.6):
                p.ribbon(foot, a + side, 0.05 * (1.15 - t * 0.5), 0.0022, GRASS_DEEP, GRASS, 0.9, 0.7, 2)
        axis = tip(turn, 0.15 + rng.random() * 0.45)
        a = unit(np.cross(axis, [0.3, 1, 0.1]))
        b = np.cross(axis, a)
        droop = 0.1 + rng.random() * 0.6
        for k in range(13):
            s = 2 * math.pi * k / 13
            radial = a * math.cos(s) + b * math.sin(s)
            wide = np.cross(axis, radial) * 0.0021
            root, mid = top + radial * 0.0035, top + radial * 0.0085 + axis * 0.0008
            end = top + radial * 0.0142 - axis * 0.0045 * droop
            p.add([root - wide * 0.6, root + wide * 0.6, mid - wide, mid + wide, end], [(0, 1, 3), (0, 3, 2), (2, 3, 4)], [WHITE * 0.75, WHITE * 0.75, WHITE * 0.95, WHITE, WHITE * 0.92])
        p.lathe(top, axis, ((-0.002, 0.003, GRASS, GRASS_DEEP), (0.0005, 0.0045, YOLK * 0.8, YOLK * 0.7), (0.0035, 0.0036, YOLK, YOLK * 0.85), (0.0055, 0.0012, YOLK * 1.1, YOLK)), 7)


def dock(p):
    """A rosette of long crimped leaves, some reddened, under a rusty spike of seed."""
    rng = p.rng
    for i in range(8):
        turn, t = i * 2.39996, rng.random()
        colour = (DOCK_LEAF * (1 - t * 0.5) + DOCK_RED * t * 0.5) * (0.85 + rng.random() * 0.25)
        p.leaf(np.array([math.cos(turn), math.sin(turn), 0.2]) * 0.012, turn, 0.16 + rng.random() * 0.07, 0.05, colour, 1.0 - rng.random() * 0.4, 1.2, 0.22)
    top = np.array([0.03, 0.02, 0.76])
    points = p.stalk(np.zeros(3), top, 0.012, 0.0045, 0.002, DOCK_RED * 0.8, RUST, 5)
    for i, (z, length) in enumerate(((0.45, 0.17), (0.54, 0.15), (0.62, 0.11))):
        turn = i * 2.4 + 0.7
        foot = top * (z / top[2])
        end = foot + np.array([math.cos(turn) * 0.05, math.sin(turn) * 0.05, length])
        p.tube([foot, (foot + end) / 2 + np.array([math.cos(turn), math.sin(turn), 0]) * 0.012, end], 0.002, 0.0012, DOCK_RED, RUST)
        seeds(p, foot + (end - foot) * 0.2, end, 26)
    seeds(p, top * 0.55, points[-1], 60)
    for z, turn in ((0.16, 1.0), (0.28, 3.3), (0.38, 5.4)):
        p.leaf(top * (z / top[2]), turn, 0.12 - z * 0.12, 0.03, DOCK_LEAF, 0.9, 1.2, 0.2)


def seeds(p, low, high, count):
    """Whorls of winged seeds along a stem."""
    axis = unit(high - low)
    for k in range(count):
        t, a = (k + p.rng.random()) / count, k * 2.39996
        out = unit(np.array([math.cos(a), math.sin(a), -0.35]))
        at = low + (high - low) * t + out * (0.004 + 0.007 * (1 - t))
        p.lathe(at, unit(out - axis * 0.4), ((-0.003, 0.0006, RUST, RUST), (0.0005, 0.0034, RUST * 1.25, RUST * 0.8), (0.0045, 0.0004, RUST, RUST)), 3)


def thistle(p):
    """Spiny cut leaves up a branched stem, with purple shaving-brush heads; one has gone to down."""
    rng = p.rng
    top = np.array([0.01, -0.01, 0.6])
    p.stalk(np.zeros(3), top, 0.01, 0.0042, 0.0022, THISTLE * 0.8, THISTLE_PALE, 5)
    for i in range(11):
        t, turn = 0.03 + i * 0.07, i * 2.39996
        p.leaf(top * t, turn, 0.17 * (1.05 - t * 0.75), 0.052 * (1.1 - t * 0.6), THISTLE * (0.9 + rng.random() * 0.2), 0.75, 1.15, 0.3, 1, 8)
    heads = [(top, tip(0.3, 0.1))]
    for i, z in enumerate((0.36, 0.43, 0.49)):
        turn = 0.6 + i * 2.2
        foot = top * (z / top[2])
        end = foot + np.array([math.cos(turn) * 0.065, math.sin(turn) * 0.065, 0.12])
        p.tube([foot, (foot + end) / 2 + np.array([math.cos(turn), math.sin(turn), 0]) * 0.012, end], 0.002, 0.0014, THISTLE, THISTLE_PALE)
        p.leaf(foot, turn, 0.06, 0.022, THISTLE, 0.6, 1.0, 0.3, 1, 6)
        heads.append((end, tip(turn, 0.3)))
    for k, (at, axis) in enumerate(heads):
        green = THISTLE * 0.9
        p.lathe(at, axis, ((0, 0.002, green, green), (0.004, 0.0066, green * 1.2, green * 0.7), (0.010, 0.0074, green * 0.75, green * 1.2), (0.0155, 0.0052, PURPLE * 0.5, green)), 7)
        a = unit(np.cross(axis, [0.2, 1, 0.1]))
        b, down = np.cross(axis, a), k == 2
        for j in range(24):
            s, lift = j * 2.39996, 0.75 + 0.8 * math.sqrt(1 - (j + 0.5) / 24)
            d = (a * math.cos(s) + b * math.sin(s)) * math.cos(lift) + axis * math.sin(lift)
            w, root = unit(np.cross(d, axis + a * 0.1)) * 0.0011, at + axis * 0.014
            colours = [WHITE * 0.6, WHITE * 0.6, WHITE * 0.9, WHITE * 0.9] if down else [PURPLE * 0.7, PURPLE * 0.7, PURPLE_LIGHT, PURPLE]
            p.add([root - w * 0.5, root + w * 0.5, root + d * 0.0135 + w, root + d * 0.0135 - w], [(0, 1, 2), (0, 2, 3)], colours)


# The order is the `weeds` list of the manifest; src/city3d/three/cropFieldPlan.ts picks among a kind's plants.
PLANTS = (
    ("grass", "low", grass_low),
    ("grass", "tall", grass_tall),
    ("grass", "seeding", grass_seeding),
    ("mayweed", "open", mayweed),
    ("dock", "seed", dock),
    ("thistle", "open", thistle),
)


def build_plants():
    out = []
    for i, (kind, state, make) in enumerate(PLANTS):
        plant = Weed(np.random.default_rng(5100 + i))
        make(plant)
        out.append((kind, state, plant.finish()))
    return out


# ------------------------------------------------------------------ soil and turf


def ball():
    """An icosahedron with every face split in four, on the unit sphere."""
    g = (1 + math.sqrt(5)) / 2
    verts = [unit(np.array(v, float)) for v in ((-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1))]
    faces, middle, out = ((0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)), {}, []

    def half(a, b):
        key = (min(a, b), max(a, b))
        if key not in middle:
            middle[key] = len(verts)
            verts.append(unit(verts[a] + verts[b]))
        return middle[key]

    for a, b, c in faces:
        ab, bc, ca = half(a, b), half(b, c), half(c, a)
        out += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
    return np.array(verts), out


BALL = ball()


def clod(rng):
    """A broken lump of earth, about 1 across, flattish and angular."""
    verts, faces = BALL
    cuts = [(unit(rng.normal(size=3)), 0.42 + rng.random() * 0.34) for _ in range(9)]
    pts = verts * (0.92 + rng.random((len(verts), 1)) * 0.16)
    for normal, limit in cuts:
        over = pts @ normal - limit
        pts = pts - np.outer(np.maximum(0, over), normal)
    pts = pts * np.array([0.6, 0.45 + rng.random() * 0.15, 0.3 + rng.random() * 0.12])
    k = rng.random()
    tone = (EARTH * (1 - k) + EARTH_DRY * k) * (0.85 + rng.random() * 0.3)
    colours = tone[None] * (0.82 + rng.random((len(verts), 1)) * 0.3) * (0.75 + 0.35 * np.clip(pts[:, 2:] / 0.3 + 0.4, 0, 1))
    return pts, faces, colours


def field_noise(rng, size, low, high, power):
    """Tiling noise, -1..1, whose waves fit `low` to `high` times into the picture."""
    f = np.fft.fftfreq(size, 1 / size)
    r = np.hypot(*np.meshgrid(f, f))
    band = np.where((r >= low) & (r <= high), 1 / np.maximum(r, 1) ** power, 0)
    n = np.real(np.fft.ifft2(np.fft.fft2(rng.normal(size=(size, size))) * band))
    return n / np.abs(n).max()


def ground_mesh(name, meters, height, colours, margin=0.1):
    """A mesh over one period of the height field and a margin round it; row 0 is y = -meters/2."""
    n = len(height)
    m = int(n * margin)
    index = np.arange(-m, n + m + 1)
    x, y = np.meshgrid(index / n * meters - meters / 2, index / n * meters - meters / 2)
    grid = np.ix_(index % n, index % n)
    verts, side = np.c_[x.ravel(), y.ravel(), height[grid].ravel()], len(index)
    a = (np.arange(side - 1)[:, None] * side + np.arange(side - 1)[None]).ravel()
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], np.c_[a, a + 1, a + side + 1, a + side].tolist())
    attribute = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attribute.data.foreach_set("color", np.c_[colours[grid].reshape(-1, 3), np.ones(side * side)].astype(np.float32).ravel())
    mesh.shade_smooth()
    return mesh


def scatter(studio, rng, meshes, count, meters, height, size_of, where=None, sink=0.0, tilt=0.0):
    """Objects at random over the period, with copies past its sides so that the picture repeats."""
    n = len(height)
    for _ in range(count):
        u, v = rng.random(2)
        if where is not None and rng.random() > where[int(v * n), int(u * n)]:
            continue
        size, turn, mesh = size_of(rng), rng.random() * 6.28, meshes[rng.integers(len(meshes))]
        lean = ((rng.random() - 0.5) * tilt, (rng.random() - 0.5) * tilt)
        z = height[int(v * n), int(u * n)] - sink * size
        for wx in (-1, 0, 1):
            for wy in (-1, 0, 1):
                x, y = (u + wx - 0.5) * meters, (v + wy - 0.5) * meters
                if max(abs(x), abs(y)) < meters / 2 + 0.2:
                    studio.place(mesh, x, y, turn, size, lean)
                    studio.objects[-1].location.z = z


def from_above(studio, meters, full, name):
    size, above = (GROUND_PX, GROUND_PX), (0, 0, 10)
    rgb, _ = studio.render(size, meters, above, (0, 0, 0), 48)
    level, _ = studio.render(size, meters, above, (0, 0, 0), 8, studio.height)
    studio.clear()
    # From the lowest hollow; the same place in the range for every version of the picture.
    low = np.percentile(level[..., 0], 0.5)
    height = np.clip((level[..., 0] - low) / full, 0, 1)
    print(f"[crops] {name}: height {height.mean():.3f}, colour {rgb.mean((0, 1))}", flush=True)
    write_plain(studio.folder, f"{ID}-{name}", rgb, height)
    return {"name": f"{ID}-{name}", "width": GROUND_PX, "height": GROUND_PX, "meters": [meters] * 2, "meanColour": rounded(rgb.mean((0, 1))), "meanHeight": round(float(height.mean()), 3)}


def straws(rng, count=10):
    out = []
    for i in range(count):
        p = Weed(rng)
        length = 0.05 + rng.random() * 0.1
        colour = (STRAW if rng.random() < 0.6 else STRAW_GREY) * (0.8 + rng.random() * 0.3)
        p.tube([np.array([-length / 2, 0, 0.003]), np.array([0, (rng.random() - 0.5) * 0.02, 0.005]), np.array([length / 2, 0, 0.003])], 0.0018, 0.0014, colour, colour)
        out.append(painted_mesh(f"straw{i}", p.verts, p.faces, p.colours))
    return out


def clod_meshes(rng, count=24):
    out = []
    for i in range(count):
        pts, faces, colours = clod(rng)
        out.append(painted_mesh(f"clod{i}", pts, faces, colours))
    return out


def soil_texture(studio, rng):
    """Slices the plough turned over, weathered and broken into clods, with a little old straw."""
    n = 384
    v = np.arange(n)[:, None] / n + 0.012 * field_noise(rng, n, 1, 6, 1.0)
    slices = (v * 11) % 1
    # A slice lies over on the one before it: a slow rise and a steep, broken face.
    ridge = np.where(slices < 0.72, slices / 0.72, (1 - slices) / 0.28)
    height = 0.05 * ridge * (0.7 + 0.5 * field_noise(rng, n, 1, 8, 0.8)) + 0.016 * field_noise(rng, n, 8, 60, 0.7) + 0.006 * field_noise(rng, n, 40, 190, 0.3)
    dry = np.clip(0.45 + 0.5 * field_noise(rng, n, 1, 20, 0.8) + 0.35 * (ridge - 0.5), 0, 1)[..., None]
    grit = 0.88 + 0.3 * field_noise(rng, n, 30, 190, 0.2)[..., None]
    colours = (EARTH_DEEP * (1 - dry) + EARTH_DRY * dry) * grit
    mesh = ground_mesh("soil", SOIL_M, height, colours)
    mesh.materials.append(studio.painted)
    studio.place(mesh, 0, 0)
    clods = clod_meshes(rng)
    scatter(studio, rng, clods, 5200, SOIL_M, height, lambda r: 0.012 + 0.028 * r.random() ** 2, sink=0.05, tilt=1.2)
    scatter(studio, rng, clods, 900, SOIL_M, height, lambda r: 0.04 + 0.075 * r.random() ** 2, 0.35 + 0.65 * ridge, sink=0.08, tilt=0.9)
    scatter(studio, rng, straws(rng), 420, SOIL_M, height, lambda r: 0.6 + r.random() * 0.6, tilt=0.4)
    seedlings = []
    for i in range(6):
        p = Weed(rng)
        tuft(p, 7, 0.012, 0.035, 0.1, 1.2)
        seedlings.append(painted_mesh(f"seedling{i}", p.verts, p.faces, p.colours))
    scatter(studio, rng, seedlings, 260, SOIL_M, height, lambda r: 0.7 + r.random(), tilt=0.2)
    return from_above(studio, SOIL_M, SOIL_RELIEF, "soil")


def turf_texture(studio, rng):
    """Short, trodden and grazed grass with bare earth between, plantain and withered blades."""
    n = 384
    earth = 0.014 * field_noise(rng, n, 1, 24, 0.8) + 0.004 * field_noise(rng, n, 30, 190, 0.3)
    dry = np.clip(0.6 + 0.5 * field_noise(rng, n, 1, 30, 0.7), 0, 1)[..., None]
    mesh = ground_mesh("earth", TURF_M, earth, (EARTH * (1 - dry) + EARTH_DRY * dry) * (0.9 + 0.25 * field_noise(rng, n, 30, 190, 0.2)[..., None]))
    mesh.materials.append(studio.painted)
    studio.place(mesh, 0, 0)
    tufts = []
    for i in range(28):
        p = Weed(rng)
        tuft(p, 13, 0.035, 0.05 + 0.055 * rng.random(), 0.12 + 0.5 * (i % 4 == 0), 1.35)
        tufts.append(painted_mesh(f"tuft{i}", p.verts, p.faces, p.colours))
    thick = np.clip(0.62 + 0.75 * field_noise(rng, n, 1, 10, 0.9), 0.05, 1)
    scatter(studio, rng, tufts, 11000, TURF_M, earth, lambda r: 0.7 + r.random() * 0.6, thick, tilt=0.3)
    plantains = []
    for i in range(6):
        p = Weed(rng)
        for k in range(7):
            p.leaf(np.zeros(3), k * 0.9 + rng.random() * 0.4, 0.05 + rng.random() * 0.03, 0.028, GRASS * (0.85 + rng.random() * 0.25), 0.5, 0.6, 0.05, 0, 5)
        plantains.append(painted_mesh(f"plantain{i}", p.verts, p.faces, p.colours))
    scatter(studio, rng, plantains, 120, TURF_M, earth, lambda r: 0.7 + r.random() * 0.6, tilt=0.2)
    scatter(studio, rng, straws(rng), 260, TURF_M, earth + 0.02, lambda r: 0.5 + r.random() * 0.6, tilt=0.5)
    return from_above(studio, TURF_M, TURF_RELIEF, "turf")


def clods_piece(rng):
    """Loose clods for beside the camera, sunk a little into the soil whose picture shows the small ones."""
    piece, count = Piece(), 11
    for i in range(count):
        pts, faces, colours = clod(rng)
        turn, reach = i * 2.39996, 0.45 * math.sqrt((i + 0.5) / count)
        size = 0.03 + 0.085 * rng.random() ** 2.5
        spin = rng.random() * 6.28
        x, y = pts[:, 0] * math.cos(spin) - pts[:, 1] * math.sin(spin), pts[:, 0] * math.sin(spin) + pts[:, 1] * math.cos(spin)
        lump = Plant(rng)
        # Every face with corners of its own: earth breaks at edges, it is not a pebble.
        whole = np.c_[x, y, pts[:, 2] + 0.07] * size
        shown = [f for f in np.array(faces) if whole[f][:, 2].max() > 0]
        corners = np.array(shown).ravel()
        lump.verts, lump.colours = list(whole[corners]), list(colours[corners] * (0.88 + 0.24 * np.repeat(rng.random(len(shown)), 3))[:, None])
        lump.faces = [(3 * k, 3 * k + 1, 3 * k + 2) for k in range(len(shown))]
        piece.plant(lump, np.array([math.cos(turn) * reach, math.sin(turn) * reach, 0]), np.ones(len(lump.verts)))
    return piece


class Ground:
    ID = ID

    def build(self, folder, pieces_only=False):
        plants = build_plants()
        if pieces_only:
            with open(os.path.join(folder, f"{ID}.json"), encoding="utf-8") as file:
                textures = json.load(file)["textures"]
        else:
            studio = Studio(folder)
            linear, alpha, cells = weed_sprites(studio, plants, PLANTS_PX, SPRITE_GRID, SPRITE, SPRITE_TOP, 1.5)
            write_atlas(folder, f"{ID}-plants", linear, alpha, cells, 1.1)
            cover = alpha[..., None]
            textures = {
                "plants": {"name": f"{ID}-plants", "width": PLANTS_PX[0], "height": PLANTS_PX[1], "meters": list(SPRITE), "meanColour": rounded((linear * cover).sum((0, 1)) / cover.sum())},
                "soil": soil_texture(studio, np.random.default_rng(6201)),
                "turf": turf_texture(studio, np.random.default_rng(6202)),
            }
        clods = clods_piece(np.random.default_rng(6203))
        weeds, facts = weed_facts(plants, SPRITE_TOP, SPRITE, SPRITE_TOP, SPRITE_GRID)
        export_pieces(folder, ID, [(clods, f"{ID}-clods"), *weeds])
        return {
            "id": ID,
            "colourScale": crop_kit.COLOUR_SCALE,
            "file": f"{ID}.glb",
            "pieces": {"clods": {"node": f"{ID}-clods", **clods.size()}},
            "weeds": facts,
            "textures": textures,
        }


CROP = Ground()
