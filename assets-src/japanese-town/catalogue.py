"""The parts of a Japanese town. `kind` is what the City Editor asks for, and it takes, among the parts of a kind, those
nearest in `size` (width along the front, height, depth, metres) to the ground a building has; `use` tells apart the
shops of the trades."""

from functools import partial

import enclosures
import fields
import halls
import hedges
import houses as h
import pagodas
import privies
import waysides
from carpentry import HEMP, INDIGO, MADDER, RUST

PARTS = {}


def add(part_id, kind, size, make, **more):
    PARTS[f"jp.{part_id}"] = {"kind": kind, "size": size, "make": make, **more}


def house(name, width, depth, kinds, kind="town-house", use=None, **options):
    """A town house (houses.py); `w47-d70-a` stands 4.7 m along the street and 7 m deep."""
    add(f"{kind}.{name}", kind, (width, 5, depth),
        partial(h.town_house, width=width, depth=depth, kinds=kinds, seed=sum(map(ord, kind + name)), **options), **({"use": use} if use else {}))


# Town houses that stand clear of their neighbours.
house("w38-d70-a", 3.8, 7.0, ("door", "lattice"), props=("water",))
house("w38-d70-b", 3.8, 7.0, ("shutters", "door"), cloth=HEMP, props=("wood",))
house("w47-d70-a", 4.7, 7.0, ("lattice", "door", "window"), props=("bench", "wood"))
house("w47-d70-b", 4.7, 7.0, ("shutters", "door", "boards"), cloth=RUST, vent=True)
house("w47-d74-gable", 4.7, 7.4, ("door", "lattice", "lattice"), ridge="z", props=("water",))
house("w48-d100-a", 4.8, 10.0, ("door", "fine", "window"), vent=True, props=("water",))
house("w48-d100-gable", 4.8, 10.0, ("window", "lattice", "door"), ridge="z", cloth=MADDER, props=("wood",))
house("w60-d74-a", 6.0, 7.4, ("fine", "door", "window"), hood=True, props=("bench",))
house("w60-d74-b", 6.0, 7.4, ("door", "shutters", "lattice"), cloth=HEMP, props=("water", "wood"))
house("w66-d104-a", 6.6, 10.4, ("door", "fine", "lattice", "window"), vent=True, props=("bench", "wood"))
house("w66-d104-b", 6.6, 10.4, ("window", "door", "shutters", "fine"), hood=True, cloth=RUST, props=("water",))
house("w92-d110-a", 9.2, 11.0, ("window", "fine", "door", "shutters", "lattice"), hood=True, vent=True, props=("water", "wood"))

# Town houses in a row, wall to wall.
house("w44-d90-a", 4.4, 9.0, ("door", "fine"), "row-house", row=True, udatsu=True)
house("w55-d76-a", 5.5, 7.6, ("lattice", "door", "lattice"), "row-house", row=True, props=("bench",))
house("w55-d76-b", 5.5, 7.6, ("door", "shutters", "boards"), "row-house", row=True, udatsu=True, cloth=HEMP, props=("water",))
house("w55-d104-a", 5.5, 10.4, ("door", "fine", "window"), "row-house", row=True, udatsu=True, vent=True)
house("w55-d104-b", 5.5, 10.4, ("shutters", "shutters", "door"), "row-house", row=True, hood=True, cloth=RUST, props=("water",))
house("w70-d76-a", 7.0, 7.6, ("window", "door", "fine", "fine"), "row-house", row=True, udatsu=True, props=("water",))
house("w70-d76-b", 7.0, 7.6, ("lattice", "shutters", "door", "window"), "row-house", row=True, hood=True, cloth=RUST, props=("bench",))
house("w70-d104-a", 7.0, 10.4, ("fine", "fine", "door", "window"), "row-house", row=True, hood=True, vent=True)
house("w70-d104-b", 7.0, 10.4, ("door", "shutters", "lattice", "boards"), "row-house", row=True, udatsu=True, cloth=MADDER, props=("bench",))
house("w90-d90-a", 9.0, 9.0, ("lattice", "lattice", "door", "fine", "fine"), "row-house", row=True, udatsu=True, vent=True, props=("water",))
house("w90-d90-b", 9.0, 9.0, ("door", "shutters", "shutters", "fine", "window"), "row-house", row=True, hood=True, cloth=MADDER, props=("bench",))
house("w112-d104-a", 11.2, 10.4, ("window", "fine", "fine", "door", "shutters", "lattice"), "row-house", row=True, hood=True, vent=True, props=("bench",))

# Shops, by trade (`shop` alone: any other).
for use, kinds, cloth, props in (
    ("shop", ("door", "shop:food"), INDIGO, ()),
    ("fishmongery", ("shop:fish", "door"), INDIGO, ("tubs",)),
    ("dyeing", ("door", "lattice"), INDIGO, ("dyer",)),
    ("weaving", ("shop:cloth", "door"), MADDER, ()),
    ("bentwood", ("door", "shop:tubs"), HEMP, ("tubs",)),
    ("lacquering", ("shop:black", "door"), (0.3, 0.05, 0.03), ()),
    ("swordPolishing", ("door", "shutters"), HEMP, ("water",)),
):
    house(use, 4.0, 7.6, kinds, "shop", use=use, cloth=cloth, props=props)

# The village and the larger grounds of a town.
add("farmhouse.w72-d42-a", "farmhouse", (7.2, 5.4, 4.2), partial(h.farmhouse, width=7.2, depth=4.2, seed=31))
add("farmhouse.w72-d42-b", "farmhouse", (7.2, 5.3, 4.2), partial(h.farmhouse, width=7.2, depth=4.2, seed=32, gabled=True, top=5.3, entry=-1))
add("farmhouse.w88-d46-a", "farmhouse", (8.8, 5.8, 4.6), partial(h.farmhouse, width=8.8, depth=4.6, seed=33, top=5.8, entry=-1))
add("farmhouse.w88-d46-b", "farmhouse", (8.8, 5.7, 4.6), partial(h.farmhouse, width=8.8, depth=4.6, seed=34, gabled=True, top=5.7))
add("headman-house.a", "headman-house", (11.5, 7.1, 6.7), partial(h.headman_house, width=11.5, depth=6.7, seed=35))
add("manor.a", "manor", (13, 7.5, 8), partial(h.manor, width=13, depth=8, seed=36))
add("shed.thatched", "farm-shed", (4.5, 3.9, 3.1), partial(h.shed, width=4.5, depth=3.1, seed=37))
add("shed.boarded", "farm-shed", (4.5, 3.1, 3.1), partial(h.shed, width=4.5, depth=3.1, seed=38, roof="boards"))
add("store.boarded", "farm-shed", (4.2, 4.7, 3.1), partial(h.board_store, width=4.2, depth=3.1, seed=39))
add("store.earthen", "town-shed", (4.4, 5, 4.2), partial(h.earthen_store, width=4.4, depth=4.2, seed=40))
add("store.earthen-long", "town-shed", (6.4, 5, 4.4), partial(h.earthen_store, width=6.4, depth=4.4, seed=41, white=False))
add("stable", "town-shed", (6, 3.5, 4.2), partial(h.stable, width=6, depth=4.2, seed=42))
add("lodgings", "town-shed", (7.4, 3.5, 4.2), partial(h.long_house, width=7.4, depth=4.2, seed=43))

# Long houses of tenants, three or four homes of 9 shaku by 2 ken in each.
for homes, width in ((3, 8.0), (4, 10.7)):
    for key, seed in (("a", 44), ("b", 46)):
        add(f"long-house.h{homes}-{key}", "long-house", (width, 3.6, 4.15),
            partial(h.tenement, width=width, depth=4.15, homes=homes, seed=seed + homes))

# Facilities at the sizes of src/city-editor/generators/japaneseFacilities.ts.
add("temple", "temple", (11.4, 9.5, 11.4), partial(halls.temple, width=11.4, depth=11.4, seed=51))
add("town-temple", "town-temple", (11.4, 9, 9.5), partial(halls.temple, width=11.4, depth=9.5, seed=52, roof="tiles", side_bays=3))
# The same halls under other roofs, so that a town's temples are not all alike.
add("temple.tiled", "temple", (11.4, 9.5, 11.4), partial(halls.temple, width=11.4, depth=11.4, seed=57, roof="tiles", bays=3, side_bays=3, canopy=False))
add("temple.thatched", "temple", (11.4, 9.5, 11.4), partial(halls.temple, width=11.4, depth=11.4, seed=58, roof="thatch", bays=5, side_bays=5, floor=0.7, head=3.5, pyramid=True, plain=True, canopy=False))
add("town-temple.bark", "town-temple", (11.4, 9, 9.5), partial(halls.temple, width=11.4, depth=9.5, seed=59, bays=3, side_bays=3, canopy=False))
add("town-temple.thatched", "town-temple", (11.4, 9, 9.5), partial(halls.temple, width=11.4, depth=9.5, seed=60, roof="thatch", bays=5, side_bays=3, floor=0.7, head=3.4, plain=True, canopy=False))
add("village-temple", "village-temple", (7.6, 7.3, 7.6),
    partial(halls.temple, width=7.6, depth=7.6, seed=53, roof="thatch", bays=3, side_bays=3, floor=0.7, head=3.15, pyramid=True, plain=True, canopy=False))
add("head-temple", "head-temple", (19, 14, 19),
    partial(halls.temple, width=19, depth=19, seed=54, roof="tiles", bays=7, side_bays=6, floor=1.3, head=5.3))
add("shrine", "shrine", (4.8, 6.2, 4.8), halls.shrine)
add("main-shrine", "main-shrine", (7.2, 7.8, 6.6), partial(halls.shrine, width=7.2, depth=6.6, seed=55, plan=halls.THREE_BAYS))
add("meeting-hall", "meeting-hall", (7.6, 6.8, 11.4), halls.meeting_hall)
add("inn", "inn", (7.6, 6, 13), halls.inn)
add("brewery", "brewery", (8, 6, 11), halls.brewery)
add("forge", "forge", (5.4, 4.8, 8), halls.forge)
add("tannery", "tannery", (6, 4.5, 9), halls.tannery)

# What stands in a precinct or a street.
add("worship-hall", "worship-hall", (9, 6.6, 5.4), partial(halls.temple, width=9, depth=5.4, seed=56, roof="bark", bays=3, side_bays=2, floor=0.6, head=3.2, plain=True))
add("torii", "torii", (5.2, 4.5, 0.4), halls.torii)
add("lantern", "lantern", (0.9, 1.9, 0.9), halls.lantern)
add("gate", "gate", (5.2, 4.8, 4.2), halls.gate)
add("belfry", "belfry", (4.3, 6.1, 4.3), halls.belfry)
add("pagoda.five", "pagoda", (8.1, 34.2, 8.1), partial(pagodas.pagoda, spec=pagodas.FIVE, seed=61))
add("pagoda.three", "pagoda", (6.6, 22, 6.6), partial(pagodas.pagoda, spec=pagodas.THREE, seed=62))
add("precinct-wall", "precinct-wall", (2, 2.3, 1.3), halls.precinct_wall)
add("shrine-fence", "shrine-fence", (2, 1.3, 0.2), halls.shrine_fence)
add("well", "well", (2.7, 3.1, 2.5), halls.well)

# The privies of yards and long houses, and a temple's (privies.py).
add("privy.boards", "privy", (1.2, 2.3, 1.45), partial(privies.closet, width=1.2, depth=1.45, seed=101))
add("privy.earthen", "privy", (1.9, 2.3, 1.5), partial(privies.closet, width=1.9, depth=1.5, stalls=2, seed=102, earth=True, urinal=True, fence=True))
add("privy.thatched", "privy", (1.85, 3, 1.7), partial(privies.closet, width=1.85, depth=1.7, stalls=2, seed=103, earth=True, thatch=True, urinal=True))
for stalls in (2, 3):
    add(f"shared-privy.s{stalls}", "shared-privy", (0.92 * stalls, 2.3, 1.25), partial(privies.closet, width=0.92 * stalls, depth=1.25, stalls=stalls, seed=103 + stalls, half_doors=True))
add("tosu", "tosu", (3.2, 3.9, 5.4), partial(privies.tosu, width=3.2, depth=5.4, bays=3, seed=108))
add("tosu.large", "tosu", (4.4, 4.2, 8.4), partial(privies.tosu, width=4.4, depth=8.4, bays=4, seed=109))

# By the streets (waysides.py): Inari's small shrine, and Jizo, bibbed from the Edo period on.
add("inari", "inari", (1.9, 2.45, 2), waysides.inari)
add("foxes", "foxes", (3, 1.4, 0.7), waysides.foxes)
for name, width, height, depth, build in (
    ("single", 0.7, 1.3, 0.6, waysides.jizo),
    ("six", 3.3, 1.17, 0.6, partial(waysides.jizo, count=6, seed=6)),
    ("hall", 1.5, 2.1, 1.2, waysides.jizo_hall),
):
    add(f"jizo.{name}", "jizo", (width, height, depth), build)
    add(f"jizo.{name}-bib", "jizo", (width, height, depth), partial(build, bib=True))

# The walls of a capital's blocks (enclosures.py), in runs of 6 m, and their gates.
for style, top, thick in (("earth", 3.15, 1.64), ("white", 3.5, 1.8), ("lined", 3.83, 2.0)):
    add(f"street-wall.{style}", "street-wall", (enclosures.RUN, top, thick), partial(enclosures.tsuiji, style=style))
    add(f"street-wall-corner.{style}", "street-wall-corner", (2 * enclosures.ARM, top, 2 * enclosures.ARM), partial(enclosures.tsuiji, style=style, corner=True))
add("plot-fence.earth", "plot-fence", (enclosures.RUN, 2, 0.84), enclosures.earth_fence)
add("plot-fence.boards", "plot-fence", (enclosures.RUN, 1.86, 0.22), enclosures.board_fence)
add("plot-fence.brush", "plot-fence", (enclosures.RUN, 1.5, 0.24), enclosures.brush_fence)
add("mansion-gate.yakui", "mansion-gate", (5.5, 5.1, 3), enclosures.physician_gate)
add("mansion-gate.muna", "mansion-gate", (3.6, 3.8, 1.6), enclosures.ridge_gate)
# The gate where a road leaves through a town's bank and moat.
add("kido", "town-gate", (2 * enclosures.KIDO_HALF, 3.56, 2.8), enclosures.wicket_gate)
add("mansion-hall", "mansion-hall", (17, 10.2, 11), partial(h.mansion_hall, width=17, depth=11, seed=44))

# The hedges round homesteads and the compounds of a lord's men (hedges.py): runs to be laid end to end, and their ends.
for style, spec in hedges.HEDGES.items():
    for key, length, seed in (("a", hedges.RUN, 91), ("b", hedges.RUN, 92), ("short", hedges.SHORT, 93)):
        add(f"hedge.{style}-{key}", "hedge", (length, spec["top"], 2 * spec["foot"]), partial(hedges.hedge, style=style, length=length, seed=seed))
    add(f"hedge-end.{style}", "hedge-end", (2 * spec["foot"], spec["top"], 2 * spec["foot"]), partial(hedges.hedge_end, style=style))

# What stands in the fields.
add("rice-rack", "rice-rack", (5, 1.42, 0.7), fields.rice_rack)
