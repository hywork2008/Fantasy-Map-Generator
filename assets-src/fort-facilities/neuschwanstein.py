"""Neuschwanstein, begun in 1869 for Ludwig II of Bavaria: a stage-set of a knights' castle on a ridge over a gorge.

Laid out in its own axis: x along the ridge from the Palas in the west to the gatehouse in the east, y = 0 at the upper
court. The lower court lies seven metres down and the north and south walls run on down the rock.

Sources: the published plan of the whole castle (Palas, stair towers, knights' house, square tower, connecting wing,
gatehouse, bower), photographs from the air, from the Marienbruecke and from the upper court, and the heights of the
Bavarian survey's surface model in src/city-editor/data/references/castles/neuschwanstein.json. Window counts and the
sizes of the ornament are interpretive.
"""

from model import LIMESTONE
from show_kit import NORTH, SHADOW, SOUTH, Castle, shaded, spread

STONE = (0.9, 0.91, 0.93)
BUFF = (0.98, 0.84, 0.62)
BRICK = (0.66, 0.29, 0.19)
ROOF = (0.72, 0.76, 0.84)

EAVE, RIDGE = 22.0, 38.0
ROWS = ((-3.2, 1.3, 1.9, {"lights": 2}), (2.0, 1.5, 2.2, {"lights": 2}), (7.0, 1.6, 2.4, {"lights": 2}),
        (12.0, 1.7, 2.8, {"lights": 2}), (17.0, 1.8, 2.9, {"lights": 2}))


def _palas(c):
    """The two blocks of the king's lodging, the western one turned a little to follow the rock."""
    front, back, right, _left = c.gabled(-31, 0, -6, 13, -30, EAVE, RIDGE)
    c.roof(-31.5, 0, -6, 13, EAVE, RIDGE, hips=(None, 0), color=ROOF)
    for y in (0.6, 10.9, EAVE - 0.5):
        c.course(-31, 0, -6, 13, y)
    c.grid(front, spread(-10.5, 14.5, 7), ROWS[1:], kind="round")
    c.grid(front, spread(-10.5, 14.5, 4), ((-8, 0.9, 1.4),), kind="round")
    c.grid(back, spread(-14.5, 10, 7), ROWS, kind="round")
    # The gable to the upper court: paired lights below, triple ones for the halls, a balcony under the peak.
    c.grid(right, (-5.2, 0, 5.2), ((1.0, 1.4, 2.0, {"lights": 2}), (5.4, 1.6, 2.2, {"lights": 2}),
                                 (9.9, 2.8, 2.5, {"lights": 3}), (15.0, 2.8, 2.7, {"lights": 3})), kind="round")
    c.light(right, 0, 20.6, 4.0, 2.9, "round", lights=3)
    c.light(right, 0, 26.4, 3.4, 2.3, "round", lights=3)
    c.light(right, 0, 31.2, 1.0, 1.8, "round")
    right.box(LIMESTONE, -3.0, 3.0, 19.8, 20.1, -0.05, 1.5, c.trim)
    right.box(LIMESTONE, -3.0, 3.0, 20.1, 21.0, 1.3, 1.5, c.trim)
    c.corbel_table(right, -2.8, 2.8, 19.8, out=1.2, drop=1.1, pitch=1.3)
    for sign in (-1, 1):
        # The painted knights beside the balcony, as warm panels.
        c.pane(right, [(sign * 5.4 - 1.1, 20.4), (sign * 5.4 + 1.1, 20.4), (sign * 5.4 + 1.1, 23.4), (sign * 5.4 - 1.1, 23.4)],
               (0.72, 0.45, 0.3))
    c.pinnacle(0, 3.5, RIDGE - 0.2, RIDGE + 2.6, 0.8)
    for z in (-6, 13):
        c.spirelet(0, z, 1.55, 10.5, 25.2, 32.5, corbel=2.6, windows=((0, 13.5), (0, 19.5)), tint=ROOF)
    # The throne hall's block, with its two-storeyed loggia to the west.
    with c.placed(-31, 0, 3.5, 10):
        front, back, _right, left = c.gabled(-27, 2.5, -9.5, 9.5, -34, EAVE, RIDGE)
        c.roof(-27, 2.5, -9.5, 9.5, EAVE, RIDGE, hips=(0, None), color=ROOF)
        for y in (0.6, 10.9, EAVE - 0.5):
            c.course(-27, 0, -9.5, 9.5, y)
        c.grid(front, spread(-14, 11, 6), ROWS, kind="round")
        c.grid(back, spread(-6, 13.5, 5), ROWS, kind="round")
        for s in (-13, -4.5, 4.5, 13):
            c.buttress(front, s, -34, 0.5, 1.5, 2.6, 0.4)
        c.grid(left, (-7, 7), ROWS, kind="round")
        c.grid(left, (-3.4, 0, 3.4), ((-3.2, 1.3, 1.9), (2.0, 1.4, 2.2)), kind="round")
        bay = c.block(-29.8, -26.9, -6.6, 6.6, 6.4, 18.4, BUFF)
        c.loose(LIMESTONE).hull([(-27.2, 3.2, -6), (-26.9, 3.2, -6), (-26.9, 3.2, 6), (-27.2, 3.2, 6)],
                                [(-29.8, 6.4, -6.6), (-26.9, 6.4, -6.6), (-26.9, 6.4, 6.6), (-29.8, 6.4, 6.6)], BUFF)
        c.grid(bay[3], spread(-6.2, 6.2, 5), ((7.6, 1.7, 3.4), (13.4, 1.7, 3.4)), kind="round", back=SHADOW)
        c.course(-29.8, -26.9, -6.6, 6.6, 12.2, 0.35, 0.2)
        c.course(-29.8, -26.9, -6.6, 6.6, 18.2, 0.45, 0.25)
        c.light(left, 0, 20.6, 4.0, 2.8, "round", lights=3)
        c.light(left, 0, 26.6, 2.6, 2.4, "round", lights=2)
        c.light(left, 0, 31.4, 1.0, 1.7, "round")
        for z in (-9.5, 9.5):
            c.spirelet(-27, z, 1.35, 13, 24.5, 31, corbel=2.4, windows=((180, 18.5),), tint=ROOF)
        c.pinnacle(-26.8, 0, RIDGE - 0.2, RIDGE + 2.2, 0.8)
        for x in spread(-24, -2, 4):
            for z, look in ((9.6, SOUTH), (-9.6, NORTH)):
                c.dormer(x, EAVE + 2.4, z - (1.6 if z > 0 else -1.6), look, 1.3, 1.7, 2.6, 1.2, BUFF, tint=ROOF)
        for x, z in ((-20, 4), (-9, -4.2)):
            c.stack(x, z, 30, 39, 1.5, 1.0, BUFF, True)
    for x in spread(-27, -2, 5):
        c.dormer(x, EAVE + 2.4, 11.5, SOUTH, 1.3, 1.7, 2.6, 1.2, BUFF, tint=ROOF)
        c.dormer(x, EAVE + 2.4, -4.5, NORTH, 1.3, 1.7, 2.6, 1.2, BUFF, tint=ROOF)
    for x, z in ((-22, -1), (-13, 8), (-5, -1)):
        c.stack(x, z, 30, 38.6, 1.5, 1.0, BUFF, True)
    # The bay over the gorge, and the service turret on the north side.
    oriel = c.block(-10, -4, 12.8, 15.2, 4.6, 17.4, BUFF, plan=False)
    c.corbel_table(oriel[0], -2.9, 2.9, 4.6, out=0.1, drop=1.0)
    c.grid(oriel[0], (-1.7, 1.7), ((6.4, 1.7, 2.4, {"lights": 2}), (12.0, 1.7, 2.8, {"lights": 2})), kind="round")
    c.pyramid(-10, -4, 12.8, 15.2, 17.4, 19.6, color=ROOF, over=0.2, finial=0)
    turret = c.block(-15.5, -10, -9.6, -5.9, -28, 25.5)
    c.grid(turret[1], (0,), ((-8, 0.8, 1.5), (-1, 0.8, 1.6), (5, 0.8, 1.6), (11, 0.8, 1.6), (17, 1.8, 2.4, {"lights": 2}), (22, 1.8, 2, {"lights": 2})), kind="round")
    c.course(-15.5, -10, -9.6, -5.9, 24.8, 0.6, 0.3)
    c.pyramid(-15.5, -10, -9.6, -5.9, 25.5, 32.5, color=ROOF)


def _stair_towers(c):
    # The great northern stair tower, over the ridge by a third of its height.
    x, z = -34, -9.6
    at = c.drum(x, z, 4.2, -30, 35.6, foot=1.5)
    for k, y in enumerate((-10, -4, 2, 8, 14, 20, 26, 31)):
        c.light(at(-90 - 40 + 26 * (k % 4)), 0, y, 0.75, 1.9, "round")
    for y in (10.9, 22.2):
        c.ring(x, z, 4.2, y)
    c.gallery(x, z, 4.2, 35.6, 1.1)
    at = c.drum(x, z, 3.2, 35, 46.6, plan=False)
    for a in range(0, 360, 45):
        c.light(at(a), 0, 41.8, 0.9, 2.5, "round", back=SHADOW)
        if a % 90 == 0:
            c.light(at(a), 0, 37.2, 0.6, 1.5, "round")
    c.ring(x, z, 3.2, 45, 0.35)
    c.gallery(x, z, 3.2, 46.6, 0.8)
    c.drum(x, z, 2.5, 46, 49.6, plan=False)
    c.cone(x, z, 2.5, 49.6, 59.5, color=ROOF, finial=2.6)
    c.loose(LIMESTONE).tube(x + 3.1, z + 2.6, [(38.4, 0.3), (40, 1.15)], c.sides(1.15), c.trim)
    at = c.drum(x + 3.1, z + 2.6, 1.15, 40, 50.4, plan=False)
    c.light(at(0), 0, 47.6, 0.5, 1.5, "round")
    c.cone(x + 3.1, z + 2.6, 1.15, 50.4, 55.6, color=ROOF, finial=1.2)
    # The southern one, eight-sided, with an open lantern storey.
    x, z = -31, 13.6
    at = c.drum(x, z, 3.1, -34, 31, sides=8, foot=1.2)
    for k, y in enumerate((-6, 1, 7, 13, 19, 25)):
        c.light(at(90 - 45 + 45 * (k % 3)), 0, y, 0.75, 1.9, "round")
    for y in (10.9, 22.2):
        c.ring(x, z, 3.1, y, sides=8)
    c.gallery(x, z, 3.1, 31, 0.7, sides=8)
    at = c.drum(x, z, 2.6, 30.8, 36.4, plan=False, sides=8)
    for a in range(0, 360, 45):
        c.light(at(a), 0, 32.6, 1.0, 2.7, "round", back=SHADOW)
    c.cone(x, z, 2.6, 36.4, 45.5, color=ROOF, sides=8, finial=2)


def _bower(c):
    """The bower south of the upper court, standing on its own cliff of masonry."""
    front, back, right, left = c.gabled(2, 27, 12, 21, -32, 10.5, 16.8)
    c.roof(2, 27, 12, 21, 10.5, 16.8, color=ROOF)
    c.grid(front, (-10.6, -7.6, 7.6, 10.6), ((-8, 1.0, 1.8), (-3, 1.2, 2), (1.8, 1.5, 2.2, {"lights": 2}), (6.4, 1.5, 2.3, {"lights": 2})), kind="round")
    c.grid(back, spread(-11, 11, 6), ((1.0, 1.2, 2.2), (5.6, 1.6, 2.4, {"lights": 2})), kind="round")
    c.grid(right, (-2.2, 2.2), ((-3, 1.2, 2), (1.8, 1.5, 2.2, {"lights": 2}), (6.4, 1.5, 2.3, {"lights": 2})), kind="round")
    c.light(right, 0, 11.4, 2.2, 2, "round", lights=2)
    middle = c.gabled(10, 19, 14, 24.2, -34, 11.5, 18, "z")
    c.roof(10, 19, 14, 24.2, 11.5, 18, "z", (None, 0), color=ROOF)
    c.grid(middle[0], (-2.2, 2.2), ((-14, 0.9, 1.6), (-8, 1, 1.8), (-3, 1.2, 2), (2, 1.6, 2.3, {"lights": 2}), (7, 1.6, 2.4, {"lights": 2})), kind="round")
    c.light(middle[0], 0, 12.2, 2.4, 2.2, "round", lights=3)
    for s in (-4, 4):
        c.buttress(middle[0], s, -34, 0, 1.3, 3.2, 0.3)
    end = c.block(1, 7, 19, 24, -34, 12.6)
    c.grid(end[0], (0,), ((-9, 0.9, 1.6), (-3, 1.2, 2), (2, 1.6, 2.2, {"lights": 2}), (7.4, 1.6, 2.3, {"lights": 2})), kind="round")
    c.battlement(0.7, 7.3, 18.7, 24.3, 12.6)
    c.corbel_table(end[0], -3, 3, 12.6, 0.3)
    for y in (0.4, 10):
        c.course(2, 27, 12, 21, y)
    for sign in (0, 1):
        c.spirelet(27, 12 + 9 * sign, 0.95, 5, 12.4, 17, corbel=1.6, tint=ROOF)
    # The open stair from the court up to the Palas door.
    steps = c.pick(12, 5, 2)
    for k in range(steps):
        c.loose(LIMESTONE).box(0.2 + 9 * k / steps, 0.2 + 9 * (k + 1) / steps, -1, 4.2 * (1 - k / steps), 8.2, 11.2, shaded(STONE, 0.9))
    c.loose(LIMESTONE).beam((0.2, 5.1, 8.2), (9.2, 0.9, 8.2), 0.22, 0.9, STONE, side=(0, 1, 0))


def _north_range(c):
    """The knights' house with its stair turret, and the galleries that tie the Palas to the square tower."""
    front, back, _r, _l = c.gabled(-1, 9, -17.5, -9.5, -28, 8.6, 12.2)
    c.roof(-1, 9, -17.5, -9.5, 8.6, 12.2, color=ROOF)
    c.grid(back, spread(-4.4, 4.4, 3), ((-9, 0.9, 1.6), (-2, 1.1, 1.9), (3.8, 1.3, 2.2)), kind="round")
    c.grid(front, spread(-3.5, 4.4, 3), ((0.6, 1.5, 2.6), (5, 1.5, 2.2, {"lights": 2})), kind="round")
    front, back, right, left = c.block(8, 27, -20, -9.5, -28, 12.2)
    c.roof(8, 27, -20, -9.5, 12.2, 18.6, hips=(4, 4), color=ROOF)
    c.grid(front, spread(-9, 9, 6), ((0.3, 1.9, 3.4), (5.2, 1.6, 2.2, {"lights": 2}), (9, 1.4, 2, {"lights": 2})), kind="round")
    c.grid(back, (-7.5, 7.5), ((-9, 0.9, 1.6), (-3, 1.1, 1.9), (3, 1.4, 2.2, {"lights": 2}), (8, 1.4, 2.2, {"lights": 2})), kind="round")
    for y in (4.6, 11.6):
        c.course(8, 27, -20, -9.5, y)
    gable = c.gabled(12, 21, -23, -14, -30, 14, 20.6, "z")
    c.roof(12, 21, -23, -14, 14, 20.6, "z", (0, None), color=ROOF)
    c.grid(gable[1], (-2.3, 2.3), ((-16, 0.8, 1.5), (-10, 0.9, 1.6), (-4, 1.2, 2), (2, 1.5, 2.3, {"lights": 2}), (8, 1.5, 2.4, {"lights": 2})), kind="round")
    c.light(gable[1], 0, 14.4, 2.4, 2.2, "round", lights=3)
    for s in (-4, 4):
        c.buttress(gable[1], s, -30, -4, 1.2, 2.4, 0.3)
    at = c.drum(10, -21, 1.9, -28, 18)
    for y in (-3, 4, 11):
        c.light(at(-90), 0, y, 0.6, 1.5, "round")
    c.gallery(10, -21, 1.9, 18, 0.5)
    c.drum(10, -21, 1.5, 17.8, 20, plan=False)
    c.cone(10, -21, 1.5, 20, 25, color=ROOF)
    for x in (11, 24):
        c.stack(x, -13, 13, 20.5, 1.3, 0.9, BUFF, True)
    for x in (11.5, 17.5, 23.5):
        c.dormer(x, 13, -10.6, SOUTH, 1.3, 1.5, 2.4, 1.1, BUFF, tint=ROOF)
    front, back, _r, _l = c.gabled(27, 43.5, -17, -9.5, -26, 6, 9.2)
    c.roof(27, 43.5, -17, -9.5, 6, 9.2, color=ROOF)
    c.grid(front, spread(-7.8, 7.8, 6), ((0.3, 1.8, 3),), kind="round")
    c.grid(back, spread(-7.8, 7.8, 5), ((-10, 0.8, 1.5), (-3, 1, 1.8), (2.2, 1.2, 2.2)), kind="round")


def _square_tower(c):
    faces = c.block(43, 51.4, -16.8, -8.4, -26, 24.6)
    for face in faces:
        c.grid(face, (0,), ((-1.5, 0.8, 1.8), (5, 0.8, 1.8), (11, 0.8, 1.8), (17, 1.8, 2.4, {"lights": 2})), kind="round")
        c.corbel_table(face, -4.2, 4.2, 25.4, 1.1, 2.4, 1.4)
    c.block(41.9, 52.5, -17.9, -7.3, 25.3, 27.6, plan=False)
    c.battlement(41.9, 52.5, -17.9, -7.3, 27.6)
    x, z = 47.2, -12.6
    at = c.drum(x, z, 3.4, 27, 35.2, plan=False)
    for a in range(0, 360, 45):
        c.light(at(a), 0, 30.4, 0.9, 2.2, "round")
    c.gallery(x, z, 3.4, 35.2, 0.8)
    at = c.drum(x, z, 2.9, 35, 38, plan=False)
    c.cone(x, z, 2.9, 38, 43.2, color=ROOF, finial=2)


def _gatehouse(c):
    """The connecting wing, and the gatehouse of red brick and yellow sandstone between its round towers."""
    front, back, _r, _l = c.block(51, 69, -21, -14.5, -28, -1.2)
    c.battlement(51, 69, -21, -14.5, -1.2)
    c.grid(back, spread(-8, 8, 5), ((-14, 0.7, 1.5), (-6, 1, 1.8)), kind="round")
    c.grid(front, spread(-8, 6, 5), ((-6.4, 1.7, 3.4),), kind="round")
    front, back, right, left = c.block(65.5, 74, -14, 14, -24, 3.4, BRICK)
    c.battlement(65.2, 74.3, -14, 14, 3.4, color=BUFF)
    for face, sign in ((right, 1), (left, -1)):
        c.corbel_table(face, -14, 14, 3.4, 0.3, color=BUFF)
        c.grid(face, (-10.5, -6.5, 6.5, 10.5), ((-5, 1.4, 2.1, {"lights": 2}), (-0.6, 1.4, 2.1, {"lights": 2})), kind="round", trim=BUFF)
        face.cut(face.arched(0, -10 if sign > 0 else -7.4, 4.2, 6 if sign > 0 else 4.4, False, 5), 5, SHADOW)
    middle = c.gabled(65, 74.8, -4.8, 4.8, 2.5, 9.6, 16.4, color=BRICK, plan=False)
    c.roof(65, 74.8, -4.8, 4.8, 9.6, 16.4, color=ROOF)
    for face, x, look in ((middle[2], 74.8, 1), (middle[3], 65, -1)):
        c.stepped_gable(x, -4.8, 4.8, 9.6, 16.4, look, 6, 0.5, 0.7, BUFF)
        c.grid(face, (0,), ((4.6, 3.6, 2.8, {"lights": 3}), (9.6, 2.6, 2.4, {"lights": 2})), kind="round", trim=BUFF)
        c.pane(face, [(-0.9, 13), (0.9, 13), (0.9, 14.6), (-0.9, 14.6)], (0.82, 0.8, 0.86))
    for x, z, radius, top in ((74.6, -17, 2.9, 10.5), (74.6, 17, 2.9, 10.5), (66, 15.2, 2.2, 7.5)):
        at = c.drum(x, z, radius, -26, top)
        for a in (0, 90, 180, -90):
            for y in (-5, 0.5, 6):
                c.light(at(a), 0, y, 0.6, 1.6, "round")
        c.gallery(x, z, radius, top, 0.6)
        c.drum(x, z, radius - 0.6, top - 0.2, top + 2.4, plan=False)
        c.cone(x, z, radius - 0.6, top + 2.4, top + 6, color=ROOF)
    # The courts and the crescent before the gate.
    c.block(-1, 47, -10, 12.5, -14, 0.05, shaded(STONE, 0.86), plan=False)
    c.block(46, 67, -15, 14, -22, -6.9, shaded(STONE, 0.86), plan=False)
    c.loose(LIMESTONE).box(46.5, 47.1, -0.1, 1.0, -8.4, 7.6, STONE)
    for k in range(c.pick(14, 7, 3)):
        n = c.pick(14, 7, 3)
        c.loose(LIMESTONE).box(47 + 10 * k / n, 47 + 10 * (k + 1) / n, -9, -7 * k / n, 8.4, 12.2, STONE)
    c.loose(LIMESTONE).box(46, 66, -22, -5.8, 13.6, 14.2, STONE)
    c.drum(75, -0.5, 16.5, -30, -9.8, shaded(STONE, 0.88), plan=False, foot=1.2)
    c.gallery(75, -0.5, 16.5, -9.8, 0.02, 1.0, merlons=False, corbels=False)


def neuschwanstein(lod):
    c = Castle(lod, STONE, BUFF)
    c.trim = (0.95, 0.9, 0.8)
    # The gatehouse is its front (+z): the ridge's axis is turned onto it, the upper court on the origin.
    with c.placed(0, 0, 0, -90), c.placed(-10, 0, 0):
        _palas(c)
        _stair_towers(c)
        _bower(c)
        _north_range(c)
        _square_tower(c)
        _gatehouse(c)
    return c
