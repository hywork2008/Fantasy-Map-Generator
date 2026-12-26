"""Timber town wall parts (docs/plan/timber-town-walls.md): the plain gate of a log palisade (style
`timber-palisade`: motte-and-bailey enclosures, frontier villages) and the roofed watchtower and gate tower of a log
wall with a fighting walk (style `timber-towered`). Plan coordinates as in towers.py: (a, f), a along the curtain, f
toward the field; heights above the footing.

Logs and poles take the `palisade-log` material: its tile holds LOG_COURSES peeled logs lying along u, so a log maps
one course round its girth and its height over LOG_TILE_METERS (longer than any log, so no butt joint shows). Boards
and shingles go to the trim mesh in the shared `timber` material.
"""

import math
import random

from mathutils import Vector

from common import TILE_METERS
from towers import Assembly, blender

MATERIAL = "palisade-log"
TRIM = "timber"
LOG_COURSES = 4
LOG_TILE_METERS = 6.0
LOG_PITCH = 0.29
LOG_RADIUS = 0.15
# Flat panels stand for rows of logs on the far LOD: one course of the tile per log.
PANEL_TILE = (LOG_TILE_METERS, LOG_PITCH * LOG_COURSES)
BOARD_TILE = (TILE_METERS, TILE_METERS)
BOARDS = (1.0, 1.0, 1.0, 1.0)
SHINGLES = (0.78, 0.76, 0.74, 1.0)
BEAMS = (0.82, 0.78, 0.74, 1.0)
SHINGLE_SQUEEZE = 3.0
LODS = {
    "lod0": {"sides": 10, "logs": True, "fine": True},
    "lod1": {"sides": 6, "logs": True, "fine": False},
    "lod2": {"sides": 4, "logs": False, "fine": False},
}


def shade(value):
    return (value, value * 0.985, value * 0.965, 1.0)


def pole(builder, start, end, radius, sides, course=0, color=BOARDS, tip=0.0, taper=1.0):
    """A round timber between two points in Blender space, closed at both ends; `tip` sharpens the far end."""
    axis = end - start
    length = axis.length
    axis.normalize()
    side = axis.cross(Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))).normalized()
    up = axis.cross(side)
    shoulder = max(0.0, length - tip)

    def ring(at, r):
        centre = start + axis * at
        return [
            builder.bm.verts.new(
                centre + (side * math.cos(2 * math.pi * k / sides) + up * math.sin(2 * math.pi * k / sides)) * r
            )
            for k in range(sides)
        ]

    def v(k):
        # Round the girth and back again within one course, so no seam of the tile shows.
        t = k / sides
        return (course % LOG_COURSES + 0.06 + 0.88 * (1 - abs(2 * t - 1))) / LOG_COURSES

    low, high = ring(0.0, radius), ring(shoulder, radius * taper)
    u1 = shoulder / LOG_TILE_METERS
    for k in range(sides):
        n = (k + 1) % sides
        builder.face([low[k], low[n], high[n], high[k]], [(0, v(k)), (0, v(k + 1)), (u1, v(k + 1)), (u1, v(k))], color)
    pale = tuple(min(1.0, c * 1.12) for c in color[:3]) + (1.0,)
    if tip > 0:
        apex = builder.bm.verts.new(end)
        for k in range(sides):
            n = (k + 1) % sides
            builder.face(
                [high[k], high[n], apex],
                [(u1, v(k)), (u1, v(k + 1)), (length / LOG_TILE_METERS, (v(k) + v(k + 1)) / 2)],
                pale,
            )
    else:
        builder.face(high, [(u1, v(k)) for k in range(sides)], pale)
    builder.face(list(reversed(low)), [(0, v(k)) for k in reversed(range(sides))], color)


def upright(builder, a, f, radius, y0, y1, sides, course=0, color=BOARDS, tip=0.0):
    pole(builder, blender((a, f), y0), blender((a, f), y1), radius, sides, course, color, tip)


def beam(builder, p, q, radius, sides, course=0, color=BEAMS):
    """A pole between two (a, f, height) points."""
    pole(builder, blender(p[:2], p[2]), blender(q[:2], q[2]), radius, sides, course, color)


def plank(builder, a0, a1, f0, f1, y0, y1, grain, color=BOARDS, tile=BOARD_TILE):
    """An axis-aligned box whose texture grain runs along `grain`: "a", "f" or "y"."""
    corners = [Vector((a, f, y)) for y in (y0, y1) for a, f in ((a0, f0), (a1, f0), (a1, f1), (a0, f1))]
    centre = sum(corners, Vector()) / 8
    verts = [builder.bm.verts.new(blender((c.x, c.y), c.z)) for c in corners]
    grain_axis = "afy".index(grain)
    for quad in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        points = [corners[i] for i in quad]
        middle = sum(points, Vector()) / 4 - centre
        fixed = max(range(3), key=lambda axis: abs(middle[axis]) if all(
            abs(p[axis] - points[0][axis]) < 1e-9 for p in points) else -1.0)
        others = [axis for axis in range(3) if axis != fixed]
        u_axis = grain_axis if grain_axis in others else others[0]
        v_axis = next(axis for axis in others if axis != u_axis)
        face = builder.face([verts[i] for i in quad], [(p[u_axis] / tile[0], p[v_axis] / tile[1]) for p in points], color)
        face.normal_update()
        outward = blender((middle.x, middle.y), middle.z)
        if face.normal.dot(outward) < 0:
            face.normal_flip()


def log_wall(builder, lod, rng, a0, a1, f, y0, y1, along="a"):
    """A row of upright pointed logs from a0 to a1 on the line f (or, along="f", across the curtain at a = f)."""
    if not lod["logs"]:
        r = LOG_RADIUS * 0.8
        if along == "a":
            plank(builder, a0, a1, f - r, f + r, y0, y1 - 0.15, "y", shade(0.86), PANEL_TILE)
        else:
            plank(builder, f - r, f + r, a0, a1, y0, y1 - 0.15, "y", shade(0.86), PANEL_TILE)
        return
    count = max(1, round((a1 - a0) / LOG_PITCH))
    step = (a1 - a0) / count
    for i in range(count):
        s = a0 + step * (i + 0.5)
        across = f + rng.uniform(-0.015, 0.015)
        a, ff = (s, across) if along == "a" else (across, s)
        upright(builder, a, ff, step / 2 / math.cos(math.pi / lod["sides"]) * rng.uniform(1.01, 1.09), y0, y1 + rng.uniform(-0.12, 0.1), lod["sides"],
                rng.randrange(LOG_COURSES), shade(rng.uniform(0.74, 1.0)), tip=0.32)


def hipped_roof(builder, half, back, front, eave, apex, ridge=0.0):
    """A shingled hipped roof over a rectangle (its eaves), `ridge` metres of ridge along the curtain, with boarding
    under it."""
    middle = (front + back) / 2
    corners = [(-half, back), (half, back), (half, front), (-half, front)]
    tops = [(-ridge / 2, middle), (ridge / 2, middle)]
    ring = [builder.bm.verts.new(blender(p, eave)) for p in corners]
    top = [builder.bm.verts.new(blender(p, apex)) for p in tops] if ridge > 0 else [
        builder.bm.verts.new(blender((0.0, middle), apex))] * 2
    scale = SHINGLE_SQUEEZE / TILE_METERS
    faces = (
        ([ring[0], ring[1], top[1], top[0]], (corners[0], corners[1], tops[1], tops[0]), 0, middle - back),
        ([ring[1], ring[2], top[1]], (corners[1], corners[2], tops[1]), 1, half - ridge / 2),
        ([ring[2], ring[3], top[0], top[1]], (corners[2], corners[3], tops[0], tops[1]), 0, front - middle),
        ([ring[3], ring[0], top[0]], (corners[3], corners[0], tops[0]), 1, half - ridge / 2),
    )
    for verts, plan, axis, run in faces:
        slope = math.hypot(run, apex - eave) / TILE_METERS
        eaves = 2
        uvs = [(p[axis] * scale, 0.0 if i < eaves else slope) for i, p in enumerate(plan)]
        if ridge <= 0 and len(verts) == 4:
            verts, uvs = verts[:3], uvs[:3]
        # Plan rings turn over in Blender space (f points along -Y), so every face is flipped to look out.
        builder.face(verts, uvs, SHINGLES).normal_flip()
    # The soffit, seen from below through the open stage.
    under = [builder.bm.verts.new(blender(p, eave - 0.04)) for p in corners]
    builder.face(list(reversed(under)), [(p[0] / TILE_METERS, p[1] / TILE_METERS) for p in reversed(corners)], BEAMS).normal_flip()
    for i in range(4):
        j = (i + 1) % 4
        axis = 0 if i % 2 == 0 else 1
        builder.face(
            [under[i], under[j], ring[j], ring[i]],
            [(corners[i][axis] / TILE_METERS, 0), (corners[j][axis] / TILE_METERS, 0),
             (corners[j][axis] / TILE_METERS, 0.02), (corners[i][axis] / TILE_METERS, 0.02)],
            BEAMS,
        ).normal_flip()


def door_leaf(assembly, lod, sign, hinge, back, width, height):
    """A plank leaf swung open into the town, ledged and braced on LOD0."""
    trim = assembly.trim
    a0, a1 = sorted((sign * hinge, sign * (hinge - 0.09)))
    plank(trim, a0, a1, back - width, back, 0.12, height, "y")
    if not lod["fine"]:
        return
    inner0, inner1 = sorted((sign * (hinge - 0.09), sign * (hinge - 0.16)))
    for y in (0.55, height / 2, height - 0.5):
        plank(trim, inner0, inner1, back - width + 0.08, back - 0.05, y - 0.1, y + 0.1, "f", BEAMS)


def sockets(half, walk, width, passage=None):
    out = [{
        "name": f"socket-curtain-{side}",
        "kind": "curtain",
        "side": side,
        "position": [round(sign * half, 3), walk, 0.0],
        "curtainWidth": width,
        "walkHeight": walk,
    } for side, sign in (("left", -1), ("right", 1))]
    if passage:
        out.append({
            "name": "socket-passage",
            "kind": "passage",
            "side": "centre",
            "position": [0.0, 0.0, 0.0],
            "passageWidth": round(passage[0], 3),
            "clearHeight": passage[1],
        })
    return out


def rectangle(half, back, front):
    return [[half, -back], [half, front], [-half, front], [-half, -back]]


class PalisadeGate:
    """The gate of a plain palisade: two heavy posts tied by a lashed double head beam, short log wings, and plank
    leaves standing open into the enclosure. No tower and no walk."""

    PART_ID = "timber-palisade.gate"
    STYLE = "timber-palisade"
    KIND = "gate"
    MATERIAL = MATERIAL
    TRIM = TRIM
    PASSAGE = 4.8
    CLEAR = 3.7
    HALF = 4.2
    TOP = 3.6
    LINE = 0.0
    LODS = LODS

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        logs, rng = assembly.details, random.Random(11)
        p, sides, line = self.PASSAGE / 2, lod["sides"], self.LINE
        for sign in (-1, 1):
            post = sign * (p + 0.24)
            upright(logs, post, line, 0.25, 0.0, 5.0, sides, 1, shade(0.92), tip=0.2 if lod["logs"] else 0.0)
            a0, a1 = sorted((sign * (p + 0.5), sign * self.HALF))
            log_wall(logs, lod, rng, a0, a1, line, 0.0, self.TOP)
            if lod["logs"]:
                for y in (1.0, 2.7):
                    beam(logs, (a0, line - 0.24, y), (a1, line - 0.24, y), 0.09, sides, 2)
                # A raking prop holds each post against the pull of its leaf.
                beam(logs, (post, line - 1.9, 0.0), (post, line - 0.2, 3.1), 0.12, sides, 3)
        beam(logs, (-p - 0.75, line + 0.02, 4.1), (p + 0.75, line + 0.02, 4.1), 0.2, sides, 0, shade(0.88))
        beam(logs, (-p - 0.6, line + 0.02, 4.48), (p + 0.6, line + 0.02, 4.48), 0.17, sides, 2, shade(0.96))
        for sign in (-1, 1):
            door_leaf(assembly, lod, sign, p, line - 0.2, p - 0.1, 3.4)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        return rectangle(self.HALF, 0.3, 0.3)

    def sockets(self):
        return sockets(self.HALF, 3.2, 0.4, (self.PASSAGE, self.CLEAR))


class Watchtower:
    """The watchtower of a timber wall: four corner posts on the curtain, log-clad toward the field and braced
    toward the town, carrying a boarded fighting platform under a hipped shingle roof. The wall-walk runs through."""

    PART_ID = "timber-towered.watchtower"
    STYLE = "timber-towered"
    KIND = "tower"
    MATERIAL = MATERIAL
    TRIM = TRIM
    HALF = 2.1
    FRONT = 2.5
    BACK = 1.7
    WALK = 4.5
    CLAD = 6.1
    FLOOR = 7.3
    BREAST = 8.5
    EAVE = 9.9
    APEX = 12.0
    LODS = LODS

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        logs, trim, rng = assembly.details, assembly.trim, random.Random(23)
        h, f, b, sides = self.HALF, self.FRONT, self.BACK, lod["sides"]
        posts = [(-h, -b), (h, -b), (h, f), (-h, f)]
        for i, (a, ff) in enumerate(posts):
            upright(logs, a, ff, 0.2, 0.0, self.EAVE, sides, i, shade(0.9))
        # Log cladding of the projecting stage, up to a little above the breastwork of the walk.
        log_wall(logs, lod, rng, -h + 0.2, h - 0.2, f, 0.0, self.CLAD)
        for sign in (-1, 1):
            log_wall(logs, lod, rng, 1.2, f - 0.2, sign * h, 0.0, self.CLAD, along="f")
        if lod["logs"]:
            r = 0.09
            # Braces: a cross on the town side over the walk's level and on each flank under the platform.
            beam(logs, (-h, -b, 0.4), (h, -b, 4.2), r, sides, 1)
            beam(logs, (h, -b - 0.12, 0.4), (-h, -b - 0.12, 4.2), r, sides, 2)
            for sign in (-1, 1):
                beam(logs, (sign * h, -b, 6.7), (sign * h, -b + 1.5, self.FLOOR - 0.15), r, sides, 3)
                beam(logs, (sign * h, f, 6.4), (sign * h, f - 1.6, self.FLOOR - 0.15), r, sides, 0)
                beam(logs, (sign * h, -b, 4.3), (sign * h, 1.2, 4.3), 0.11, sides, 2)
            for ff in (-b, f):
                beam(logs, (-h - 0.45, ff, self.FLOOR - 0.16), (h + 0.45, ff, self.FLOOR - 0.16), 0.15, sides, 1)
                beam(logs, (-h - 0.3, ff, self.EAVE - 0.1), (h + 0.3, ff, self.EAVE - 0.1), 0.12, sides, 0)
        if lod["fine"]:
            for i in range(5):
                a = -h + 2 * h * i / 4
                beam(logs, (a, -b - 0.45, self.FLOOR - 0.02), (a, f + 0.45, self.FLOOR - 0.02), 0.09, sides, i)
            # The ladder from the ground to the walk, and from the walk to the platform's hatch.
            for a in (0.35, 0.85):
                beam(logs, (a, -b - 1.3, 0.0), (a, -b - 0.2, 5.3), 0.05, 6, 1)
            for i in range(1, 13):
                t = i / 13
                beam(logs, (0.35, -b - 1.3 + 1.1 * t, 5.3 * t), (0.85, -b - 1.3 + 1.1 * t, 5.3 * t), 0.03, 6, 2)
        # The platform, proud of the posts, and its breastwork of upright boards.
        out = 0.4
        x0, x1, z0, z1 = -h - out, h + out, -b - out, f + out
        plank(trim, x0, x1, z0, z1, self.FLOOR, self.FLOOR + 0.1, "a", BEAMS)
        t = 0.08
        y0, y1 = self.FLOOR + 0.1, self.BREAST
        plank(trim, x0, x1, z1 - t, z1, y0, y1, "y")
        plank(trim, x0, x1, z0, z0 + t, y0, y1 - 0.2, "y")
        plank(trim, x0, x0 + t, z0 + t, z1 - t, y0, y1, "y")
        plank(trim, x1 - t, x1, z0 + t, z1 - t, y0, y1, "y")
        if lod["fine"]:
            for ff, y in ((z1 - t / 2, y1), (z0 + t / 2, y1 - 0.2)):
                plank(trim, x0 - 0.04, x1 + 0.04, ff - 0.09, ff + 0.09, y, y + 0.07, "a", BEAMS)
            for a in (x0 + t / 2, x1 - t / 2):
                plank(trim, a - 0.09, a + 0.09, z0, z1, y1, y1 + 0.07, "f", BEAMS)
        hipped_roof(trim, h + 0.85, -b - 0.85, f + 0.85, self.EAVE, self.APEX)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        return rectangle(self.HALF + 0.15, self.BACK + 0.15, self.FRONT + 0.15)

    def sockets(self):
        return sockets(self.HALF, self.WALK, 2.4)


class TimberGateTower:
    """The gate of a timber wall: a passage between two log-clad piers under a roofed gate chamber that joins the
    wall-walks (the gate towers of excavated ringworks, as at Penmaen, and the Japanese yagura-mon do the same work)."""

    PART_ID = "timber-towered.gate-tower"
    STYLE = "timber-towered"
    KIND = "gate"
    MATERIAL = MATERIAL
    TRIM = TRIM
    PASSAGE = 4.8
    CLEAR = 3.9
    PIER = 1.9
    FRONT = 1.9
    BACK = 1.9
    WALK = 4.5
    BREAST = 5.9
    EAVE = 7.5
    APEX = 9.9
    LODS = LODS

    def build_lod(self, name, lod, material):
        assembly = Assembly()
        logs, trim, rng = assembly.details, assembly.trim, random.Random(37)
        p, f, b, sides = self.PASSAGE / 2, self.FRONT, self.BACK, lod["sides"]
        half = p + self.PIER
        for sign in (-1, 1):
            for i, a in enumerate((p + 0.2, half)):
                for j, ff in enumerate((-b, f)):
                    upright(logs, sign * a, ff, 0.21, 0.0, self.EAVE, sides, i + 2 * j, shade(0.9))
            a0, a1 = sorted((sign * (p + 0.4), sign * (half - 0.2)))
            log_wall(logs, lod, rng, a0, a1, f, 0.0, self.BREAST)
            log_wall(logs, lod, rng, a0, a1, -b, 0.0, self.WALK - 0.1)
            # The passage sides and the outer flank in front of the curtain.
            log_wall(logs, lod, rng, -b + 0.2, f - 0.2, sign * (p + 0.2), 0.0, self.WALK - 0.1, along="f")
            log_wall(logs, lod, rng, 1.2, f - 0.2, sign * half, 0.0, self.BREAST, along="f")
        # The chamber over the passage: beams, floor and a breastwork of boards.
        for ff in (-b, f):
            beam(logs, (-half - 0.35, ff, self.WALK - 0.25), (half + 0.35, ff, self.WALK - 0.25), 0.2, sides, 1)
        plank(trim, -half, half, -b, f, self.WALK - 0.05, self.WALK + 0.05, "f", BEAMS)
        t = 0.1
        plank(trim, -p - 0.4, p + 0.4, f - 0.02, f + t, self.WALK + 0.05, self.BREAST - 0.1, "y")
        plank(trim, -half, half, -b - 0.05, -b + 0.05, self.WALK + 0.9, self.WALK + 1.05, "a", BEAMS)
        if lod["logs"]:
            for ff in (-b, f):
                beam(logs, (-half - 0.3, ff, self.EAVE - 0.12), (half + 0.3, ff, self.EAVE - 0.12), 0.14, sides, 0)
            for sign in (-1, 1):
                for ff in (-b, f):
                    beam(logs, (sign * (p + 0.2), ff, 3.2), (sign * (p - 0.75), ff, self.WALK - 0.4), 0.1, sides, 2)
                    beam(logs, (sign * half, ff, 6.4), (sign * (half - 0.9), ff, self.EAVE - 0.2), 0.08, sides, 3)
        if lod["fine"]:
            for i in range(7):
                a = -p + self.PASSAGE * i / 6
                beam(logs, (a, -b - 0.3, self.WALK - 0.12), (a, f + 0.3, self.WALK - 0.12), 0.09, sides, i)
            plank(trim, -p - 0.45, p + 0.45, f - 0.06, f + t + 0.05, self.BREAST - 0.1, self.BREAST - 0.02, "a", BEAMS)
        for sign in (-1, 1):
            door_leaf(assembly, lod, sign, p, -b - 0.1, p - 0.1, 3.6)
        hipped_roof(trim, half + 0.7, -b - 0.75, f + 0.75, self.EAVE, self.APEX, ridge=2 * half - 2.6)
        return assembly.finish(name, material)

    def footprint(self, segments=None):
        return rectangle(self.PASSAGE / 2 + self.PIER + 0.2, self.BACK + 0.2, self.FRONT + 0.2)

    def sockets(self):
        return sockets(self.PASSAGE / 2 + self.PIER, self.WALK, 2.4, (self.PASSAGE, self.CLEAR))
