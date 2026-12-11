"""Timber-framed walls for the MV model scripts: plaster (daub) panels between oak members, openings left as dark
recesses (docs/plan/mv-blender-models.md). MV frame: x right, y up, z front."""

from kit import box

OAK = {"rgb": (0.4, 0.3, 0.21), "vary": 0.14, "grime": 0.2, "freq": 6.0}
PLASTER = {"rgb": (0.85, 0.8, 0.69), "vary": 0.07, "grime": 0.45, "streak": 0.15, "freq": 3.0}
VOID = {"rgb": (0.07, 0.06, 0.05), "vary": 0.0, "grime": 0.0, "ao": 0.0}


def place(axis, u0, u1, y0, y1, w0, w1):
    """Corners of a box on a wall running along `axis` ('x' or 'z'): u along the wall, w across it."""
    if axis == "x":
        a, b = (u0, y0, w0), (u1, y1, w1)
    else:
        a, b = (w0, y0, u0), (w1, y1, u1)
    return tuple(map(min, a, b)), tuple(map(max, a, b))


def piece(name, axis, u0, u1, y0, y1, w0, w1, paint, objects, sharp=False):
    obj = box(name, *place(axis, u0, u1, y0, y1, w0, w1), paint)
    if sharp:
        # No bevel; short members keep their corners only, long ones are still cut for the colour.
        obj["bevel"] = False
        if max(abs(u1 - u0), abs(y1 - y0)) < 1.5:
            obj["max_edge"] = 99
    objects.append(obj)
    return obj


def sill(name, axis, u0, u1, y0, tw0, tw1, openings, objects):
    """The sill beam, broken at door openings that come down to it."""
    doors = sorted(o for o in openings if o[2] <= y0 + 0.01)
    a = u0
    for o in doors + [(u1, u1)]:
        if o[0] - a > 0.05:
            piece(f"{name}-sill{a:+.2f}", axis, a, o[0], y0, y0 + 0.18, tw0, tw1, OAK, objects, True)
        a = o[1]


def framed_wall(name, axis, u0, u1, face, out, y0, y1, openings, objects, high, studs=True, infill=PLASTER):
    """A timber-framed wall: plaster panels between oak members standing a little proud of them on the outer face
    (`face`, outward sign `out`). Openings (a, b, ya, yb) are left as dark recesses."""
    pw0, pw1 = face - out * 0.16, face - out * 0.01
    if not high:
        # Low: one plaster slab with the openings as dark panels on it, and the main frame members.
        a = u0
        for o in sorted(o for o in openings if len(o) >= 5) + [(u1, u1, y1, y1)]:
            if o[0] > a:
                piece(f"{name}-infill{a:+.2f}", axis, a, o[0], y0, y1, pw0, pw1, infill, objects, True)
            if o[1] > o[0]:
                piece(f"{name}-infill-over{o[0]:+.2f}", axis, o[0], o[1], o[3], y1, pw0, pw1, infill, objects, True)
                if o[2] > y0 + 0.01:  # an open window: the wall under its sill
                    piece(f"{name}-infill-under{o[0]:+.2f}", axis, o[0], o[1], y0, o[2], pw0, pw1, infill, objects, True)
            a = o[1]
        for o in openings:
            if len(o) < 5:
                piece(f"{name}-void{o[0]:+.2f}", axis, o[0], o[1], o[2], o[3], face - out * 0.012, face + out * 0.005,
                      VOID, objects, True)
        tw0, tw1 = face - out * 0.12, face + out * 0.03
        sill(name, axis, u0, u1, y0, tw0, tw1, openings, objects)
        piece(f"{name}-head", axis, u0, u1, y1 - 0.18, y1, tw0, tw1, OAK, objects, True)
        for p in (u0 + 0.11, u1 - 0.11):
            piece(f"{name}-post{p:+.2f}", axis, p - 0.11, p + 0.11, y0, y1, tw0 - out * 0.02, tw1, OAK, objects, True)
        if studs and u1 - u0 > 3:
            for k in range(1, int((u1 - u0) / 1.6) + 1):
                p = u0 + (u1 - u0) * k / (int((u1 - u0) / 1.6) + 1)
                if all(not (o[0] - 0.1 < p < o[1] + 0.1) for o in openings):
                    piece(f"{name}-post{p:+.2f}", axis, p - 0.09, p + 0.09, y0, y1, tw0, tw1, OAK, objects, True)
        return
    cuts = sorted({u0, u1, *[c for o in openings for c in o[:2]]})
    for a, b in zip(cuts, cuts[1:]):
        inside = [o for o in openings if o[0] <= a and b <= o[1]]
        if not inside:
            piece(f"{name}-panel{a:+.2f}", axis, a, b, y0, y1, pw0, pw1, infill, objects)["max_edge"] = 1.6
            continue
        o = inside[0]
        if o[2] > y0:
            piece(f"{name}-under{a:+.2f}", axis, a, b, y0, o[2], pw0, pw1, infill, objects)
        if o[3] < y1:
            piece(f"{name}-over{a:+.2f}", axis, a, b, o[3], y1, pw0, pw1, infill, objects)
        if len(o) < 5:  # a fifth element marks a doorway left open (no dark recess)
            piece(f"{name}-void{a:+.2f}", axis, a, b, o[2], o[3], face - out * 0.42, face - out * 0.36, VOID, objects, True)
    tw0, tw1 = face - out * 0.12, face + out * 0.03
    sill(name, axis, u0, u1, y0, tw0, tw1, openings, objects)
    piece(f"{name}-head", axis, u0, u1, y1 - 0.18, y1, tw0, tw1, OAK, objects, True)
    posts = {u0 + 0.11, u1 - 0.11}
    for o in openings:
        posts |= {o[0] - 0.08, o[1] + 0.08}
        for y in (o[2], o[3]):
            if y0 + 0.2 < y < y1 - 0.2:
                piece(f"{name}-rail{o[0]:+.2f}{y:.2f}", axis, o[0] - 0.1, o[1] + 0.1, y - 0.07, y + 0.07, tw0, tw1,
                      OAK, objects, True)
    if studs and high:
        u = u0 + 0.55
        while u < u1 - 0.4:
            if all(abs(u - p) > 0.3 for p in posts):
                spans = [(y0, y1)]
                for o in openings:
                    if o[0] - 0.1 < u < o[1] + 0.1:
                        spans = [(y0, o[2] - 0.07), (o[3] + 0.07, y1)]
                for ya, yb in spans:
                    if yb - ya > 0.1:
                        piece(f"{name}-stud{u:+.2f}{ya:.1f}", axis, u - 0.08, u + 0.08, ya, yb, tw0 + out * 0.02, tw1,
                              OAK, objects, True)
            u += 0.55
    for p in posts:
        piece(f"{name}-post{p:+.2f}", axis, p - 0.11, p + 0.11, y0, y1, tw0 - out * 0.02, tw1, OAK, objects)
