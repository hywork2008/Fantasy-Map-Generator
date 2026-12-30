"""Caravel, sloop and river barge (MV families `ship.caravel`, `ship.sloop`, `ship.barge`) for CE's harbours.

Designed from the record, not from any other MV model:
- Caravel: the Portuguese caravela latina of the 15th century, the ship of the voyages down the African coast:
  a light carvel-built hull of some 20-30 m with a square (transom) stern, a raised after-deck (tolda) and a low
  bow, and two or three masts with lateen sails on long slanting yards (Wikipedia "Caravel"; the caravels of
  Bartolomeu Dias and of Columbus' Niña before she was re-rigged).
- Sloop: a small single-masted vessel rigged fore and aft, a gaff mainsail with a boom and a headsail set to a
  bowsprit (Wikipedia "Sloop"); CE's small trading craft in every period.
- River barge: flat-bottomed cargo craft of the rivers, shallow, with raked ends that ride up onto the water, towed
  from the bank or poled, the steersman's shelter at the stern under a hooped cover; cargo stowed on the floor
  amidships (Wikipedia "Barge").

CE's contract (shipMeshes.ts): the bow toward +x, the waterline at y = 0; the mesh named `hull-topsides` gives the
hull's length and centre, to which CE scales each ship (and its beam to the type's proportion); sailing ships are
built with their sails set or furled. Each ship is two or three models: the hull (named so by the game), the rest
with the sails set, and with them furled. The hull keeps CE's base proportions (sloop 16 x 5, caravel 25 x 7.5,
barge 18 x 4.8 m).
"""

import math

import bmesh

import props
from kit import _link, box, cylinder, finish, log, mv, slab
from masonry import sharp

MODEL_ID = "ship.caravel"
KIND = "caravel"
PART = "hull"  # hull, set, furled
SEED = 80
LEVELS = ("high",)  # CE draws the one default form
AO_DISTANCE = 1.5

HULL = {"rgb": (0.42, 0.3, 0.2), "vary": 0.1, "streak": 0.15, "grime": 0.3, "freq": 5.0}
BOTTOM = {"rgb": (0.22, 0.19, 0.16), "vary": 0.1, "grime": 0.0, "freq": 5.0}
WALE = {"rgb": (0.26, 0.2, 0.15), "vary": 0.08, "grime": 0.0}
DECK = {"rgb": (0.66, 0.55, 0.4), "vary": 0.1, "grime": 0.0, "freq": 4.0}
SPAR = {"rgb": (0.5, 0.38, 0.25), "vary": 0.1, "grime": 0.0, "freq": 6.0}
CANVAS = {"rgb": (0.88, 0.83, 0.7), "vary": 0.05, "grime": 0.15, "freq": 3.0}
ROPE = {"rgb": (0.34, 0.29, 0.22), "vary": 0.04, "grime": 0.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
CROSS = {"rgb": (0.62, 0.14, 0.12), "vary": 0.04, "grime": 0.0}

# Stations from stern to bow: x, half beam, sheer height, keel depth.
STATIONS = {
    "caravel": [(-12.0, 2.4, 3.9, -1.5), (-10.0, 3.3, 3.4, -1.8), (-6.0, 3.75, 2.95, -1.8), (2.0, 3.75, 2.85, -1.8),
                (7.0, 3.15, 3.05, -1.75), (10.0, 1.8, 3.35, -1.45), (12.0, 0.06, 3.7, -0.7)],
    "sloop": [(-5.8, 1.5, 2.1, -1.3), (-4.6, 2.2, 1.9, -1.6), (-2.0, 2.5, 1.8, -1.7), (1.5, 2.45, 1.8, -1.6),
              (3.8, 1.8, 1.9, -1.4), (5.3, 0.85, 2.1, -1.0), (6.0, 0.05, 2.3, -0.5)],
    "barge": [(-9.5, 1.9, 1.15, -0.05), (-8.0, 2.4, 0.95, -0.6), (-6.0, 2.4, 0.9, -0.7), (6.0, 2.4, 0.9, -0.7),
              (8.0, 2.3, 0.95, -0.6), (9.5, 1.7, 1.15, -0.05)],
}
# CE's cargo handling (cargoGeometry.ts `SHIP_CARGO_GEOMETRY`): where the hatch is (its middle, `accessX`) and how high
# its coaming stands (`deckY`); the hull's length and centre come from the stations above.
HATCH = {
    "caravel": (2.0, 1.2, 1.6, 2.775),
    "sloop": (3.1, 1.0, 1.2, 1.69),
    "barge": (0.0, 9.0, 3.6, 1.0),
}


def configure(model_id):
    global MODEL_ID, KIND, PART, SEED
    MODEL_ID = model_id
    family, _, part = model_id.partition("-")
    KIND = family.split(".")[1]
    PART = part or "hull"
    SEED = 80 + ["caravel", "sloop", "barge"].index(KIND) * 4 + ["hull", "set", "furled", "hatch"].index(PART)


def deck_height(x):
    """The deck's height at x, between the stations (deck just under the sheer)."""
    st = STATIONS[KIND]
    drop = 0.35 if KIND != "barge" else 0.6
    for (x0, _, s0, _), (x1, _, s1, _) in zip(st, st[1:]):
        if x0 <= x <= x1:
            return s0 + (s1 - s0) * (x - x0) / (x1 - x0) - drop
    return st[0][2] - drop


def hatch(objects, high):
    """The cargo hatch: a coaming on the deck round a dark opening (the barge's open hold floor), CE's loading point."""
    add = objects.append
    x, length, width, top = HATCH[KIND]
    if KIND == "barge":
        add(box("cargo-deck", (x - length / 2, deck_height(0.0) - 0.04, -width / 2), (x + length / 2, deck_height(0.0) + 0.02, width / 2), DECK))
        return
    base = deck_height(x) - 0.02
    t = 0.12
    for name, lo, hi in (("fore", (x + length / 2 - t, base, -width / 2), (x + length / 2, top, width / 2)),
                         ("aft", (x - length / 2, base, -width / 2), (x - length / 2 + t, top, width / 2)),
                         ("port", (x - length / 2, base, -width / 2), (x + length / 2, top, -width / 2 + t)),
                         ("starboard", (x - length / 2, base, width / 2 - t), (x + length / 2, top, width / 2))):
        add(box(f"coaming-{name}", lo, hi, WALE))
    add(sharp(box("hatch-opening", (x - length / 2 + t, base, -width / 2 + t), (x + length / 2 - t, top - 0.08, width / 2 - t),
                  {"rgb": (0.08, 0.07, 0.06), "vary": 0.0, "grime": 0.0, "ao": 0.0})))


def section(hb, sheer, keel, flat):
    """The half section (z, y) from the sheer down round the bilge to the keel."""
    if flat:  # the barge: near-vertical sides, a hard chine, a flat floor
        return [(hb * 0.97, sheer), (hb, sheer * 0.4), (hb * 0.96, keel * 0.6), (hb * 0.85, keel), (0.0, keel)]
    return [(hb * 0.93, sheer), (hb, sheer * 0.45), (hb * 0.98, 0.25), (hb * 0.82, keel * 0.5), (hb * 0.4, keel * 0.92), (0.0, keel)]


def hull_shell(objects, high):
    """The planked hull: lofted through the stations, closed by the transom (or the barge's raked ends) and the stem."""
    flat = KIND == "barge"
    st = STATIONS[KIND]
    rings = []
    for x, hb, sheer, keel in st:
        half = section(hb, sheer, keel, flat)
        full = half + [(-z, y) for z, y in reversed(half[:-1])]
        rings.append([(x, y, z) for z, y in full])
    bm = bmesh.new()
    verts = [[bm.verts.new(mv(*p)) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(verts, verts[1:]):
        for k in range(n - 1):
            bm.faces.new([a[k], a[k + 1], b[k + 1], b[k]])
    bm.faces.new(verts[0])
    bm.faces.new(list(reversed(verts[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    hull = _link("hull", bm, HULL)
    hull["max_edge"] = 1.0 if high else 99
    hull["sharp_angle"] = 50
    objects.append(hull)


def hull_details(objects, high):
    """What stands on and against the hull: wales, the bottom's colour band, the deck, rails, castles, the rudder."""
    add = objects.append
    st = STATIONS[KIND]
    # The dark tarred bottom: a band painted just inside the hull below the waterline.
    for (x0, hb0, _, k0), (x1, hb1, _, k1) in zip(st, st[1:]):
        for side in (-1, 1):
            hb = (hb0 + hb1) / 2
            add(sharp(slab(f"bottom{x0:+.0f}{side}", [(x0, 0.0, side * hb0 * 0.985), (x1, 0.0, side * hb1 * 0.985),
                                                      (x1, -0.25, side * hb1 * 0.96), (x0, -0.25, side * hb0 * 0.96)], 0.01, BOTTOM)))
    # Wales along the sides, following the sheer.
    for (x0, hb0, s0, _), (x1, hb1, s1, _) in zip(st, st[1:]):
        for side in (-1, 1):
            for f in ((0.5, 0.42) if KIND != "barge" else (0.6,)):
                add(sharp(log(f"wale{x0:+.0f}{side}{f}", (x0, s0 * f, side * hb0 * 1.0), (x1, s1 * f, side * hb1 * 1.0), 0.07, WALE, 6)))
            add(sharp(log(f"rail{x0:+.0f}{side}", (x0, s0 + 0.05, side * hb0 * 0.93), (x1, s1 + 0.05, side * hb1 * 0.93), 0.06, WALE, 6)))
    # The deck (the barge's floor), set just under the sheer.
    bm = bmesh.new()
    drop = 0.35 if KIND != "barge" else 0.6
    pts = [(x, s - drop, hb * 0.9) for x, hb, s, _ in st]
    left = [bm.verts.new(mv(x, y, -z)) for x, y, z in pts]
    right = [bm.verts.new(mv(x, y, z)) for x, y, z in pts]
    for k in range(len(pts) - 1):
        bm.faces.new([left[k], left[k + 1], right[k + 1], right[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    deck = _link("deck", bm, DECK)
    deck["max_edge"] = 1.2
    add(deck)
    x_stern, x_bow = st[0][0], st[-1][0]
    if KIND == "caravel":
        # The tolda: a raised after-deck with its bulkhead and rail; a small forecastle deck.
        y = st[0][2] - 0.1
        add(box("tolda", (x_stern + 0.2, y - 0.08, -2.6), (-6.5, y, 2.6), DECK))
        add(box("tolda-bulkhead", (-6.7, st[2][2] - drop, -3.2), (-6.5, y, 3.2), HULL))
        add(sharp(box("tolda-door", (-6.72, st[2][2] - drop, -0.4), (-6.7, st[2][2] - drop + 1.4, 0.4), IRON)))
        for side in (-1, 1):
            add(box(f"tolda-rail{side}", (x_stern + 0.2, y, side * 2.55 - 0.05), (-6.5, y + 0.9, side * 2.55 + 0.05), HULL))
        add(box("forecastle", (8.5, st[5][2] - 0.25, -1.6), (11.0, st[5][2] - 0.15, 1.6), DECK))
        add(sharp(log("bowsprit", (10.0, 3.4, 0), (14.0, 4.6, 0), 0.11, SPAR, 8)))
    elif KIND == "sloop":
        add(box("cuddy", (-4.4, deck_height(-3.5), -1.2), (-2.4, deck_height(-3.5) + 0.8, 1.2), HULL))
        add(sharp(log("bowsprit", (5.0, 2.15, 0), (8.4, 2.6, 0), 0.08, SPAR, 8)))
        add(sharp(log("tiller", (-5.6, 2.25, 0), (-4.5, 2.05, 0), 0.05, SPAR, 6)))
    else:
        # The barge: a hooped cover over the steersman at the stern, sweeps, a towing post, cargo amidships.
        y0 = st[1][2] - drop
        n = 5
        for k in range(n):
            x = -8.2 + k * 0.6
            for j in range(9):
                a0, a1 = math.pi * j / 9, math.pi * (j + 1) / 9
                add(sharp(log(f"hoop{k}{j}", (x, y0 + 1.0 + 0.95 * math.sin(a0), 1.7 * math.cos(a0)),
                              (x, y0 + 1.0 + 0.95 * math.sin(a1), 1.7 * math.cos(a1)), 0.035, SPAR, 4)))
        bmc = bmesh.new()
        cols = []
        for k in range(10):
            a = math.pi * k / 9
            cols.append([bmc.verts.new(mv(x, y0 + 1.0 + 0.97 * math.sin(a), 1.73 * math.cos(a))) for x in (-8.25, -5.75)])
        for a, b in zip(cols, cols[1:]):
            bmc.faces.new([a[0], a[1], b[1], b[0]])
        bmesh.ops.recalc_face_normals(bmc, faces=bmc.faces[:])
        add(sharp(_link("cover", bmc, CANVAS)))
        for side in (-1, 1):
            add(box(f"cover-side{side}", (-8.25, y0, side * 1.73 - 0.03), (-5.75, y0 + 1.0, side * 1.73 + 0.03), HULL))
        add(sharp(log("steering-oar", (-9.3, 1.4, 0), (-7.2, -0.5, 0), 0.06, SPAR, 6)))
        add(sharp(box("steering-blade", (-9.9, -0.6, -0.04), (-8.9, 0.2, 0.04), SPAR)))
        add(box("towing-post", (5.0, y0, -0.15), (5.3, y0 + 2.0, 0.15), SPAR))
        for k in range(4):
            objects.extend(props.cask(f"cargo-cask{k}", (-3.5 + k * 1.1, y0, -1.2), "barrel", high))
            objects.extend(props.sack(f"cargo-sack{k}", (-3.5 + k * 1.1, y0, 0.6), high, height=0.7, girth=0.28))
        add(box("cargo-stack", (1.0, y0 + 0.02, -1.6), (3.8, y0 + 0.8, 1.6), {"rgb": (0.58, 0.44, 0.27), "vary": 0.12, "grime": 0.0, "freq": 6.0}))
        for k, z in enumerate((1.5, 1.7)):
            add(sharp(log(f"pole{k}", (3.9, y0 + 0.1, z), (8.4, y0 + 0.35, z), 0.04, SPAR, 5)))
    if KIND != "barge":
        # The rudder hung on the sternpost, its tiller (or whipstaff) inboard.
        x = x_stern
        bot = st[0][3]
        add(box("rudder", (x - 0.55, bot + 0.1, -0.09), (x - 0.02, st[0][2] - 0.4, 0.09), HULL))
        add(sharp(log("sternpost", (x, bot, 0), (x, st[0][2], 0), 0.1, WALE, 6)))


def mast(name, x, height, objects, r=0.2):
    objects.append(sharp(log(name, (x, 0.0, 0), (x, height, 0), r, SPAR, 10)))


def shrouds(name, x, top, hb, deck_y, objects, n=3):
    for side in (-1, 1):
        for k in range(n):
            xs = x - 0.6 + k * 0.6
            objects.append(sharp(log(f"{name}-shroud{side}{k}", (xs, deck_y + 0.3, side * hb * 0.95), (x, top, 0), 0.015, ROPE, 4)))


def lateen(name, x, mast_h, yard_len, sail_drop, furled, objects, high):
    """A lateen yard slung from the masthead, slanting up toward the stern, its triangular sail below it."""
    add = objects.append
    hang = mast_h - 0.8
    fore = (x + yard_len * 0.38, hang - yard_len * 0.38 * 0.45, 0.3)
    aft = (x - yard_len * 0.62, hang + yard_len * 0.62 * 0.45, 0.3)
    if furled:
        # Yard lowered along the deck, the sail bundled on it.
        fore = (x + yard_len * 0.45, 3.4, 0.4)
        aft = (x - yard_len * 0.55, 4.8, 0.4)
        add(sharp(log(f"{name}-yard", fore, aft, 0.12, SPAR, 8)))
        add(sharp(log(f"{name}-bundle", fore, aft, 0.25, CANVAS, 8)))
        return
    add(sharp(log(f"{name}-yard", fore, aft, 0.12, SPAR, 8)))
    # The sail: from the yard down to the tack at the fore end and a clew low aft, bellied a little to leeward.
    clew = (x - yard_len * 0.2, hang - sail_drop, 1.0)
    bm = bmesh.new()
    nu, nv = (8, 5) if high else (3, 2)
    grid = []
    for i in range(nu + 1):
        t = i / nu
        top = tuple(fore[c] + (aft[c] - fore[c]) * t for c in range(3))
        bot = tuple(fore[c] + (clew[c] - fore[c]) * t for c in range(3))
        col = []
        for j in range(nv + 1):
            s = j / nv
            p = [top[c] + (bot[c] - top[c]) * s for c in range(3)]
            p[2] += 0.6 * math.sin(math.pi * t) * math.sin(math.pi * s)
            col.append(bm.verts.new(mv(*p)))
        grid.append(col)
    for i in range(nu):
        for j in range(nv):
            bm.faces.new([grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]])
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.02)
    sail = _link(f"{name}-sail", bm, CANVAS)
    sail["max_edge"] = 99
    sail["bevel"] = False
    sail["sharp_angle"] = 70
    add(sail)
    add(sharp(log(f"{name}-sheet", clew, (clew[0] - 1.2, 3.2, 2.5), 0.015, ROPE, 4)))


def caravel_rig(objects, high, furled):
    st = STATIONS["caravel"]
    deck_y = deck_height(2.0)
    for name, x, h, yard, drop in (("main", 3.0, 17.0, 19.0, 11.0), ("mizzen", -6.25, 12.5, 12.0, 7.5)):
        mast(f"{name}-mast", x, h, objects, 0.24 if name == "main" else 0.17)
        objects.append(sharp(cylinder(f"{name}-cap", (x, h, 0), 0.3, 0.25, SPAR, segments=8)))
        shrouds(name, x, h - 1.0, 3.6, deck_y, objects)
        lateen(name, x, h, yard, drop, furled, objects, high)
        if not furled and high and name == "main":
            # The Order of Christ's cross on the main sail.
            cx, cy = x - 2.0, h - 6.0
            objects.append(sharp(box("cross-v", (cx - 0.3, cy - 1.6, 1.15), (cx + 0.3, cy + 1.6, 1.2), CROSS)))
            objects.append(sharp(box("cross-h", (cx - 1.6, cy - 0.3, 1.15), (cx + 1.6, cy + 0.3, 1.2), CROSS)))
    objects.append(sharp(log("stay", (3.0, 16.6, 0), (13.9, 4.6, 0), 0.02, ROPE, 4)))


def sloop_rig(objects, high, furled):
    add = objects.append
    x, h = 0.8, 13.0
    mast("mast", x, h, objects, 0.17)
    shrouds("mast", x, h - 1.5, 2.4, deck_height(x), objects, n=2)
    add(sharp(log("forestay", (x, h - 0.5, 0), (8.4, 2.6, 0), 0.02, ROPE, 4)))
    boom_y, gaff_peak = 2.9, h - 0.6
    boom_aft = -5.2
    add(sharp(log("boom", (x - 0.15, boom_y, 0), (boom_aft, boom_y + 0.4, 0), 0.1, SPAR, 8)))
    if furled:
        add(sharp(log("gaff", (x - 0.2, boom_y + 0.6, 0), (boom_aft + 1.5, boom_y + 1.2, 0), 0.08, SPAR, 8)))
        add(sharp(log("main-bundle", (x - 0.3, boom_y + 0.3, 0), (boom_aft + 0.4, boom_y + 0.7, 0), 0.2, CANVAS, 8)))
        add(sharp(log("jib-bundle", (x + 1.0, 2.3, 0), (8.2, 2.6, 0), 0.12, CANVAS, 6)))
        return
    throat = (x - 0.2, h - 3.0, 0)
    peak = (x - 5.6, gaff_peak, 0)
    add(sharp(log("gaff", throat, peak, 0.08, SPAR, 8)))

    def sail(name, quad, belly):
        bm = bmesh.new()
        nu, nv = (6, 6) if high else (2, 2)
        a, b, c, d = quad  # luff foot, leech foot, leech head, luff head
        grid = []
        for i in range(nu + 1):
            t = i / nu
            lo = [a[k] + (b[k] - a[k]) * t for k in range(3)]
            hi = [d[k] + (c[k] - d[k]) * t for k in range(3)]
            col = []
            for j in range(nv + 1):
                s = j / nv
                p = [lo[k] + (hi[k] - lo[k]) * s for k in range(3)]
                p[2] += belly * math.sin(math.pi * t) * math.sin(math.pi * min(1, s + 0.2))
                col.append(bm.verts.new(mv(*p)))
            grid.append(col)
        for i in range(nu):
            for j in range(nv):
                bm.faces.new([grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]])
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.02)
        obj = _link(name, bm, CANVAS)
        obj["max_edge"] = 99
        obj["bevel"] = False
        obj["sharp_angle"] = 70
        add(obj)

    sail("mainsail", [(x - 0.2, boom_y + 0.1, 0), (boom_aft + 0.3, boom_y + 0.5, 0), peak, throat], 0.5)
    sail("jib", [(x + 0.6, 2.5, 0), (8.1, 2.65, 0), (8.1, 2.65, 0.01), (x + 0.3, h - 1.2, 0)], 0.35)


def build(level="high"):
    high = level == "high"
    objects = []
    if PART == "hull":
        hull_shell(objects, high)
    elif PART == "hatch":
        hatch(objects, high)
    else:
        hull_details(objects, high)
        if KIND == "caravel":
            caravel_rig(objects, high, PART == "furled")
        elif KIND == "sloop":
            sloop_rig(objects, high, PART == "furled")
    finish(objects, max_edge=1.2, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": f"ship.{KIND}", "seed": SEED, "level": level, "source": "assets-src/models/ships.py"}
    return objects, [], meta
