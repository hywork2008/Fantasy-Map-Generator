"""Stonework of the religious houses (MV families `monastery.friary`, `monastery.abbey` and
`monastery.orthodoxMonastery`,
docs/plan/mv-blender-variable-kits.md §4.7, V6).

A precinct changes with every fitted plan (its church, ranges, cloister and wall follow the plan's polygons), so CE
builds the walls, roofs and floors along the plan and places these parts on them (blenderMonastery.ts). Each part is
made at the plan's unit scale (a friary church 10 m across, an abbey's 11 m: CE scales a part with the precinct) on
the wall face z = 0, with x along the wall, y up and +z out of the wall; an arcade bay stands on its own centre line.

Sources:
- The friars' churches: long aisleless preaching naves lit by tall lancets between stepped buttresses, a west
  doorway of several orders under a group of lancets, and a small bellcote astride the ridge in place of a tower
  (Martin, Franciscan Architecture in England, 1937; the Greyfriars of Reading, c. 1285-1311, and the Blackfriars of
  Norwich, 1440-70).
- The abbeys: the cloister walk of arches on paired colonnettes standing on a low wall (Fontenay, 1139-47; the
  cloister of Moissac, 1100), the dormitory and refectory ranges with small lancets and round-headed doors, and the
  crossing tower with a belfry stage of paired louvred openings (Fontenay; Buildwas, c. 1150-80).
- The precinct wall with a saddleback coping and the gatehouse's broad pointed arch (Battle Abbey gatehouse, 1338).
- The Orthodox monasteries: a cross-in-square church of limewashed walls with tall round-headed windows and round
  portals, its drum of twelve faces under an onion dome with the three-barred cross (the Church of the Intercession on
  the Nerl, 1165; the cathedrals of the Kirillo-Belozersky and Ferapontov monasteries, 15th c.; Brumfield, A History
  of Russian Architecture, 1993).
- The houses of other faiths on the Orthodox plan (plan D4), each under its own crown: a classical sanctuary's,
  college's or folk shrine's low dome and square-headed windows and doorway (Vitruvius IV.6; the Pantheon), an
  Islamic khanqah's pointed dome, horseshoe windows and minaret (Cairo, 14th-15th c.), a Dharmic vihara's stupa
  (Sanchi; Nalanda) and an East Asian hall's tiered roofs and pagoda (Hōryū-ji).

All parts are written to one file per level: `monastery-parts.<level>.json`, `{part: {positions, normals, colors,
triangles, bounds}}`.
"""

import json
import math
import os

import bmesh
from mathutils import Matrix

from kit import _link, box, cylinder, finish, mv, prism, prism_z
from masonry import arch_band, arch_wall, ngon, pointed, sharp, stack, stone_cross

MODEL_ID = "monastery-parts"
SEED = 150
LEVELS = ("low", "high")
AO_DISTANCE = 1.2
PART = "lancet"

STONE = {"rgb": (0.7, 0.66, 0.58), "vary": 0.1, "grime": 0.25, "freq": 4.0}
DRESSED = {"rgb": (0.76, 0.72, 0.64), "vary": 0.06, "grime": 0.2, "freq": 6.0}
GLASS = {"rgb": (0.1, 0.12, 0.13), "vary": 0.06, "grime": 0.0, "ao": 0.3, "freq": 9.0}
LEAD = {"rgb": (0.22, 0.23, 0.24), "vary": 0.03, "grime": 0.0, "ao": 0.4}
OAK = {"rgb": (0.36, 0.26, 0.17), "vary": 0.12, "grime": 0.1, "freq": 7.0}
IRON = {"rgb": (0.16, 0.15, 0.14), "vary": 0.04, "grime": 0.0}
BRONZE = {"rgb": (0.46, 0.34, 0.18), "vary": 0.06, "grime": 0.0, "ao": 0.6}
LOUVRE = {"rgb": (0.33, 0.27, 0.2), "vary": 0.1, "grime": 0.0}
DARK = {"rgb": (0.07, 0.06, 0.05), "vary": 0.0, "grime": 0.0, "ao": 0.0}
ONION = {"rgb": (0.27, 0.42, 0.36), "vary": 0.06, "grime": 0.0, "ao": 0.6, "freq": 3.0}
PLASTER = {"rgb": (0.88, 0.85, 0.79), "vary": 0.04, "grime": 0.15, "freq": 3.0}
LATTICE = {"rgb": (0.2, 0.15, 0.1), "vary": 0.06, "grime": 0.0, "ao": 0.4}
BRASS = {"rgb": (0.72, 0.58, 0.28), "vary": 0.05, "grime": 0.0, "ao": 0.5}
ROOF_TILE = {"rgb": (0.26, 0.27, 0.28), "vary": 0.06, "grime": 0.0, "freq": 6.0}
LIME = {"rgb": (0.86, 0.83, 0.77), "vary": 0.04, "grime": 0.1, "freq": 3.0}
GILT = {"rgb": (0.78, 0.6, 0.26), "vary": 0.05, "grime": 0.0, "ao": 0.5}


def ghost_wall(o, w=6.0, h=9.0):
    """The wall face the part stands on: it shades the part in the bake and is not written out."""
    wall = box("wall", (-w / 2, 0, -0.4), (w / 2, h, 0.0), STONE)
    wall["ghost"] = True
    o.append(wall)


def pointed_light(name, a, b, spring, z, paint, k=1.0, n=5, sill=0.0):
    """A flat pointed opening from the sill to its apex, at depth z: the glass or the door in its frame."""
    pts = [(a, sill), (b, sill), *reversed(pointed(a, b, spring, k, n))]
    return sharp(prism(name, pts, z - 0.01, z, paint))


def round_light(name, a, b, spring, z, paint, n=6, sill=0.0):
    r = (b - a) / 2
    c = (a + b) / 2
    arc = [(c + r * math.cos(math.pi * i / n), spring + r * math.sin(math.pi * i / n)) for i in range(n + 1)]
    return sharp(prism(name, [(a, sill), (b, sill), *arc], z - 0.01, z, paint))


def plain_light(o, name, w, spring, depth, band, k, paint=GLASS):
    """Low: a pointed light set on a plain pointed surround, two prisms of a few faces."""
    a, b = -w / 2 - band, w / 2 + band
    outline = [(a, -0.1), (b, -0.1), *reversed(pointed(a, b, spring, k * w / (w + 2 * band) + band / (w + 2 * band), 2))]
    o.append(sharp(prism(f"{name}-surround", outline, 0.0, depth, DRESSED)))
    o.append(pointed_light(f"{name}-light", -w / 2, w / 2, spring, depth + 0.012, paint, k, 2))


def frame(o, name, w, spring, depth, band, k, n):
    """A chamfered stone frame round a pointed opening w wide: jambs, the arch's ring and a weathered sill."""
    o.append(sharp(box(f"{name}-jamb-l", (-w / 2 - band, 0, 0), (-w / 2, spring, depth), DRESSED)))
    o.append(sharp(box(f"{name}-jamb-r", (w / 2, 0, 0), (w / 2 + band, spring, depth), DRESSED)))
    o.append(arch_band(f"{name}-ring", -w / 2, w / 2, spring, band, 0, depth, DRESSED, k, n))
    o.append(sharp(prism_z(f"{name}-sill", [(0, -0.14), (depth + 0.08, -0.06), (depth + 0.08, 0), (0, 0)],
                           -w / 2 - band - 0.04, w / 2 + band + 0.04, DRESSED)))


def lancet(o, high):
    """A nave or apse lancet: a light 0.8 m wide springing at 1.9 m, glazed in lead quarries, in a chamfered frame."""
    ghost_wall(o)
    w, spring = 0.8, 1.9
    if not high:
        plain_light(o, "lancet", w, spring, 0.12, 0.14, 1.0)
        return
    n = 6
    frame(o, "lancet", w, spring, 0.12, 0.14, 1.0, n)
    o.append(pointed_light("glass", -w / 2, w / 2, spring, 0.03, GLASS, 1.0, n))
    if high:
        for y in (0.65, 1.3):
            o.append(sharp(box(f"bar{y}", (-w / 2, y - 0.015, 0.03), (w / 2, y + 0.015, 0.045), IRON)))
        o.append(sharp(box("mullion-lead", (-0.012, 0, 0.03), (0.012, spring + 0.4, 0.04), LEAD)))


def west_window(o, high):
    """The west window: three stepped lancets under one hood mould, the middle one tallest."""
    ghost_wall(o, 8, 9)
    n = 6 if high else 2
    w = 0.7
    for i, (x, spring) in enumerate(((-1.05, 2.3), (0.0, 2.9), (1.05, 2.3))):
        part = []
        if high:
            frame(part, f"light{i}", w, spring, 0.14, 0.13, 1.0, n)
            part.append(pointed_light(f"glass{i}", -w / 2, w / 2, spring, 0.03, GLASS, 1.0, n))
        else:
            plain_light(part, f"light{i}", w, spring, 0.14, 0.13, 1.0)
        for obj in part:
            obj.data.transform(Matrix.Translation(mv(x, 0, 0)))
        o.extend(part)
    o.append(arch_band("hood", -1.65, 1.65, 2.3, 0.12, 0, 0.2, DRESSED, 0.75, n + 2))
    if high:
        o.append(sharp(box("hood-stop-l", (-1.85, 2.15, 0), (-1.6, 2.35, 0.2), DRESSED)))
        o.append(sharp(box("hood-stop-r", (1.6, 2.15, 0), (1.85, 2.35, 0.2), DRESSED)))


def buttress(o, high):
    """A buttress for a 7.2 m wall: two set-offs with weathered tops, dying into the wall under the eaves."""
    ghost_wall(o, 3, 8)
    profile = [(0, 0), (0.9, 0), (0.9, 2.4), (0.62, 2.8), (0.62, 5.0), (0.36, 5.5), (0.36, 6.2), (0, 6.9)]
    o.append(prism_z("buttress", profile, -0.38, 0.38, STONE))
    o.append(sharp(prism_z("plinth", [(0, 0), (1.0, 0), (1.0, 0.45), (0.9, 0.55), (0, 0.55)], -0.46, 0.46, DRESSED)))
    if high:
        for y, d in ((2.4, 0.9), (5.0, 0.62)):
            o.append(sharp(box(f"setoff{y}", (-0.4, y - 0.06, 0), (0.4, y, d + 0.04), DRESSED)))


def portal(o, high):
    """The west doorway: three orders stepping back to oak doors 1.8 m wide, nook shafts with capitals, and a gablet
    over the outer order."""
    ghost_wall(o, 8, 8)
    n = 7 if high else 3
    w, spring = 1.8, 2.5
    orders = ((0.16, 0.42), (0.16, 0.28), (0.16, 0.14)) if high else ((0.48, 0.42),)
    for k, (band, z1) in enumerate(orders):
        a = w / 2 + 0.16 * (2 - k) if high else w / 2
        o.append(arch_band(f"order{k}", -a, a, spring, band, 0, z1, DRESSED, 1.0, n))
        for side in (-1, 1):
            x0, x1 = sorted((side * a, side * (a + band)))
            o.append(sharp(box(f"jamb{k}{side}", (x0, 0, 0), (x1, spring, z1), STONE)))
    if high:
        for k in range(3):
            a = w / 2 + 0.16 * (2 - k) + 0.08
            z = 0.42 - 0.14 * k
            for side in (-1, 1):
                o.append(sharp(cylinder(f"shaft{k}{side}", (side * a, 0.3, z), 0.06, spring - 0.5, DRESSED, segments=8)))
                # Inside the outer order's depth, so High stands where Low does.
                o.append(sharp(box(f"capital{k}{side}", (side * a - 0.1, spring - 0.22, z - 0.06),
                                   (side * a + 0.1, spring - 0.02, z + 0.06), DRESSED)))
    o.append(pointed_light("doors", -w / 2, w / 2, spring, 0.02, OAK, 1.0, n))
    o.append(sharp(box("door-joint", (-0.012, 0, 0.02), (0.012, spring + 0.8, 0.035), DARK)))
    if high:
        for y in (0.6, 1.6):
            o.append(sharp(box(f"strap{y}", (-0.85, y, 0.02), (0.85, y + 0.06, 0.04), IRON)))
    outer = w / 2 + 0.48
    apex = spring + (2 * outer) * math.sin(math.acos(0.5)) + 0.4
    o.append(prism("gablet", [(-outer - 0.1, spring + 0.9), (outer + 0.1, spring + 0.9), (0, apex)], 0, 0.42, STONE))
    o.append(sharp(prism("gablet-coping",
                         [(-outer - 0.22, spring + 0.84), (-outer - 0.1, spring + 0.84), (0, apex), (0, apex + 0.16)],
                         -0.02, 0.48, DRESSED)))
    o.append(sharp(prism("gablet-coping-r",
                         [(outer + 0.1, spring + 0.84), (outer + 0.22, spring + 0.84), (0, apex + 0.16), (0, apex)],
                         -0.02, 0.48, DRESSED)))


def range_window(o, high):
    """A small lancet of the claustral ranges (the dormitory and refectory): 0.45 m wide, springing at 0.9 m."""
    ghost_wall(o, 3, 3)
    w, spring = 0.45, 0.9
    if not high:
        plain_light(o, "light", w, spring, 0.1, 0.1, 0.8)
        return
    n = 4
    frame(o, "light", w, spring, 0.1, 0.1, 0.8, n)
    o.append(pointed_light("glass", -w / 2, w / 2, spring, 0.03, GLASS, 0.8, n))


def range_door(o, high):
    """A round-headed door of the ranges, 1.0 m wide, springing at 1.9 m, in a plain chamfered surround."""
    ghost_wall(o, 4, 4)
    n = 8 if high else 4
    w, spring = 1.0, 1.9
    o.append(sharp(box("jamb-l", (-w / 2 - 0.16, 0, 0), (-w / 2, spring, 0.12), DRESSED)))
    o.append(sharp(box("jamb-r", (w / 2, 0, 0), (w / 2 + 0.16, spring, 0.12), DRESSED)))
    r0, r1 = w / 2, w / 2 + 0.16
    bm = bmesh.new()
    rows = []
    for r, z in ((r0, 0.12), (r1, 0.12), (r1, 0.0), (r0, 0.0)):
        rows.append([bm.verts.new(mv(r * math.cos(math.pi * i / n), spring + r * math.sin(math.pi * i / n), z))
                     for i in range(n + 1)])
    for i in range(n):
        for k in range(4):
            q = (k + 1) % 4
            bm.faces.new([rows[k][i], rows[k][i + 1], rows[q][i + 1], rows[q][i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o.append(sharp(_link("ring", bm, DRESSED)))
    o.append(round_light("door", -w / 2, w / 2, spring, 0.03, OAK, n))
    if high:
        for y in (0.4, 1.4):
            o.append(sharp(box(f"strap{y}", (-0.45, y, 0.03), (0.45, y + 0.05, 0.05), IRON)))


def colonnettes(o, high, x, name):
    """A pair of colonnettes across the arcade on one base and under one capital, standing on the low wall."""
    seg = 6 if high else 4
    o.append(sharp(box(f"{name}-base", (x - 0.2, 0.55, -0.24), (x + 0.2, 0.7, 0.24), DRESSED)))
    for z in (-0.12, 0.12):
        o.append(sharp(cylinder(f"{name}-shaft{z}", (x, 0.7, z), 0.075, 1.05, DRESSED, segments=seg)))
    o.append(sharp(stack(f"{name}-capital", [(1.75, [(x - 0.12, -0.2), (x + 0.12, -0.2), (x + 0.12, 0.2), (x - 0.12, 0.2)]),
                                             (1.93, [(x - 0.22, -0.28), (x + 0.22, -0.28), (x + 0.22, 0.28), (x - 0.22, 0.28)])],
                         DRESSED)))
    o.append(sharp(box(f"{name}-abacus", (x - 0.24, 1.93, -0.3), (x + 0.24, 2.0, 0.3), DRESSED)))


def arcade_bay(o, high):
    """One bay of the cloister arcade, 1.6 m between colonnette centres: the low wall, the colonnettes at x = 0 and a
    pointed arch to the next pair, its spandrel walled up to the walk's eaves at 2.8 m. The arcade's centre line is
    z = 0 (the garth to +z); CE stretches the bay along the walk and adds a last pair at each corner (arcade-pier)."""
    bay = 1.6
    if not high:
        # Low: the wall, one block for the colonnettes and the walled arch, under the same string course.
        o.append(sharp(box("low-wall", (0.0, 0, -0.29), (bay, 0.58, 0.29), STONE)))
        o.append(sharp(box("pair", (-0.12, 0.58, -0.2), (0.12, 2.0, 0.2), DRESSED)))
        o.append(arch_wall("spandrel", 0.12, bay - 0.12, 2.0, 2.82, -0.29, 0.29, STONE, 0.6, 2))
        return
    n = 5
    o.append(box("low-wall", (0.0, 0, -0.25), (bay, 0.55, 0.25), STONE))
    o.append(sharp(box("low-wall-cap", (0.0, 0.5, -0.29), (bay, 0.58, 0.29), DRESSED)))
    colonnettes(o, high, 0.0, "pair")
    o.append(arch_wall("spandrel", 0.24, bay - 0.24, 2.0, 2.72, -0.25, 0.25, STONE, 0.6, n))
    o.append(arch_band("arch-ring-g", 0.24, bay - 0.24, 2.0, 0.08, 0.25, 0.29, DRESSED, 0.6, n))
    o.append(sharp(box("string", (0.0, 2.72, -0.29), (bay, 2.82, 0.29), DRESSED)))


def arcade_pier(o, high):
    """The last pair of colonnettes of a walk, at a corner of the garth."""
    if not high:
        o.append(sharp(box("pier", (-0.29, 0.0, -0.29), (0.29, 2.82, 0.29), STONE)))
        return
    colonnettes(o, high, 0.0, "pair")
    o.append(sharp(box("pier-cap", (-0.29, 2.0, -0.29), (0.29, 2.82, 0.29), STONE)))


def bellcote(o, high):
    """A friary's stone bellcote astride the nave's ridge: a pier each side of a pointed opening with its bell, a
    gabled top and a small cross. Its foot (y = 0) sits on the ridge; the base runs down into the roof."""
    n = 6 if high else 3
    o.append(box("base", (-0.95, -1.4, -0.55), (0.95, 0.4, 0.55), STONE))
    for side in (-1, 1):
        x0, x1 = sorted((side * 0.95, side * 0.55))
        o.append(box(f"pier{side}", (x0, 0.4, -0.45), (x1, 1.9, 0.45), STONE))
    o.append(arch_wall("head", -0.55, 0.55, 1.9, 2.55, -0.45, 0.45, STONE, 1.0, n))
    o.append(prism("gable", [(-1.05, 2.55), (1.05, 2.55), (0, 3.4)], -0.5, 0.5, STONE))
    o.append(sharp(box("bell-beam", (-0.6, 2.05, -0.06), (0.6, 2.17, 0.06), OAK)))
    rings = [(1.98, 0.08), (1.9, 0.16), (1.7, 0.2), (1.45, 0.25), (1.35, 0.27)]
    seg = 12 if high else 6
    o.append(stack("bell", [(y, ngon(2 * r, seg)) for y, r in reversed(rings)], BRONZE, smooth=True))
    stone_cross("cross", 3.35, 0.7, 0.42, 0.1, DRESSED, o, high)


def belfry(o, high):
    """The belfry stage's opening on each face of a crossing tower: two louvred lancets under one arch, a shaft between."""
    ghost_wall(o, 4, 4)
    n = 6 if high else 3
    for x in (-0.42, 0.42):
        part = []
        if high:
            frame(part, f"light{x}", 0.56, 1.5, 0.1, 0.1, 1.0, n)
            part.append(pointed_light(f"dark{x}", -0.28, 0.28, 1.5, 0.005, DARK, 1.0, n))
        else:
            plain_light(part, f"light{x}", 0.56, 1.5, 0.1, 0.1, 1.0, LOUVRE)
        if high:
            for k in range(5):
                y = 0.2 + k * 0.3
                part.append(sharp(prism_z(f"louvre{x}{k}", [(0.02, y), (0.09, y - 0.12), (0.09, y - 0.08), (0.02, y + 0.04)],
                                          -0.28, 0.28, LOUVRE)))
        for obj in part:
            obj.data.transform(Matrix.Translation(mv(x, 0, 0)))
        o.extend(part)
    if high:
        o.append(arch_band("hood", -0.95, 0.95, 1.5, 0.1, 0, 0.16, DRESSED, 0.8, n + 1))


def gate_arch(o, high):
    """The gatehouse's broad pointed arch, 3.0 m wide and springing at 2.0 m, with a hood mould; the passage behind is
    open (CE leaves the wall open and lines it)."""
    ghost_wall(o, 6, 6)
    n = 7 if high else 3
    w, spring = 3.0, 2.0
    for side in (-1, 1):
        x0, x1 = sorted((side * w / 2, side * (w / 2 + 0.3)))
        o.append(sharp(box(f"jamb{side}", (x0, 0, 0), (x1, spring, 0.16), DRESSED)))
    o.append(arch_band("ring", -w / 2, w / 2, spring, 0.3, 0, 0.16, DRESSED, 0.75, n))
    o.append(arch_band("hood", -w / 2 - 0.3, w / 2 + 0.3, spring, 0.1, 0, 0.26, DRESSED, 0.72, n))


def coping(o, high):
    """A metre of the precinct wall's saddleback coping, 0.64 m across with drips; CE stretches it along the wall."""
    o.append(sharp(prism_z("coping", [(-0.32, 0), (0.32, 0), (0.32, 0.08), (0.0, 0.24), (-0.32, 0.08)], -0.5, 0.5, DRESSED)))


def round_ring(name, w, spring, band, z0, z1, paint, n):
    """A semicircular moulding over an opening w wide, `band` wide, between z0 and z1."""
    r0, r1 = w / 2, w / 2 + band
    bm = bmesh.new()
    rows = []
    for r, z in ((r0, z1), (r1, z1), (r1, z0), (r0, z0)):
        rows.append([bm.verts.new(mv(r * math.cos(math.pi * i / n), spring + r * math.sin(math.pi * i / n), z))
                     for i in range(n + 1)])
    for i in range(n):
        for k in range(4):
            q = (k + 1) % 4
            bm.faces.new([rows[k][i], rows[k][i + 1], rows[q][i + 1], rows[q][i]])
    for i in (0, n):
        bm.faces.new([rows[k][i] for k in range(4)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint))


def round_window(o, high):
    """An Orthodox church's window: a tall round-headed light 0.7 m wide, springing at 1.6 m, under a moulded
    surround with a kokoshnik-like hood (the churches of Novgorod and Vladimir, 12th c.)."""
    ghost_wall(o)
    w, spring = 0.7, 1.6
    if not high:
        # Low: the light on a plain round-headed surround, two prisms of a few faces.
        r = w / 2 + 0.12
        arc = [(r * math.cos(math.pi * i / 4), spring + r * math.sin(math.pi * i / 4)) for i in range(5)]
        o.append(sharp(prism("surround", [(-r, -0.1), (r, -0.1), *arc], 0.0, 0.1, DRESSED)))
        o.append(round_light("glass", -w / 2, w / 2, spring, 0.112, GLASS, 4))
        return
    n = 8
    o.append(sharp(box("jamb-l", (-w / 2 - 0.12, 0, 0), (-w / 2, spring, 0.1), DRESSED)))
    o.append(sharp(box("jamb-r", (w / 2, 0, 0), (w / 2 + 0.12, spring, 0.1), DRESSED)))
    o.append(round_ring("ring", w, spring, 0.12, 0, 0.1, DRESSED, n))
    o.append(round_light("glass", -w / 2, w / 2, spring, 0.03, GLASS, n))
    if high:
        o.append(round_ring("hood", w + 0.36, spring, 0.08, 0, 0.16, DRESSED, n + 2))
        o.append(sharp(prism_z("sill", [(0, -0.12), (0.18, -0.05), (0.18, 0), (0, 0)], -w / 2 - 0.16, w / 2 + 0.16, DRESSED)))


def round_portal(o, high):
    """The west door of an Orthodox church: a round-headed portal of two orders round oak doors 1.6 m wide."""
    ghost_wall(o, 6, 6)
    n = 10 if high else 5
    w, spring = 1.6, 2.3
    for k, (band, z1) in enumerate(((0.18, 0.3), (0.16, 0.15)) if high else ((0.34, 0.3),)):
        a = w + 2 * (0.16 if (high and k == 0) else 0)
        for side in (-1, 1):
            x0, x1 = sorted((side * a / 2, side * (a / 2 + band)))
            o.append(sharp(box(f"jamb{k}{side}", (x0, 0, 0), (x1, spring, z1), DRESSED)))
        o.append(round_ring(f"order{k}", a, spring, band, 0, z1, DRESSED, n))
    o.append(round_light("doors", -w / 2, w / 2, spring, 0.02, OAK, n))
    o.append(sharp(box("door-joint", (-0.012, 0, 0.02), (0.012, spring + w / 2, 0.035), DARK)))


def drum(o, high):
    """The drum under a dome: a ring of twelve faces 1 unit in radius and 2 high, a round-headed window in every other
    face, a cornice; CE scales it to the plan's drum and height."""
    sides = 12
    r = 1.0
    o.append(stack("drum", [(0.0, ngon(2 * r, sides)), (2.0, ngon(2 * r, sides))], LIME))
    o.append(sharp(stack("cornice", [(2.0, ngon(2 * r + 0.16, sides)), (2.12, ngon(2 * r + 0.2, sides))], DRESSED)))
    o.append(sharp(stack("base", [(0.0, ngon(2 * r + 0.12, sides)), (0.18, ngon(2 * r + 0.12, sides))], DRESSED)))
    apothem = r
    n = 6 if high else 3
    for k in range(0, sides, 2):
        a = 2 * math.pi * k / sides
        part = [round_light(f"w{k}", -0.16, 0.16, 1.35, 0.012, GLASS, n, sill=0.65)]
        if high:
            part.append(round_ring(f"wr{k}", 0.32, 1.35, 0.06, 0, 0.05, DRESSED, n))
        for obj in part:
            obj.data.transform(Matrix.Rotation(-a, 4, "Z") @ Matrix.Translation(mv(0, 0, apothem)))
        o.extend(part)


def onion(o, high):
    """An onion dome 1 unit in radius at its widest, on its neck, with the Orthodox cross of three bars (the upper for
    the title, the slanted foot-rest) on a gilded ball; CE scales it with the drum."""
    seg = 16 if high else 8
    profile = [(0.92, 0.0), (1.0, 0.25), (1.06, 0.55), (1.0, 0.85), (0.8, 1.15), (0.5, 1.45), (0.22, 1.72), (0.08, 1.92),
               (0.06, 2.05)]
    if not high:
        profile = profile[::2] + [profile[-1]]
    o.append(stack("onion", [(y, ngon(2 * r, seg)) for r, y in profile], ONION, smooth=True))
    o.append(stack("ball", [(2.05, ngon(0.12, 8)), (2.12, ngon(0.22, 8)), (2.2, ngon(0.12, 8))], GILT, smooth=True))
    t = 0.035
    o.append(sharp(box("upright", (-t, 2.2, -t), (t, 3.25, t), GILT)))
    for y, half in ((2.95, 0.3), (3.13, 0.16)):
        o.append(sharp(box(f"bar{y}", (-half, y - t, -t), (half, y + t, t), GILT)))
    foot = sharp(box("foot", (-0.2, -t, -t), (0.2, t, t), GILT))
    foot.data.transform(Matrix.Translation(mv(0, 2.5, 0)) @ Matrix.Rotation(math.radians(-20), 4, "Y"))
    o.append(foot)


def square_window(o, high):
    """A square-headed window 0.6 m wide and 1.1 m high under a stone lintel, on a sill: the plain light of a classical
    sanctuary's or a college's ranges, of a temple monastery's halls and of a folk shrine."""
    ghost_wall(o, 3, 3)
    w, h = 0.6, 1.1
    if not high:
        o.append(sharp(box("frame", (-w / 2 - 0.1, -0.08, 0), (w / 2 + 0.1, h + 0.14, 0.08), DRESSED)))
        o.append(sharp(box("light", (-w / 2, 0, 0.08), (w / 2, h, 0.09), GLASS)))
        return
    o.append(sharp(box("lintel", (-w / 2 - 0.16, h, 0), (w / 2 + 0.16, h + 0.18, 0.12), DRESSED)))
    o.append(sharp(box("sill", (-w / 2 - 0.1, -0.1, 0), (w / 2 + 0.1, 0, 0.14), DRESSED)))
    for side in (-1, 1):
        x0, x1 = sorted((side * w / 2, side * (w / 2 + 0.1)))
        o.append(sharp(box(f"jamb{side}", (x0, 0, 0), (x1, h, 0.08), DRESSED)))
    o.append(sharp(box("light", (-w / 2, 0, 0.02), (w / 2, h, 0.03), GLASS)))
    for x in (-0.1, 0.1):
        o.append(sharp(box(f"bar{x}", (x - 0.012, 0, 0.03), (x + 0.012, h, 0.045), IRON)))


def classical_door(o, high):
    """A sanctuary's doorway: oak doors 1.4 m wide and 2.6 m high in a moulded architrave, under a frieze and a low
    pediment (the doorways of Roman temples and of the Pantheon's porch, Vitruvius IV.6)."""
    ghost_wall(o, 6, 6)
    w, h = 1.4, 2.6
    o.append(sharp(box("doors", (-w / 2, 0, 0.01), (w / 2, h, 0.03), OAK)))
    o.append(sharp(box("joint", (-0.012, 0, 0.03), (0.012, h, 0.045), DARK)))
    for side in (-1, 1):
        x0, x1 = sorted((side * w / 2, side * (w / 2 + 0.22)))
        o.append(sharp(box(f"architrave{side}", (x0, 0, 0), (x1, h + 0.22, 0.12), DRESSED)))
    o.append(sharp(box("lintel", (-w / 2 - 0.22, h, 0), (w / 2 + 0.22, h + 0.22, 0.12), DRESSED)))
    o.append(sharp(box("frieze", (-w / 2 - 0.3, h + 0.22, 0), (w / 2 + 0.3, h + 0.5, 0.16), STONE)))
    o.append(sharp(box("cornice", (-w / 2 - 0.42, h + 0.5, 0), (w / 2 + 0.42, h + 0.62, 0.26), DRESSED)))
    o.append(prism("pediment", [(-w / 2 - 0.4, h + 0.62), (w / 2 + 0.4, h + 0.62), (0, h + 1.15)], 0, 0.22, DRESSED))


def horseshoe_window(o, high):
    """An Islamic window: a pointed horseshoe arch 0.7 m wide springing at 1.1 m, filled with a wooden lattice
    (mashrabiya) and framed in a moulded band (the khanqahs and madrasas of Cairo, 14th c.)."""
    ghost_wall(o, 3, 3)
    n = 6 if high else 3
    w, spring = 0.7, 1.1
    # The horseshoe: the arch's two arcs swell past the jambs before they meet.
    pts = pointed(-w / 2 - 0.06, w / 2 + 0.06, spring - 0.05, 0.62, n)
    o.append(sharp(prism("frame", [(-w / 2 - 0.16, 0), (w / 2 + 0.16, 0), (w / 2 + 0.16, spring + 0.75),
                                   (-w / 2 - 0.16, spring + 0.75)], 0, 0.06, DRESSED)))
    o.append(sharp(prism("lattice", [(-w / 2, 0.02), (w / 2, 0.02), *reversed(pts)], 0.06, 0.075, LATTICE)))
    if high:
        for k in range(1, 5):
            y = k * spring / 4
            o.append(sharp(box(f"rail{k}", (-w / 2, y - 0.012, 0.075), (w / 2, y + 0.012, 0.09), OAK)))
        for x in (-0.18, 0.0, 0.18):
            o.append(sharp(box(f"stile{x}", (x - 0.012, 0.02, 0.075), (x + 0.012, spring, 0.09), OAK)))


def saucer_dome(o, high):
    """A low dome 1 unit in radius and 0.45 high with a small lantern: a classical sanctuary's, a college's or a folk
    shrine's crown (the Pantheon's saucer, 126; the domes of Palladio's churches)."""
    seg = 20 if high else 10
    prof = [(1.0, 0.0), (0.96, 0.15), (0.84, 0.29), (0.62, 0.4), (0.3, 0.46), (0.0, 0.47)]
    o.append(stack("dome", [(y, ngon(2 * max(r, 0.02), seg)) for r, y in prof], DRESSED, smooth=True))
    o.append(stack("lantern", [(0.42, ngon(0.36, 8)), (0.75, ngon(0.36, 8)), (0.78, ngon(0.44, 8)), (0.95, ngon(0.06, 8))],
                   DRESSED))


def islamic_dome(o, high):
    """A khanqah's dome: a pointed dome 1 unit in radius rising 1.55, limewashed, with a brass finial and crescent
    (the funerary khanqah of Faraj ibn Barquq, Cairo, 1400-11)."""
    seg = 20 if high else 10
    prof = [(1.0, 0.0), (1.0, 0.35), (0.92, 0.75), (0.74, 1.08), (0.48, 1.33), (0.2, 1.5), (0.02, 1.56)]
    if not high:
        prof = prof[::2] + [prof[-1]]
    o.append(stack("dome", [(y, ngon(2 * r, seg)) for r, y in prof], PLASTER, smooth=True))
    o.append(stack("finial", [(1.54, ngon(0.06, 6)), (2.1, ngon(0.06, 6)), (2.12, ngon(0.16, 8)), (2.24, ngon(0.16, 8)),
                              (2.26, ngon(0.04, 6))], BRASS))
    seg2 = 10 if high else 6
    for k in range(seg2):
        a0, a1 = math.pi * (0.2 + 1.6 * k / seg2), math.pi * (0.2 + 1.6 * (k + 1) / seg2)
        r = 0.24
        p0, p1 = (r * math.sin(a0), 2.52 - r * math.cos(a0)), (r * math.sin(a1), 2.52 - r * math.cos(a1))
        o.append(timber_bar(f"crescent{k}", p0, p1, 0.05, BRASS))


def timber_bar(name, a, b, size, paint):
    """A thin bar in the x/y plane from a to b."""
    (ax, ay), (bx, by) = a, b
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy) or 1e-6
    nx, ny = -dy / L * size / 2, dx / L * size / 2
    return sharp(prism(name, [(ax - nx, ay - ny), (bx - nx, by - ny), (bx + nx, by + ny), (ax + nx, ay + ny)],
                       -size / 2, size / 2, paint))


def stupa(o, high):
    """A Dharmic temple monastery's crown: the hemispherical anda 1 unit in radius on a drum, the square harmika and a
    spire of five parasols with a gilded finial (the Great Stupa of Sanchi, 3rd c. BC to 1st c. AD; the stupas of
    the viharas of Nalanda)."""
    seg = 20 if high else 10
    prof = [(1.0, 0.0), (0.98, 0.3), (0.88, 0.62), (0.68, 0.86), (0.38, 1.0), (0.0, 1.04)]
    o.append(stack("anda", [(y, ngon(2 * max(r, 0.02), seg)) for r, y in prof], PLASTER, smooth=True))
    o.append(sharp(box("harmika", (-0.26, 0.98, -0.26), (0.26, 1.28, 0.26), PLASTER)))
    o.append(sharp(box("harmika-cap", (-0.32, 1.28, -0.32), (0.32, 1.34, 0.32), STONE)))
    o.append(stack("mast", [(1.34, ngon(0.07, 6)), (2.6, ngon(0.05, 6))], GILT))
    for k in range(5):
        y = 1.48 + k * 0.24
        r = 0.42 - k * 0.07
        o.append(sharp(stack(f"parasol{k}", [(y, ngon(2 * r, 10 if high else 6)), (y + 0.05, ngon(2 * r * 0.7, 10 if high else 6))],
                             GILT)))
    o.append(stack("finial", [(2.6, ngon(0.12, 8)), (2.7, ngon(0.16, 8)), (2.85, ngon(0.02, 8))], GILT))


def hip_roof(name, half, y, rise, over, paint, flare=0.0):
    """A square hipped roof `half` across from its middle, from eaves at y up to a point, with a flare at the eaves."""
    bm = bmesh.new()
    h = half + over
    eave = [bm.verts.new(mv(x, y - flare, z)) for x, z in ((-h, -h), (h, -h), (h, h), (-h, h))]
    knee = [bm.verts.new(mv(x * 0.82, y + rise * 0.18, z * 0.82)) for x, z in ((-h, -h), (h, -h), (h, h), (-h, h))]
    apex = bm.verts.new(mv(0, y + rise, 0))
    for k in range(4):
        j = (k + 1) % 4
        bm.faces.new([eave[k], eave[j], knee[j], knee[k]])
        bm.faces.new([knee[k], knee[j], apex])
    bm.faces.new(list(reversed(eave)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return sharp(_link(name, bm, paint))


def tiered_roof(o, high):
    """An East Asian hall's crown: two tiers of hipped roofs with flared eaves over a square 2 units across, and a
    bronze finial (the Golden Hall of Hōryū-ji, c. 700; the halls of Tang monasteries)."""
    o.append(sharp(box("upper-wall", (-0.75, 0, -0.75), (0.75, 1.5, 0.75), PLASTER)))
    o.append(hip_roof("lower-roof", 1.0, 0.25, 0.7, 0.55, ROOF_TILE, 0.12))
    o.append(hip_roof("upper-roof", 0.75, 1.5, 1.1, 0.5, ROOF_TILE, 0.12))
    o.append(stack("finial", [(2.45, ngon(0.1, 8)), (3.2, ngon(0.06, 8))], BRONZE))


def minaret(o, high):
    """A minaret 16 m tall at the plan's unit: an octagonal shaft 2.6 m across, a balcony on corbels at 12.8 m, an upper
    shaft and a pointed cap with its finial (the minarets of the Cairene khanqahs, 14th-15th c.)."""
    seg = 8
    o.append(stack("base", [(0.0, ngon(3.0, 4, phase=math.pi / 4)), (3.6, ngon(3.0, 4, phase=math.pi / 4))], PLASTER))
    o.append(stack("shaft", [(3.6, ngon(2.6, seg)), (12.6, ngon(2.4, seg))], PLASTER))
    o.append(sharp(stack("corbels", [(12.3, ngon(2.4, seg)), (12.8, ngon(3.2, seg)), (13.0, ngon(3.2, seg))], DRESSED)))
    if high:
        for k in range(seg):
            a = 2 * math.pi * k / seg
            x, z = 1.5 * math.sin(a), 1.5 * math.cos(a)
            o.append(sharp(box(f"post{k}", (x - 0.05, 13.0, z - 0.05), (x + 0.05, 13.8, z + 0.05), DRESSED)))
        o.append(sharp(stack("rail", [(13.8, ngon(3.1, seg)), (13.9, ngon(3.1, seg))], DRESSED)))
    o.append(stack("upper", [(13.0, ngon(1.7, seg)), (15.4, ngon(1.6, seg))], PLASTER))
    o.append(stack("cap", [(15.4, ngon(1.9, seg)), (15.6, ngon(1.9, seg)), (16.8, ngon(1.0, seg)), (17.6, ngon(0.05, seg))],
                   STONE))
    o.append(stack("finial", [(17.5, ngon(0.06, 6)), (18.4, ngon(0.04, 6))], BRASS))


def pagoda(o, high):
    """A temple monastery's pagoda 4 m across at its foot: four storeys stepping in under flared roofs and a bronze
    finial of rings (the pagodas of Hōryū-ji, c. 700, and of the Tang monasteries)."""
    for k in range(4):
        half = 1.6 * (1 - k * 0.14)
        y = k * 2.6
        o.append(sharp(box(f"storey{k}", (-half, y, -half), (half, y + 2.1, half), PLASTER)))
        if high:
            for side in (-1, 1):
                o.append(sharp(box(f"door{k}{side}", (-0.35, y + 0.2, side * half - 0.02), (0.35, y + 1.6, side * half + 0.02),
                                   DARK)))
        o.append(hip_roof(f"roof{k}", half, y + 2.1, 0.75, 0.65, ROOF_TILE, 0.15))
    o.append(stack("finial", [(10.6, ngon(0.12, 8)), (12.4, ngon(0.06, 8))], BRONZE))
    if high:
        for k in range(5):
            y = 10.9 + k * 0.28
            o.append(sharp(stack(f"ring{k}", [(y, ngon(0.4, 8)), (y + 0.06, ngon(0.4, 8))], BRONZE)))


PARTS = {f.__name__.replace("_", "-"): f for f in (lancet, west_window, buttress, portal, range_window, range_door,
                                                   arcade_bay, arcade_pier, bellcote, belfry, gate_arch, coping,
                                                   round_window, round_portal, drum, onion, square_window,
                                                   classical_door, horseshoe_window, saucer_dome, islamic_dome, stupa,
                                                   tiered_roof, minaret, pagoda)}


def build(level="high"):
    high = level == "high"
    objects = []
    PARTS[PART](objects, high)
    finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": f"monastery-part-{PART}", "family": "monastery", "seed": SEED, "level": level,
            "source": "assets-src/models/monastery.py"}
    return objects, [], meta


def configure(model_id):
    global PART, SEED, MODEL_ID
    MODEL_ID = model_id
    PART = model_id.split(".", 1)[1]
    SEED = 150 + list(PARTS).index(PART)


def bundle(out_dir):
    """Gather the parts' files into one file per level and remove them."""
    for level in LEVELS:
        data = {}
        for name in PARTS:
            path = os.path.join(out_dir, f"monastery-part.{name}.{level}.json")
            with open(path) as f:
                part = json.load(f)
            data[name] = {k: part[k] for k in ("positions", "normals", "colors", "triangles", "bounds")}
            os.remove(path)
        with open(os.path.join(out_dir, f"monastery-parts.{level}.json"), "w") as f:
            json.dump(data, f, separators=(",", ":"))
