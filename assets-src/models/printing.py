"""Early printing workshop (MV family `medieval.early-printing-workshop`), the form of about 1500-1570.

Designed from the record, not from any other MV model:
- Jost Amman's woodcut "Der Buchdrucker" in the Book of Trades (Frankfurt 1568, verses by Hans Sachs): in the back,
  two compositors by the window pick letters from a double type case into a composing stick, the copy pinned up
  before them; in the middle the pressmen at the press, one beating ink onto the forme with the ink balls; printed and
  white sheets piled in front (British Museum and Wellcome Collection catalogue entries).
- The common press of the hand-press period (as Moxon set it down in 1683, unchanged in its parts): two upright
  cheeks joined by the head and the winter, the cap on top; the screw turned by the bar presses the platen; the
  carriage runs on rails out from under the platen, carrying the coffin with the forme, the tympan and frisket hinged
  at its outer end, wound in and out by the rounce. Printed sheets were hung on lines overhead to dry.

A one-room framed workshop under a tiled roof, its windows open to give the compositors light. The door is on the
street (+z) at x = 0, 1.4 m clear (populationFacilityRequests.ts); the plan is the earlier model's Low.
"""

import math

import props
from burgage import BOARD, DARK_OAK, OAK, PLINTH, roof
from frame import framed_wall
from kit import box, cylinder, finish, log, prism_z, slab
from masonry import sharp

MODEL_ID = "early-printing-workshop"
SEED = 38
LEVELS = ("low", "high")
AO_DISTANCE = 1.2

PAPER = {"rgb": (0.9, 0.87, 0.78), "vary": 0.04, "grime": 0.0, "ao": 0.6}
PRINTED = {"rgb": (0.82, 0.79, 0.71), "vary": 0.06, "grime": 0.0, "freq": 30.0, "ao": 0.6}
INK = {"rgb": (0.08, 0.08, 0.08), "vary": 0.0, "grime": 0.0}
TYPE = {"rgb": (0.42, 0.42, 0.4), "vary": 0.1, "grime": 0.0, "freq": 40.0}
LEATHER = {"rgb": (0.36, 0.24, 0.15), "vary": 0.08, "grime": 0.0}
IRON = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}
FLOOR = {"rgb": (0.5, 0.42, 0.32), "vary": 0.12, "grime": 0.0, "freq": 4.0}
CORD = {"rgb": (0.62, 0.55, 0.42), "vary": 0.04, "grime": 0.0}

X0, X1, ZB, ZF = -4.0, 4.0, -3.5, 1.5
SILL, EAVE, RIDGE = 0.3, 3.2, 5.6


def press(objects, high, x, z):
    """The common press, its carriage running out toward +x."""
    add = objects.append
    for dz in (-0.45, 0.45):
        add(box(f"cheek{dz:+.1f}", (x - 0.13, SILL, z + dz - 0.12), (x + 0.13, SILL + 2.05, z + dz + 0.12), OAK))
        add(box(f"foot{dz:+.1f}", (x - 0.55, SILL, z + dz - 0.13), (x + 0.55, SILL + 0.16, z + dz + 0.13), OAK))
    add(box("cap", (x - 0.18, SILL + 2.05, z - 0.62), (x + 0.18, SILL + 2.2, z + 0.62), OAK))
    add(box("head", (x - 0.15, SILL + 1.6, z - 0.57), (x + 0.15, SILL + 1.85, z + 0.57), OAK))
    add(box("winter", (x - 0.15, SILL + 0.55, z - 0.57), (x + 0.15, SILL + 0.75, z + 0.57), OAK))
    # The screw and hose under the head, the bar, the platen.
    add(sharp(cylinder("screw", (x, SILL + 1.2, z), 0.06, 0.4, IRON, segments=10 if high else 6)))
    add(box("hose", (x - 0.12, SILL + 1.08, z - 0.12), (x + 0.12, SILL + 1.2, z + 0.12), OAK))
    add(box("platen", (x - 0.25, SILL + 1.02, z - 0.32), (x + 0.25, SILL + 1.08, z + 0.32), OAK))
    add(sharp(log("bar", (x, SILL + 1.35, z), (x - 0.15, SILL + 1.35, z + 0.75), 0.022, IRON, 6)))
    add(sharp(log("bar-handle", (x - 0.15, SILL + 1.35, z + 0.75), (x - 0.15, SILL + 1.35, z + 0.95), 0.03, OAK, 6)))
    # The carriage: rails on legs out to +x, the coffin with the forme, the tympan and frisket raised at the end.
    for dz in (-0.3, 0.3):
        add(box(f"rail{dz:+.1f}", (x - 0.6, SILL + 0.75, z + dz - 0.05), (x + 1.7, SILL + 0.83, z + dz + 0.05), OAK))
    for xx in (x + 0.9, x + 1.62):
        for dz in (-0.3, 0.3):
            add(sharp(box(f"rail-leg{xx:+.1f}{dz:+.1f}", (xx - 0.04, SILL, z + dz - 0.04), (xx + 0.04, SILL + 0.75, z + dz + 0.04), OAK)))
    add(box("coffin", (x - 0.25, SILL + 0.83, z - 0.36), (x + 0.55, SILL + 0.95, z + 0.36), OAK))
    add(box("forme", (x - 0.18, SILL + 0.95, z - 0.27), (x + 0.48, SILL + 0.98, z + 0.27), TYPE))
    tx = x + 0.55
    add(slab("tympan", [(tx, SILL + 0.97, z - 0.33), (tx, SILL + 0.97, z + 0.33), (tx + 0.25, SILL + 1.65, z + 0.33),
                        (tx + 0.25, SILL + 1.65, z - 0.33)], 0.02, PAPER))
    add(slab("frisket", [(tx + 0.25, SILL + 1.65, z - 0.33), (tx + 0.25, SILL + 1.65, z + 0.33), (tx + 0.55, SILL + 2.1, z + 0.33),
                         (tx + 0.55, SILL + 2.1, z - 0.33)], 0.015, OAK))
    add(sharp(log("rounce", (x + 0.3, SILL + 0.79, z + 0.36), (x + 0.3, SILL + 0.79, z + 0.6), 0.025, IRON, 6)))
    add(sharp(log("rounce-handle", (x + 0.3, SILL + 0.79, z + 0.6), (x + 0.3, SILL + 0.55, z + 0.62), 0.025, OAK, 6)))


def ink_block(objects, high, x, z):
    add = objects.append
    add(box("ink-block", (x - 0.3, SILL, z - 0.3), (x + 0.3, SILL + 0.85, z + 0.3), OAK))
    add(sharp(box("ink-slab", (x - 0.27, SILL + 0.85, z - 0.27), (x + 0.27, SILL + 0.87, z + 0.27), INK)))
    for k, dz in enumerate((-0.12, 0.14)):
        add(sharp(cylinder(f"ink-ball{k}", (x + 0.05, SILL + 0.87, z + dz), 0.1, 0.09, LEATHER, segments=10 if high else 6)))
        add(sharp(log(f"ink-ball-handle{k}", (x + 0.05, SILL + 0.96, z + dz), (x + 0.05, SILL + 1.18, z + dz), 0.025, OAK, 6)))


def type_frame(objects, high, x, z, name):
    """A compositor's frame: the upper and lower cases sloped toward him, the copy pinned up, a stool."""
    add = objects.append
    for dx in (-0.45, 0.45):
        add(sharp(box(f"{name}-leg{dx:+.1f}", (x + dx - 0.04, SILL, z - 0.3), (x + dx + 0.04, SILL + 1.0, z + 0.3), OAK)))
    for k, (y0, y1, z0, z1) in enumerate(((1.0, 1.15, 0.3, -0.05), (1.15, 1.4, -0.05, -0.35))):
        add(slab(f"{name}-case{k}", [(x - 0.5, SILL + y0, z + z0), (x + 0.5, SILL + y0, z + z0), (x + 0.5, SILL + y1, z + z1),
                                     (x - 0.5, SILL + y1, z + z1)], 0.05, OAK))
        if high:
            n = 8
            for i in range(1, n):
                u = x - 0.5 + i / n
                add(sharp(log(f"{name}-box{k}{i}", (u, SILL + y0 + 0.02, z + z0), (u, SILL + y1 + 0.02, z + z1), 0.006, DARK_OAK, 4)))
    add(sharp(box(f"{name}-copy", (x - 0.15, SILL + 1.45, z - 0.38), (x + 0.15, SILL + 1.85, z - 0.36), PRINTED)))
    add(sharp(cylinder(f"{name}-stool", (x, SILL + 0.55, z + 0.65), 0.17, 0.05, OAK, segments=8)))
    for a in (0.3, 2.4, 4.5):
        add(sharp(log(f"{name}-stool-leg{a}", (x + math.cos(a) * 0.1, SILL + 0.55, z + 0.65 + math.sin(a) * 0.1),
                      (x + math.cos(a) * 0.17, SILL, z + 0.65 + math.sin(a) * 0.17), 0.02, OAK, 5)))


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    add(box("plinth", (X0, 0, ZB), (X1, SILL, ZF), PLINTH))
    add(box("floor", (X0 + 0.15, SILL, ZB + 0.15), (X1 - 0.15, SILL + 0.02, ZF - 0.15), FLOOR))
    door = (-0.75, 0.75, SILL, 2.45, True)
    front_windows = [(-3.4, -1.6, 1.0, 2.4, True), (1.6, 3.4, 1.0, 2.4, True)]
    framed_wall("front", "x", X0, X1, ZF, 1, SILL, EAVE, [door] + front_windows, objects, high)
    framed_wall("back", "x", X0, X1, ZB, -1, SILL, EAVE, [(-3.0, -1.2, 1.1, 2.3, True)], objects, high)
    framed_wall("west", "z", ZB, ZF, X0, -1, SILL, EAVE, [(-2.5, -0.7, 1.0, 2.4, True)], objects, high)
    framed_wall("east", "z", ZB, ZF, X1, 1, SILL, EAVE, [(-2.5, -0.7, 1.1, 2.3, True)], objects, high)
    zr = (ZB + ZF) / 2
    for x, out in ((X0, -1), (X1, 1)):
        x0, x1 = sorted((x, x - out * 0.16))
        add(prism_z(f"gable{out}", [(ZB, EAVE), (ZF, EAVE), (zr, RIDGE)], x0, x1, {"rgb": (0.85, 0.8, 0.69), "vary": 0.07,
                                                                                   "grime": 0.45, "streak": 0.15, "freq": 3.0}))
        g0, g1 = sorted((x - out * 0.08, x + out * 0.03))
        add(sharp(box(f"gable-tie{out}", (g0, EAVE - 0.05, ZB), (g1, EAVE + 0.15, ZF), OAK)))
        add(sharp(box(f"gable-post{out}", (g0, EAVE + 0.15, zr - 0.08), (g1, RIDGE - 0.1, zr + 0.08), OAK)))
    roof("shop", "x", X0, X1, ZB, ZF, EAVE, RIDGE, 0.312, 0.3, objects, high)
    # The door swung in against the wall; the step.
    add(box("door-leaf", (0.77, SILL, ZF - 1.0), (0.83, 2.4, ZF - 0.18), DARK_OAK))
    add(box("step", (-0.85, 0, ZF), (0.85, SILL, ZF + 0.25), PLINTH))
    # Inside: the press in the middle, the ink block, two frames by the back and west windows, the bank of paper.
    press(objects, high, -0.7, -1.4)
    ink_block(objects, high, 1.6, -1.9)
    type_frame(objects, high, -2.1, -2.6, "frame-a")
    type_frame(objects, high, -3.35, -0.9, "frame-b")
    add(box("bank", (2.2, SILL + 0.8, -3.25), (3.75, SILL + 0.88, -2.2), OAK))
    for xx in (2.3, 3.65):
        for zz in (-3.15, -2.3):
            add(sharp(box(f"bank-leg{xx}{zz}", (xx - 0.04, SILL, zz - 0.04), (xx + 0.04, SILL + 0.8, zz + 0.04), OAK)))
    for k in range(3):
        add(box(f"white-paper{k}", (2.35 + k * 0.45, SILL + 0.88, -3.1), (2.75 + k * 0.45, SILL + 0.88 + 0.1 + 0.05 * k, -2.4), PAPER))
    add(box("printed-heap", (2.4, SILL, -0.5), (3.2, SILL + 0.35, 0.1), PRINTED))
    objects.extend(props.cask("ink-keg", (3.5, SILL, 0.6), "firkin", high))
    # Drying lines overhead with hung sheets.
    for k, z in enumerate((-0.6, 0.2)):
        add(sharp(log(f"drying-line{k}", (X0 + 0.2, 2.75, z), (X1 - 0.2, 2.75, z), 0.008, CORD, 4)))
        for i in range(8 if high else 4):
            xx = -3.3 + i * (0.9 if high else 1.8)
            add(sharp(slab(f"sheet{k}{i}", [(xx, 2.75, z), (xx + 0.5, 2.75, z), (xx + 0.5, 2.4, z + 0.01), (xx, 2.4, z + 0.01)], 0.004, PRINTED)))
    finish(objects, max_edge=1.2 if high else 99, bevel_width=0.015 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/printing.py"}
    return objects, [], meta
