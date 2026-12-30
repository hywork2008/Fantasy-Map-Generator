"""Parish church of a larger town (MV family `medieval.town-church-large`), as rebuilt in the 15th century.

Designed from the record, not from any other MV model:
- The common plan of the town church is a west tower, a nave with a clerestory between two aisles, a lower chancel and
  a south porch (Historic England list entries 1366835, 1308367, 1039495; Church Heritage Record 634533: five-bay nave
  with clerestory and aisles).
- Tower of three or four stages parted by strings, stepped buttresses set at the angles, a west door with a large traceried
  window over it, two-light belfry openings with stone louvres, a battlemented parapet with gargoyles and corner pinnacles,
  and an octagonal stair turret at one corner (1039495, 1252395, 1366835).
- Aisles in bays divided by buttresses with two set-offs under a continuous battlemented parapet, with three-light windows;
  clerestory windows of three lights under flat arches (634533, 1269628); low-pitched roofs covered with lead (1340797).
- A two-storeyed south porch with angle buttresses (1252395, 1284401). East window of five lights (1340797).
- Tracery is the plain upright panel pattern of the time: mullions run up through the head, a small arch to each light.
- The leaded timber spire behind the parapet is the general type; its height keeps the tier's 28 m, an assumption of
  docs/plan/bv-town-church-tiers.md.
No one church is copied.

The model keeps CE's contract: the west front faces -x with its door at z = -1.45, the south porch opens on +z at x = 1.95
(placementEntrances), on the earlier 35.3 x 19.9 m footprint; window sills stand over 1.5 m, to which CE may bury the uphill side.
"""

import math
import random

from mathutils import Matrix

from kit import box, finish, log, mv, prism, prism_z, slab
from masonry import arch_band, arch_wall, chamfered_square, ngon, pointed, sharp, stack, stone_cross, turn

MODEL_ID = "town-church-large"
SEED = 15
LEVELS = ("low", "high")
AO_DISTANCE = 2.2
AO_RAYS = 40

STONE = {"rgb": (0.68, 0.63, 0.53), "vary": 0.12, "grime": 0.35, "streak": 0.22, "freq": 1.6}
DRESSED = {"rgb": (0.74, 0.69, 0.58), "vary": 0.08, "grime": 0.3, "streak": 0.18, "freq": 3.0}
LEAD = {"rgb": (0.45, 0.47, 0.49), "vary": 0.1, "grime": 0.0, "streak": 0.2, "freq": 1.5}
GLASS = {"rgb": (0.17, 0.22, 0.26), "vary": 0.25, "grime": 0.0, "ao": 0.5, "freq": 5.0}
DARK = {"rgb": (0.07, 0.06, 0.06), "vary": 0.0, "grime": 0.0, "ao": 0.0}
OAK = {"rgb": (0.34, 0.25, 0.17), "vary": 0.14, "grime": 0.2, "freq": 6.0}
IRON = {"rgb": (0.17, 0.16, 0.15), "vary": 0.05, "grime": 0.0}
GILT = {"rgb": (0.78, 0.6, 0.24), "vary": 0.05, "grime": 0.0, "ao": 0.5}
PAVING = {"rgb": (0.56, 0.52, 0.45), "vary": 0.15, "grime": 0.0, "freq": 4.0}
BLOCKS = ((0.64, 0.6, 0.5), (0.71, 0.65, 0.54), (0.6, 0.56, 0.48), (0.73, 0.69, 0.6))

HX, HZ = 17.6225, 9.925          # half sizes of the footprint
AX = -1.45                       # the church's axis (z)
TX0, TX1, TH = -17.0, -10.2, 3.4  # tower: west and east faces, half its width
NX0, NX1, BAY = -10.3, 7.2, 3.5  # nave and aisles, five bays
NH, AH = 3.9, 7.6                # half widths over the clerestory and over the aisles
CX1, CH = 17.0, 3.6              # chancel: east face, half width
AISLE, NAVE, CHANCEL = 5.2, 9.5, 7.4  # wall tops under the parapets
TOWER = 19.4
SOUTH, NORTH, EAST, WEST = 0, 180, 90, -90


def thin(obj):
    """A piece too thin to shade the face it lies on (see `bake_ambient_occlusion`)."""
    obj["casts"] = False
    return obj


def put(objects, parts, x, z, facing):
    """Set parts built about the origin with their face on +z into place, facing south, north, east or west."""
    for obj in parts:
        turn(obj, facing)
        obj.data.transform(Matrix.Translation(mv(x, 0, z)))
        objects.append(obj)


def arch_y(x, half, spring, k):
    r = 2 * half * k
    return spring + math.sqrt(max(0.0, r * r - (abs(x) + r - half) ** 2))


def window(n, w, sill, spring, lights, high, k=0.62, louvres=False):
    """What fills an opening whose wall face is z = 0: glass, mullions and tracery, the hood and the sill."""
    h = w / 2
    parts = []
    fill = DARK if louvres else GLASS
    pts = pointed(-h, h, spring, k, 6 if high else 3)
    parts.append(prism(f"{n}-glass", [(-h, sill), (h, sill)] + list(reversed(pts)), -0.34, -0.3, fill))
    parts[-1]["bevel"] = False
    parts[-1]["max_edge"] = 0.9 if high else 99
    step = w / lights
    m0, m1 = (-0.3, -0.16) if high else (-0.3, -0.22)
    for i in range(1, lights):
        x = -h + step * i
        parts.append(sharp(box(f"{n}-mullion{i}", (x - 0.045, sill, m0), (x + 0.045, arch_y(x, h, spring, k) - 0.01, m1), DRESSED)))
    if louvres:
        rows = 7 if high else 2
        for r in range(rows):
            y = sill + 0.1 + (spring - sill) * r / rows
            parts.append(sharp(slab(f"{n}-louvre{r}", [(-h, y + 0.2, -0.3), (h, y + 0.2, -0.3), (h, y, -0.1), (-h, y, -0.1)], 0.04, DRESSED)))
    if not high:
        return parts
    head = spring - step * 0.35
    for i in range(lights):
        a = -h + step * i + (0.045 if i else 0.0)
        b = -h + step * (i + 1) - (0.045 if i < lights - 1 else 0.0)
        c = (a + b) / 2
        room = min(arch_y(a, h, spring, k), arch_y(b, h, spring, k)) if lights > 1 else spring
        low = min(head, max(sill + 0.3, room - (b - a) * 0.75))
        parts.append(arch_band(f"{n}-light{i}", a, b, low, 0.05, m0, m1 - 0.03, DRESSED, k=0.62, n=3))
        top = arch_y(c, h, spring, k)
        if lights > 2 and top - low > (b - a) * 1.2:
            parts.append(sharp(box(f"{n}-super{i}", (c - 0.028, low + (b - a) * 0.6, m0), (c + 0.028, top - 0.01, m1 - 0.03), DRESSED)))
    if spring - sill > 2.0 and not louvres:
        y = (sill + spring) / 2
        parts.append(sharp(box(f"{n}-transom", (-h, y - 0.05, m0), (h, y + 0.05, m1 - 0.01), DRESSED)))
    parts.append(arch_band(f"{n}-hood", -h - 0.02, h + 0.02, spring, 0.12, -0.02, 0.075, DRESSED, k=k, n=6))
    parts.append(sharp(slab(f"{n}-sill", [(-h - 0.06, sill + 0.02, -0.3), (h + 0.06, sill + 0.02, -0.3), (h + 0.06, sill - 0.14, 0.05),
                                          (-h - 0.06, sill - 0.14, 0.05)], 0.1, DRESSED)))
    return parts


def bay(n, w, y0, y1, high, opening=None, t=0.55):
    """A stretch of wall w wide, its face on z = 0, pierced by one pointed opening (width, sill, spring, k)."""
    if opening is None:
        return [box(f"{n}-wall", (-w / 2, y0, -t), (w / 2, y1, 0), STONE)]
    ow, sill, spring, k = opening
    h = ow / 2
    parts = [box(f"{n}-left", (-w / 2, y0, -t), (-h, y1, 0), STONE), box(f"{n}-right", (h, y0, -t), (w / 2, y1, 0), STONE),
             arch_wall(f"{n}-over", -h, h, spring, y1, -t, 0, STONE, k=k, n=6 if high else 3)]
    if sill > y0 + 0.02:
        parts.append(box(f"{n}-under", (-h, y0, -t), (h, sill, 0), STONE))
    return parts


def patches(n, u0, u1, y0, y1, rng, count):
    """Single ashlar blocks a hair proud of the face, of the quarry's mixed tones, so the wall reads as built of stones."""
    parts = []
    rows = int((y1 - y0) / 0.34)
    for k in range(count):
        r = rng.randrange(max(1, rows))
        w = rng.uniform(0.4, 0.75)
        if u1 - u0 < w + 0.1:
            continue
        u = rng.uniform(u0, u1 - w)
        y = y0 + r * 0.34
        c = rng.choice(BLOCKS)
        parts.append(thin(sharp(box(f"{n}-block{k}", (u, y + 0.01, -0.02), (u + w, y + 0.33, 0.006), dict(STONE, rgb=c, vary=0.05, freq=6.0)))))
    return parts


def buttress(n, w, d, h, high):
    """A buttress with two set-offs, against a face on z = 0."""
    prof = [(-0.1, 0), (d, 0), (d, h * 0.42), (d * 0.7, h * 0.42 + d * 0.4), (d * 0.7, h * 0.74), (d * 0.38, h * 0.74 + d * 0.42),
            (d * 0.38, h - d * 0.45), (0.0, h), (-0.1, h)]
    parts = [prism_z(f"{n}-body", prof, -w / 2, w / 2, STONE)]
    parts[0]["max_edge"] = 1.2 if high else 99
    parts.append(sharp(box(f"{n}-foot", (-w / 2 - 0.07, 0, -0.05), (w / 2 + 0.07, 0.5, d + 0.0), DRESSED)))
    if high:
        for y, r in ((h * 0.42, 1.0), (h * 0.74, 0.7)):
            parts.append(sharp(box(f"{n}-drip{y:.1f}", (-w / 2 - 0.04, y - 0.08, 0), (w / 2 + 0.04, y, d * r + (0.0 if r == 1.0 else 0.05)), DRESSED)))
    return parts


def battlement(n, length, y, high, t=0.32, tall=0.8):
    """A string, a parapet and its merlons along a wall whose face is z = 0."""
    parts = [sharp(box(f"{n}-string", (-length / 2, y - 0.08, -t), (length / 2, y + 0.1, 0.1), DRESSED))]
    base = tall * 0.5
    parts.append(box(f"{n}-parapet", (-length / 2, y + 0.1, -t), (length / 2, y + 0.1 + base, 0.02), STONE))
    count = max(2, round(length / 1.25))
    pitch = length / count
    for k in range(count):
        c = -length / 2 + pitch * (k + 0.5)
        w = pitch * 0.29
        parts.append(sharp(box(f"{n}-merlon{k}", (c - w, y + 0.1 + base, -t), (c + w, y + tall, 0.02), STONE)))
        if high:
            parts.append(sharp(box(f"{n}-cope{k}", (c - w - 0.04, y + tall, -t - 0.04), (c + w + 0.04, y + tall + 0.08, 0.07), DRESSED)))
    if high:
        parts.append(sharp(box(f"{n}-crenel", (-length / 2, y + 0.1 + base - 0.05, -t - 0.03), (length / 2, y + 0.1 + base + 0.02, 0.05), DRESSED)))
    return parts


def pinnacle(n, x, z, y, h, w, objects, high=True):
    c = (x, z)
    if not high:
        objects.append(sharp(stack(n, [(y, ngon(w * 1.1, 4, c)), (y + h * 0.5, ngon(w * 1.1, 4, c)), (y + h, ngon(w * 0.1, 4, c))], DRESSED)))
        return
    objects.append(stack(n, [(y, chamfered_square(w, w * 0.1, c)), (y + h * 0.42, chamfered_square(w, w * 0.1, c)),
                             (y + h * 0.45, chamfered_square(w * 1.25, w * 0.12, c)), (y + h * 0.5, chamfered_square(w * 1.25, w * 0.12, c)),
                             (y + h * 0.53, chamfered_square(w * 0.75, w * 0.1, c)), (y + h * 0.92, chamfered_square(w * 0.16, w * 0.04, c)),
                             (y + h * 0.95, chamfered_square(w * 0.36, w * 0.1, c)), (y + h, chamfered_square(w * 0.1, w * 0.02, c))], DRESSED))


def door(n, w, spring, k, high, depth=0.42):
    """Two boarded leaves under a pointed head, set back from the face, with strap hinges."""
    h = w / 2
    parts = [prism(f"{n}-leaves", [(-h, 0.12), (h, 0.12)] + list(reversed(pointed(-h, h, spring, k, 5))), -depth, -depth + 0.08, OAK)]
    parts[0]["max_edge"] = 99
    parts[0]["bevel"] = False
    f = -depth + 0.08
    parts.append(sharp(box(f"{n}-meeting", (-0.03, 0.12, f), (0.03, spring + h * 0.9, f + 0.03), DARK)))
    if high:
        for s in (-1, 1):
            for y in (0.6, spring - 0.2):
                a, b = sorted((s * (h - 0.03), s * 0.14))
                parts.append(sharp(box(f"{n}-strap{s}{y:.1f}", (a, y - 0.035, f), (b, y + 0.035, f + 0.02), IRON)))
            for j in (1, 2):
                x = s * h * j / 3
                parts.append(sharp(box(f"{n}-board{s}{j}", (x - 0.008, 0.14, f), (x + 0.008, spring + h * 0.4, f + 0.006), DARK)))
    for i in range(2 if high else 1):
        parts.append(arch_band(f"{n}-order{i}", -h - 0.02 - 0.13 * i, h + 0.02 + 0.13 * i, spring, 0.12, -0.05, 0.03 + 0.05 * i, DRESSED, k=k, n=6 if high else 3))
        for s in (-1, 1):
            a, b = sorted((s * (h + 0.02 + 0.13 * i), s * (h + 0.14 + 0.13 * i)))
            parts.append(sharp(box(f"{n}-jamb{i}{s}", (a, 0.0, -0.05), (b, spring, 0.03 + 0.05 * i), DRESSED)))
    return parts


def lead_rolls(n, x0, x1, z0, y0, z1, y1, pitch, objects):
    count = max(1, round((x1 - x0) / pitch))
    for k in range(1, count):
        x = x0 + (x1 - x0) * k / count
        objects.append(thin(sharp(log(f"{n}{k}", (x, y0 + 0.02, z0), (x, y1 + 0.02, z1), 0.035, LEAD, 4))))


def aisles(objects, high, rng):
    for s, facing in ((1, SOUTH), (-1, NORTH)):
        zf = AX + s * AH
        for i in range(5):
            xc = NX0 + BAY * (i + 0.5)
            n = f"aisle{s}{i}"
            if s > 0 and i == 3:  # the inner door of the porch
                put(objects, bay(n, BAY, 0, AISLE, high, (1.7, 0.0, 1.9, 0.75)) + door(n + "-door", 1.7, 1.9, 0.75, high), xc, zf, facing)
                continue
            if high:
                put(objects, patches(n, -BAY / 2 + 0.5, BAY / 2 - 0.5, 0.55, 1.7, rng, 5), xc, zf, facing)
            put(objects, bay(n, BAY, 0, AISLE, high, (2.3, 1.95, 3.3, 0.62)) + window(n, 2.3, 1.95, 3.3, 3, high), xc, zf, facing)
        for i in range(6):
            x = NX0 + BAY * i
            if s > 0 and i in (3, 4):
                continue  # the porch stands here
            x = min(max(x, NX0 + 0.35), NX1 - 0.35)
            put(objects, buttress(f"aisle-buttress{s}{i}", 0.66, HZ - abs(zf) if s < 0 else 0.85, AISLE - 0.15, high), x, zf, facing)
        length = NX1 - NX0
        put(objects, [sharp(box(f"aisle-plinth{s}", (-length / 2, 0, -0.1), (length / 2, 0.5, 0.09), DRESSED))]
            if s < 0 else [sharp(box(f"aisle-plinth{s}a", (-length / 2, 0, -0.1), (1.9, 0.5, 0.09), DRESSED)),
                           sharp(box(f"aisle-plinth{s}b", (5.1, 0, -0.1), (length / 2, 0.5, 0.09), DRESSED))], (NX0 + NX1) / 2, zf, facing)
        put(objects, battlement(f"aisle-top{s}", length, AISLE, high), (NX0 + NX1) / 2, zf, facing)
        # The ends of the aisles, each with its window, and their diagonal corner weathering.
        w = AH - NH
        for x, f in ((NX0, WEST), (NX1, EAST)):
            zc = AX + s * (NH + w / 2)
            n = f"aisle-end{s}{f}"
            put(objects, bay(n, w, 0, AISLE, high, (1.9, 1.95, 3.35, 0.62)) + window(n, 1.9, 1.95, 3.35, 3 if high else 2, high), x, zc, f)
            put(objects, battlement(f"{n}-top", w, AISLE, high), x, zc, f)
            put(objects, [sharp(box(f"{n}-plinth", (-w / 2, 0, -0.1), (w / 2, 0.5, 0.09), DRESSED))], x, zc, f)
            put(objects, buttress(f"{n}-buttress", 0.66, 0.6, AISLE - 0.15, high), x, AX + s * (AH - 0.36), f)
        for x in (NX0 + 0.2, NX1 - 0.2):
            pinnacle(f"aisle-pinnacle{s}{x:+.0f}", x, zf - s * 0.2, AISLE + 0.1, 2.0, 0.36, objects, high)
        # Lean-to roof of lead, falling to a gutter behind the parapet.
        zi, zo = AX + s * NH, zf - s * 0.3
        roof = slab(f"aisle-roof{s}", [(NX0 + 0.3, 6.15, zi), (NX1 - 0.3, 6.15, zi), (NX1 - 0.3, 5.3, zo), (NX0 + 0.3, 5.3, zo)], 0.08, LEAD, up=True)
        roof["max_edge"] = 1.2 if high else 99
        objects.append(roof)
        if high:
            lead_rolls(f"aisle-roll{s}", NX0 + 0.3, NX1 - 0.3, zi, 6.23, zo, 5.38, 0.7, objects)


def nave(objects, high):
    length = NX1 - NX0
    xm = (NX0 + NX1) / 2
    for s, facing in ((1, SOUTH), (-1, NORTH)):
        zf = AX + s * NH
        for i in range(5):
            xc = NX0 + BAY * (i + 0.5)
            n = f"clerestory{s}{i}"
            put(objects, bay(n, BAY, 5.0, NAVE, high, (2.3, 6.85, 7.7, 0.62)) + window(n, 2.3, 6.85, 7.7, 3, high), xc, zf, facing)
        if high:
            for i in range(1, 5):
                put(objects, [sharp(box(f"clerestory-pilaster{s}{i}", (-0.16, 6.1, 0), (0.16, NAVE, 0.12), DRESSED))], NX0 + BAY * i, zf, facing)
        put(objects, battlement(f"nave-top{s}", length, NAVE, high), xm, zf, facing)
        for x in (NX0 + 0.2, NX1 - 0.2):
            pinnacle(f"nave-pinnacle{s}{x:+.0f}", x, zf - s * 0.2, NAVE + 0.1, 2.1, 0.38, objects, high)
        roof = slab(f"nave-roof{s}", [(NX0 + 0.3, NAVE + 0.95, AX), (NX1 - 0.3, NAVE + 0.95, AX), (NX1 - 0.3, NAVE + 0.1, zf - s * 0.3),
                                      (NX0 + 0.3, NAVE + 0.1, zf - s * 0.3)], 0.08, LEAD, up=True)
        roof["max_edge"] = 1.4 if high else 99
        objects.append(roof)
        if high:
            lead_rolls(f"nave-roll{s}", NX0 + 0.3, NX1 - 0.3, AX, NAVE + 1.03, zf - s * 0.3, NAVE + 0.18, 0.7, objects)
    for x, f in ((NX0, WEST), (NX1, EAST)):
        gable = [(-NH, 0), (NH, 0), (NH, NAVE + 0.55), (0, NAVE + 1.45), (-NH, NAVE + 0.55)]
        put(objects, [prism(f"nave-gable{f}", gable, -0.5, 0, STONE)], x, AX, f)
        for s in (-1, 1):
            put(objects, [sharp(prism(f"nave-coping{f}{s}", [(0, NAVE + 1.45), (s * NH, NAVE + 0.55), (s * NH, NAVE + 0.72), (0, NAVE + 1.62)],
                                      -0.56, 0.08, DRESSED))], x, AX, f)
    cross = []
    stone_cross("nave-cross", NAVE + 1.55, 1.1, 0.7, 0.13, DRESSED, cross, high)
    put(objects, cross, NX1 - 0.25, AX, EAST)
    ridge = sharp(log("nave-ridge", (NX0 + 0.3, NAVE + 1.04, AX), (NX1 - 0.3, NAVE + 1.04, AX), 0.09, LEAD, 6))
    objects.append(ridge)


def chancel(objects, high, rng):
    length = CX1 - NX1
    pitch = length / 3
    xm = (NX1 + CX1) / 2
    for s, facing in ((1, SOUTH), (-1, NORTH)):
        zf = AX + s * CH
        for i in range(3):
            xc = NX1 + pitch * (i + 0.5)
            n = f"chancel{s}{i}"
            put(objects, bay(n, pitch, 0, CHANCEL, high, (2.1, 2.7, 5.0, 0.62)) + window(n, 2.1, 2.7, 5.0, 3, high), xc, zf, facing)
            if high:
                put(objects, patches(n, -pitch / 2 + 0.45, pitch / 2 - 0.45, 0.55, 2.4, rng, 6), xc, zf, facing)
        for i in (1, 2, 3):
            put(objects, buttress(f"chancel-buttress{s}{i}", 0.6, 0.8, CHANCEL - 0.2, high), min(NX1 + pitch * i, CX1 - 0.34), zf, facing)
        put(objects, battlement(f"chancel-top{s}", length, CHANCEL, high), xm, zf, facing)
        put(objects, [sharp(box(f"chancel-plinth{s}", (-length / 2, 0, -0.1), (length / 2, 0.5, 0.09), DRESSED))], xm, zf, facing)
        pinnacle(f"chancel-pinnacle{s}", CX1 - 0.2, zf - s * 0.2, CHANCEL + 0.1, 2.0, 0.36, objects, high)
        roof = slab(f"chancel-roof{s}", [(NX1, CHANCEL + 0.85, AX), (CX1 - 0.3, CHANCEL + 0.85, AX), (CX1 - 0.3, CHANCEL + 0.1, zf - s * 0.3),
                                         (NX1, CHANCEL + 0.1, zf - s * 0.3)], 0.08, LEAD, up=True)
        roof["max_edge"] = 1.4 if high else 99
        objects.append(roof)
        if high:
            lead_rolls(f"chancel-roll{s}", NX1, CX1 - 0.3, AX, CHANCEL + 0.93, zf - s * 0.3, CHANCEL + 0.18, 0.7, objects)
        put(objects, buttress(f"east-buttress{s}", 0.6, HX - CX1, CHANCEL - 0.2, high), CX1, AX + s * (CH - 0.34), EAST)
    # The priest's door, low in the south wall.
    put(objects, [sharp(p) for p in door("priest-door", 0.85, 1.55, 0.7, False, depth=0.02)], NX1 + pitch * 1.5, AX + CH + 0.02, SOUTH)
    # East wall with its great window under a low gable.
    w = 2 * CH
    put(objects, bay("east", w, 0, CHANCEL, high, (3.9, 2.5, 4.5, 0.62)) + window("east", 3.9, 2.5, 4.5, 5, high), CX1, AX, EAST)
    if high:
        put(objects, patches("east", -2.7, 2.7, 0.55, 2.2, rng, 12), CX1, AX, EAST)
    put(objects, [sharp(box("east-plinth", (-CH, 0, -0.1), (CH, 0.5, 0.09), DRESSED)),
                  prism("east-gable", [(-CH, CHANCEL), (CH, CHANCEL), (CH, CHANCEL + 0.5), (0, CHANCEL + 1.35), (-CH, CHANCEL + 0.5)], -0.5, 0, STONE)],
        CX1, AX, EAST)
    for s in (-1, 1):
        put(objects, [sharp(prism(f"east-coping{s}", [(0, CHANCEL + 1.35), (s * CH, CHANCEL + 0.5), (s * CH, CHANCEL + 0.67), (0, CHANCEL + 1.52)],
                                  -0.56, 0.08, DRESSED))], CX1, AX, EAST)
    cross = []
    stone_cross("east-cross", CHANCEL + 1.45, 1.1, 0.7, 0.13, DRESSED, cross, high)
    put(objects, cross, CX1 - 0.25, AX, EAST)


def tower(objects, high, rng):
    w = 2 * TH
    xm = (TX0 + TX1) / 2
    faces = ((TX0, AX, WEST), (xm, AX + TH, SOUTH), (xm, AX - TH, NORTH), (TX1, AX, EAST))
    strings = (4.05, 9.6, 13.6)
    core = box("tower-core", (TX0 + 0.55, 0, AX - TH + 0.55), (TX1 - 0.55, TOWER, AX + TH - 0.55), DARK)
    objects.append(sharp(core))
    for x, z, f in faces:
        n = f"tower{f}"
        if f == WEST:
            put(objects, bay(n + "a", w, 0, strings[0], high, (2.0, 0.0, 2.0, 0.72)) + door("west-door", 2.0, 2.0, 0.72, high), x, z, f)
            put(objects, bay(n + "b", w, strings[0], strings[1], high, (2.9, 4.6, 7.0, 0.62)) + window("west", 2.9, 4.6, 7.0, 4, high), x, z, f)
        else:
            put(objects, bay(n + "a", w, 0, strings[1], high), x, z, f)
        put(objects, bay(n + "c", w, strings[1], strings[2], high), x, z, f)
        if f != EAST:
            put(objects, [sharp(box(f"{n}-slit", (-0.16, 11.0, 0.0), (0.16, 12.2, 0.01), DARK)),
                          sharp(box(f"{n}-slit-sill", (-0.26, 10.88, -0.01), (0.26, 11.0, 0.06), DRESSED)),
                          sharp(box(f"{n}-slit-head", (-0.26, 12.2, -0.01), (0.26, 12.34, 0.07), DRESSED))], x, z, f)
        put(objects, bay(n + "d", w, strings[2], TOWER, high, (2.0, 14.5, 16.7, 0.66))
            + window(f"{n}-bell", 2.0, 14.5, 16.7, 2, high, k=0.66, louvres=True), x, z, f)
        for y in strings:
            put(objects, [sharp(box(f"{n}-string{y}", (-TH - 0.04, y - 0.07, -0.05), (TH + 0.04, y + 0.09, 0.1), DRESSED))], x, z, f)
        put(objects, battlement(f"{n}-top", w, TOWER, high, tall=1.05), x, z, f)
        if high:
            for a, b, count in ((0.6, 4.0, 7), (4.4, 9.2, 9), (9.9, 13.3, 10), (17.9, 19.1, 5)):
                if f == WEST and b < 9.5:
                    put(objects, patches(f"{n}{a}l", -2.5, -1.75, a, b, rng, 4) + patches(f"{n}{a}r", 1.75, 2.5, a, b, rng, 4), x, z, f)
                elif not (f == EAST and b < 11):
                    put(objects, patches(f"{n}{a}", -2.4, 2.4, a, b, rng, count), x, z, f)
            for u in (-1.6, 1.6):
                put(objects, [sharp(prism_z(f"{n}-gargoyle{u}", [(0, TOWER - 0.06), (0.5, TOWER + 0.04), (0.5, TOWER - 0.12), (0, TOWER - 0.3)], u - 0.09,
                                            u + 0.09, DRESSED))], x, z, f)
        # Buttresses paired at the angles.
        for s in (-1, 1):
            if f == EAST:
                continue
            d = (TX0 + HX) if f == WEST else 0.62
            u = s * (TH - 0.45)
            px, pz = (x, AX + u) if f == WEST else (xm + u, z)
            put(objects, buttress(f"{n}-buttress{s}", 0.85, d, 16.6, high), px, pz, f)
        if f != EAST:
            put(objects, [sharp(box(f"{n}-plinth-l", (-TH, 0, -0.05), (-1.32, 0.55, 0.1), DRESSED)),
                          sharp(box(f"{n}-plinth-r", (1.32, 0, -0.05), (TH, 0.55, 0.1), DRESSED))]
                + ([] if f == WEST else [sharp(box(f"{n}-plinth-m", (-1.32, 0, -0.05), (1.32, 0.55, 0.1), DRESSED))]), x, z, f)
    for sx in (TX0 + 0.25, TX1 - 0.25):
        for sz in (AX - TH + 0.25, AX + TH - 0.25):
            pinnacle(f"tower-pinnacle{sx:+.0f}{sz:+.0f}", sx, sz, TOWER + 0.1, 3.0, 0.62, objects, high)
    # Octagonal stair turret in the angle of the tower and the north aisle, rising a little over the parapet.
    c = (TX1 - 0.55, AX - TH - 0.35)
    objects.append(stack("stair", [(0, ngon(2.1, 8, c)), (0.55, ngon(2.1, 8, c)), (0.62, ngon(1.95, 8, c)), (TOWER + 0.9, ngon(1.95, 8, c))], STONE))
    for y in (*strings, TOWER, TOWER + 0.9):
        objects.append(sharp(stack(f"stair-string{y}", [(y - 0.07, ngon(2.12, 8, c)), (y + 0.1, ngon(2.12, 8, c))], DRESSED)))
    objects.append(stack("stair-cap", [(TOWER + 1.0, ngon(1.95, 8, c)), (TOWER + 2.5, ngon(0.12, 8, c))], LEAD))
    if high:
        for k, y in enumerate((2.4, 6.2, 10.6, 15.0)):
            objects.append(sharp(box(f"stair-light{k}", (c[0] - 0.07, y, c[1] - 0.985), (c[0] + 0.07, y + 0.7, c[1] - 0.9), DARK)))
    # The leads and the timber spire covered with lead.
    objects.append(sharp(box("tower-leads", (TX0 + 0.3, TOWER, AX - TH + 0.3), (TX1 - 0.3, TOWER + 0.25, AX + TH - 0.3), LEAD)))
    sc = (xm, AX)
    foot, tip = TOWER + 0.25, 26.7
    objects.append(stack("spire", [(foot, ngon(4.6, 8, sc)), (foot + 0.7, ngon(3.5, 8, sc)), (tip, ngon(0.14, 8, sc))], LEAD))
    if high:
        r0, r1 = 3.5 / 2 / math.cos(math.pi / 8), 0.09
        for k in range(8):
            a = math.pi / 8 + math.pi / 4 * k
            objects.append(sharp(log(f"spire-roll{k}", (xm + r0 * math.sin(a), foot + 0.7, AX + r0 * math.cos(a)),
                                     (xm + r1 * math.sin(a), tip, AX + r1 * math.cos(a)), 0.05, LEAD, 5)))
    objects.append(sharp(log("vane-rod", (xm, tip - 0.1, AX), (xm, 27.8, AX), 0.03, IRON, 8)))
    objects.append(sharp(stack("vane-ball", [(26.72, ngon(0.1, 8, sc)), (26.85, ngon(0.32, 8, sc)), (27.0, ngon(0.32, 8, sc)), (27.12, ngon(0.1, 8, sc))], GILT)))
    objects.append(sharp(prism("vane-cock", [(xm - 0.42, 27.5), (xm - 0.36, 27.72), (xm - 0.08, 27.5), (xm + 0.18, 27.55), (xm + 0.3, 27.74),
                                            (xm + 0.42, 27.6), (xm + 0.12, 27.3), (xm - 0.14, 27.3)], AX - 0.012, AX + 0.012, GILT)))


def porch(objects, high):
    xc, half, zf, zb, top = 1.95, 2.1, 9.35, AX + AH, 6.35
    put(objects, bay("porch-front", 2 * half, 0, top, high, (2.52, 0.0, 2.05, 0.7), t=0.45), xc, zf, SOUTH)
    for i in range(2 if high else 1):
        put(objects, [arch_band(f"porch-order{i}", -1.28 - 0.13 * i, 1.28 + 0.13 * i, 2.05, 0.12, -0.05, 0.03 + 0.05 * i, DRESSED, k=0.7, n=6 if high else 3)],
            xc, zf, SOUTH)
    depth = zf - zb
    for s, f in ((-1, WEST), (1, EAST)):
        put(objects, bay(f"porch-side{s}", depth, 0, top, high, (0.8, 1.6, 2.2, 0.65), t=0.4), xc + s * half, (zf + zb) / 2, f)
        put(objects, battlement(f"porch-side-top{s}", depth, top, high, t=0.25, tall=0.65), xc + s * half, (zf + zb) / 2, f)
        put(objects, buttress(f"porch-buttress{s}", 0.55, HZ - zf, 5.2, high), xc + s * (half - 0.28), zf, SOUTH)
        pinnacle(f"porch-pinnacle{s}", xc + s * (half - 0.16), zf - 0.16, top + 0.1, 1.6, 0.3, objects, high)
        # Stone benches along both sides within.
        a, b = sorted((xc + s * (half - 0.4), xc + s * (half - 0.8)))
        objects.append(sharp(box(f"porch-bench{s}", (a, 0.1, zb + 0.1), (b, 0.5, zf - 0.5), DRESSED)))
    put(objects, battlement("porch-top", 2 * half, top, high, t=0.25, tall=0.65), xc, zf, SOUTH)
    # The upper chamber: its floor, its window over a niche in the front, a flat lead roof.
    objects.append(sharp(box("porch-ceiling", (xc - half + 0.3, 4.05, zb), (xc + half - 0.3, 4.2, zf - 0.3), OAK)))
    objects.append(sharp(box("porch-roof", (xc - half + 0.2, top, zb - 0.2), (xc + half - 0.2, top + 0.12, zf - 0.2), LEAD)))
    put(objects, [sharp(box("chamber-string", (-half, 4.2, -0.02), (half, 4.34, 0.09), DRESSED))], xc, zf, SOUTH)
    for u in (-1.15, 1.15):
        put(objects, [sharp(box(f"chamber-window{u}", (u - 0.32, 4.75, 0.0), (u + 0.32, 5.75, 0.008), GLASS)),
                      sharp(box(f"chamber-mullion{u}", (u - 0.03, 4.75, 0.0), (u + 0.03, 5.75, 0.05), DRESSED)),
                      sharp(box(f"chamber-label{u}", (u - 0.42, 5.75, -0.01), (u + 0.42, 5.87, 0.09), DRESSED)),
                      sharp(box(f"chamber-sill{u}", (u - 0.4, 4.64, -0.01), (u + 0.4, 4.75, 0.08), DRESSED))], xc, zf, SOUTH)
    put(objects, [sharp(prism("niche", [(-0.26, 4.75), (0.26, 4.75), (0.26, 5.5), (0, 5.85), (-0.26, 5.5)], 0.0, 0.008, DARK)),
                  sharp(prism("niche-canopy", [(-0.36, 5.45), (0, 5.95), (0.36, 5.45), (0.36, 5.6), (0, 6.15), (-0.36, 5.6)], -0.01, 0.12, DRESSED)),
                  sharp(box("niche-foot", (-0.3, 4.6, -0.01), (0.3, 4.75, 0.14), DRESSED))], xc, zf, SOUTH)
    objects.append(sharp(box("porch-floor", (xc - 1.7, 0, zb - 0.5), (xc + 1.7, 0.1, HZ), PAVING)))


def build(level="high"):
    high = level == "high"
    rng = random.Random(SEED)
    objects = []
    aisles(objects, high, rng)
    nave(objects, high)
    chancel(objects, high, rng)
    tower(objects, high, rng)
    porch(objects, high)
    objects.append(sharp(box("west-step", (-HX, 0, AX - 1.5), (TX0 + 0.55, 0.1, AX + 1.5), PAVING)))
    finish(objects, max_edge=1.5 if high else 99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/townchurch.py"}
    return objects, [], meta
