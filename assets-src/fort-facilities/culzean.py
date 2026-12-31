"""Culzean, remade between 1777 and 1792 by Robert Adam for the tenth Earl of Cassillis: a classical country house in castle
dress, with a great drum tower on the edge of a sea cliff.

The garden front looks to +z and stands two metres behind the origin; y = 0 is the lawn before it. The seaward side
(-z) runs down the cliff.

Sources: photographs of the garden front, of the entrance court and from the lawn below, the engravings of 1818 and 1829
from the sea and the west, the roofs seen from above, and the heights in
src/city-editor/data/references/castles/culzean.json. The inner courts of the roofs and the stables are simplified.
"""

from model import LIMESTONE
from show_kit import SHADOW, Castle, shaded, spread

STONE = (0.78, 0.61, 0.38)
TRIM = (0.86, 0.7, 0.46)
OLD = (0.66, 0.5, 0.33)
ROOF = (1.05, 1.08, 1.12)
LEAD = (0.6, 0.63, 0.66)


def _turret(c, x, z, radius, base, top, angles, rows, color=None):
    """One of Adam's round towers: tall sashes, crosslets for show and a corbelled parapet."""
    at = c.drum(x, z, radius, base, top, color)
    for a in angles:
        for y, height in rows:
            c.light(at(a), 0, y, 0.85, height, sill=False)
        # A crosslet that never saw a bow.
        if c.lod == 0:
            face = at(a)
            y = rows[-1][0] - 0.75
            face.box(LIMESTONE, -0.09, 0.09, y - 0.55, y + 0.55, -0.05, 0.04, SHADOW)
            face.box(LIMESTONE, -0.45, 0.45, y - 0.09, y + 0.09, -0.05, 0.04, SHADOW)
    for y in (0.6, 5.2, 11.2):
        if y < top - 2:
            c.ring(x, z, radius, y, 0.35, 0.14)
    c.gallery(x, z, radius, top, 0.35, 0.6)


def _house(c):
    front, back, right, left = c.block(-17.4, 17.4, -25, 0, -12, 15.2)
    for y in (0.5, 5.2, 11.2):
        c.course(-17.4, 17.4, -25, 0, y, 0.35, 0.15)
    for sign in (-1, 1):
        # Side bays: a tripartite window on each floor, the middle light arched.
        for s in (-2.6, 0, 2.6):
            c.light(front, sign * 12.3 + s, 1.2, 1.25, 3.2 if s else 3.5, "round", bars=True)
            c.light(front, sign * 12.3 + s, 6.2, 1.3, 3.6 if s else 4.2, "flat" if s else "round", bars=True)
            c.light(front, sign * 12.3 + s, 12.2, 1.2, 1.8, bars=True)
        c.corbel_table(front, sign * 12.3 - 4.8, sign * 12.3 + 4.8, 15.2, 0.4, 0.5, 0.8)
    c.battlement(-17.8, 17.8, -25.4, 0.4, 15.2, 0.6, 0.6, sides="fbrl")
    # The raised centre with blind arches over the door.
    centre = c.block(-6.8, 6.8, -9, 0.9, 0, 19.6, plan=False)
    for s in (-3.6, 0, 3.6):
        c.light(centre[0], s, 6.4, 1.5, 3.4, bars=True)
        if c.lod == 0:
            outline, outer = centre[0].arched(s, 5.8, 2.4, 5.0, False, 4), centre[0].arched(s, 5.6, 2.9, 5.5, False, 4)
            for i in range(2, len(outline) - 1):
                centre[0].prism(LIMESTONE, [outline[i], outer[i], outer[i + 1], outline[i + 1]], -0.05, 0.14, c.trim)
        c.light(centre[0], s, 12.4, 1.3, 2.2, bars=True)
        c.light(centre[0], s, 16.6, 0.9, 0.9, "round", sill=False)
    for s in (-3.6, 3.6):
        c.light(centre[0], s, 1.2, 1.4, 3.1, bars=True)
    c.portal(centre[0], 0, 0.4, 1.7, 3.8)
    centre[0].box(LIMESTONE, -6, 6, 11.3, 12.0, -0.05, 0.35, c.trim)
    c.corbel_table(centre[0], -6.4, 6.4, 19.6, 0.4, 0.5, 0.8)
    c.battlement(-7.2, 7.2, -9.4, 1.3, 19.6, 0.6, 0.6)
    for x, top in ((-17.4, 17.6), (17.4, 17.6), (-7.4, 20.8), (7.4, 20.8)):
        _turret(c, x, 0.2, 2.4, -12, top, (90, 180 if x < -10 else 0) if abs(x) > 10 else (90,), ((1.2, 3.2), (6.2, 3.4), (13, 2.0)))
    for x in (-17.4, 17.4):
        _turret(c, x, -25, 2.1, -14, 17, (-90, 180 if x < 0 else 0), ((1.2, 3), (6.2, 3.2), (12.6, 1.9)))
    c.grid(right, (-8, -3, 3, 8), ((1.2, 1.3, 3.1), (6.2, 1.3, 3.4), (12.2, 1.2, 1.8)), bars=True)
    c.grid(left, (-8, -3, 3, 8), ((1.2, 1.3, 3.1), (6.2, 1.3, 3.4), (12.2, 1.2, 1.8)), bars=True)
    c.grid(back, (-13, -9.6, 9.6, 13), ((-5, 1.1, 2), (1.2, 1.3, 3.1), (6.2, 1.3, 3.4), (12.2, 1.2, 1.8)), bars=True)
    # Roofs behind the parapets, the cupola over the oval stair, and the tall stacks.
    for x0, x1, z0, z1, axis in ((-16.4, -8, -24, -1.2, "z"), (8, 16.4, -24, -1.2, "z"), (-7.6, 7.6, -24, -17.6, "x")):
        c.roof(x0, x1, z0, z1, 15.4, 18.8, axis, (3, 3), color=ROOF, over=0)
    c.roof(-6, 6, -8.6, -0.2, 19.7, 21.8, hips=(3, 3), color=ROOF, over=0)
    c.drum(0, -13.2, 3.6, 14, 17, TRIM, plan=False)
    c.cone(0, -13.2, 3.4, 17, 20, color=LEAD, material=LIMESTONE, finial=2.4, flare=0.2)
    for x, z in ((-12.2, -7), (-12.2, -17.5), (12.2, -7), (12.2, -17.5)):
        c.stack(x, z, 16, 22.6, 3.2, 1.2, TRIM)
    for x in (-3.4, 3.4):
        c.stack(x, -5, 19.6, 25.2, 3.4, 1.3, TRIM)
        if c.lod == 0:
            for k in (-1.2, -0.4, 0.4, 1.2):
                c.loose(LIMESTONE).tube(x + k, -5, [(25.2, 0.24), (26, 0.2)], 6, (0.8, 0.6, 0.45))


def _drum_tower(c):
    """The drum over the sea: the round saloon on the first floor, looking three ways over the Firth of Clyde."""
    x, z, radius = 2, -30, 6.6
    at = c.drum(x, z, radius, -26, 18.2, foot=0.8)
    for a in range(-160, 0, 28):
        for y, height in ((-5, 2.2), (1.2, 3.2), (6.2, 4.2), (13, 2.0)):
            c.light(at(a), 0, y, 1.35, height, "round" if y == 6.2 else "flat", bars=True)
    for y in (0.5, 5.2, 11.4):
        c.ring(x, z, radius, y, 0.4, 0.18)
    c.gallery(x, z, radius, 18.2, 0.5, 0.7)
    c.cone(x, z, 5.2, 18.6, 22, color=ROOF, finial=2.6, flare=0.2)
    for sign in (-1, 1):
        c.stack(x + sign * 3.4, z + 1.2, 18.4, 23, 1.7, 1.0, TRIM)
    back = c.block(-10, 13, -28.6, -24.9, -24, 13.8)[1]
    c.grid(back, (-9.6, 9.6), ((-5, 1.1, 2), (1.2, 1.3, 3.1), (6.2, 1.3, 3.4)), bars=True)
    c.battlement(-10.3, 13.3, -28.9, -24.9, 13.8, 0.6, 0.6, sides="brl")


def _entrance(c):
    """The entrance front to the east, lower than the house, with its porch between slim towers."""
    front, back, right, _l = c.block(17, 25, -22, -4.5, -12, 9.6)
    for y in (0.5, 5.2):
        c.course(17, 25, -22, -4.5, y, 0.35, 0.15)
    c.battlement(17, 25.4, -22.4, -4.1, 9.6, 0.6, 0.6, sides="fbr")
    c.grid(right, (-6, 0, 6), ((6.2, 1.4, 2.6),), bars=True)
    c.grid(right, (-6, 6), ((1.2, 1.4, 2.8),), bars=True)
    c.grid(front, (0,), ((1.2, 1.4, 2.8), (6.2, 1.4, 2.6)), bars=True)
    c.grid(back, (0,), ((1.2, 1.4, 2.8), (6.2, 1.4, 2.6)), bars=True)
    porch = c.block(24.8, 28, -15.6, -10.9, -4, 5.4)
    c.portal(porch[2], 0, 0, 2.2, 3.8)
    c.battlement(24.8, 28.3, -15.9, -10.6, 5.4, 0.5, 0.5, sides="fbr")
    c.roof(17.4, 24, -21, -5.5, 9.7, 12, "z", (3, 3), color=ROOF, over=0)


def _west_wing(c):
    """The link and the old kitchens and brewhouse on the cliff, plainer and lower, with towers of three sizes."""
    front, back, _r, _l = c.block(-26, -17, -25.5, -17, -22, 7.6, OLD)
    c.grid(front, (-2.6, 2.6), ((1, 1.2, 2.6), (4.6, 1.1, 1.8)))
    c.grid(back, (-2.6, 2.6), ((-6, 1, 1.8), (1, 1.2, 2.6), (4.6, 1.1, 1.8)))
    c.battlement(-26, -17, -25.8, -16.7, 7.6, 0.6, 0.6, sides="fb", color=OLD)
    front, back, right, left = c.block(-47, -26, -31, -15, -22, 6.4, OLD)
    c.grid(front, spread(-9.5, 9.5, 5), ((0.8, 1.3, 2.8), (4.2, 1.1, 1.3)))
    c.grid(back, spread(-9.5, 9.5, 5), ((-6, 1, 1.8), (0.8, 1.3, 2.8), (4.2, 1.1, 1.3)))
    c.grid(left, (-4.5, 0, 4.5), ((-6, 1, 1.8), (0.8, 1.3, 2.8), (4.2, 1.1, 1.3)))
    c.battlement(-47.3, -25.7, -31.3, -14.7, 6.4, 0.6, 0.6, color=OLD)
    c.roof(-46, -36, -30, -21, 6.6, 10.4, hips=(3, 0), color=ROOF, over=0)
    _turret(c, -28, -29.6, 4.2, -24, 13.2, (-90, -150, -30, 90), ((0.8, 2.6), (6.4, 2.6)), OLD)
    c.cone(-28, -29.6, 3.4, 13.5, 16.4, color=ROOF, flare=0.2)
    _turret(c, -39.6, -17, 2.8, -6, 10.8, (90, 0, 180), ((0.8, 2.6), (6.2, 2.4)), OLD)
    c.cone(-39.6, -17, 2.2, 11, 14, color=ROOF, flare=0.2)
    _turret(c, -47, -31, 2.2, -24, 8.6, (180, -90), ((0.8, 2.4), (5, 1.6)), OLD)
    for x, z in ((-44, -24), (-31, -21)):
        c.stack(x, z, 6, 13.6, 2.2, 1, OLD)
    # The low battery wall before the wing, with toy embrasures.
    c.loose(LIMESTONE).box(-49, -27, -16, 0.3, -11.4, -10.8, shaded(OLD, 0.95))
    c.battlement(-49, -27, -11.6, -10.6, 0.3, 0.5, 0.5, 0.9, 2.2, "f", OLD)


def culzean(lod):
    c = Castle(lod, STONE, TRIM)
    with c.placed(0, 0, -2):
        _house(c)
        _drum_tower(c)
        _entrance(c)
        _west_wing(c)
    return c


