"""Churchyard cross (MV family `medieval.churchyard-cross`), the late medieval form.

Designed from the record, not from any other MV model:
- The commonest standing cross of medieval England is the stepped cross: a shaft in a socket stone raised on steps,
  current from the 11th-12th centuries to the Reformation, the more elaborate ones of the 15th (Historic England,
  "Reasons for designation", e.g. list entry 1018295).
- Steps: octagonal, two steps 2.2 m across at Dudleston (1015297); three steps at list entry 1016314.
- Socket stone: square at the base and brought through chamfered corners to an octagon, 0.83 m square and 0.7 m high
  at 1016337, 1 m square and 0.78 m high at Evercreech (1016232, 15th century).
- Shaft: square at the foot with corner stops, then a tapering octagon; 0.35 m square at the foot at 1017195.
- Head: lost at most sites; from the surviving ones, a cross on a moulded knop. The lobed arm ends are the general
  late medieval form, not a particular cross.

The model keeps CE's contract (civicFurniture.ts): 2.4 m across, standing free in the churchyard.
"""

from kit import finish
from masonry import chamfered_square, ngon, ring_step, sharp, stack, stone_cross

MODEL_ID = "churchyard-cross"
SEED = 60
LEVELS = ("low", "high")
AO_DISTANCE = 0.8

STEP = {"rgb": (0.6, 0.57, 0.49), "vary": 0.16, "grime": 0.45, "streak": 0.15, "freq": 6.0}
STONE = {"rgb": (0.66, 0.62, 0.53), "vary": 0.12, "grime": 0.0, "streak": 0.3, "freq": 5.0}
CORE = {"rgb": (0.42, 0.39, 0.33), "vary": 0.1, "grime": 0.3, "freq": 6.0}

WIDTHS = (2.4, 1.86, 1.34)
RISE = 0.24
SOCKET_H, SHAFT_H = 0.58, 2.5


def build(level="high"):
    high = level == "high"
    objects = []
    add = objects.append
    y = 0.0
    for i, w in enumerate(WIDTHS):
        if high:
            ring_step(f"step{i}", w, w - 0.62, y, y + RISE, STEP, objects)
            add(sharp(stack(f"step-core{i}", [(y, ngon(w - 0.03)), (y + RISE - 0.012, ngon(w - 0.03))], CORE)))
        else:
            add(sharp(stack(f"step{i}", [(y, ngon(w)), (y + RISE, ngon(w))], STEP)))
        y += RISE
    # The socket stone: square below, broached to an octagon above, weathered in at the top.
    add(stack("socket", [(y, chamfered_square(0.84, 0.02)), (y + 0.26, chamfered_square(0.84, 0.02)),
                         (y + 0.42, chamfered_square(0.82, 0.235)), (y + SOCKET_H - 0.07, chamfered_square(0.82, 0.235)),
                         (y + SOCKET_H, chamfered_square(0.68, 0.2))], STONE))
    y += SOCKET_H
    # The shaft: a square foot with stops, then a tapering octagon.
    foot, top = 0.34, 0.2
    add(stack("shaft", [(y, chamfered_square(foot, 0.01)), (y + 0.2, chamfered_square(foot, 0.01)),
                        (y + 0.38, chamfered_square(foot - 0.02, (foot - 0.02) * 0.29)),
                        (y + SHAFT_H, chamfered_square(top, top * 0.29))], STONE))
    y += SHAFT_H
    # The knop: a hollow, a roll and a weathered top.
    add(stack("knop", [(y - 0.02, chamfered_square(0.22, 0.065)), (y + 0.07, chamfered_square(0.4, 0.117)),
                       (y + 0.15, chamfered_square(0.4, 0.117)), (y + 0.24, chamfered_square(0.2, 0.058))], STONE))
    y += 0.22
    stone_cross("head", y, 0.98, 0.74, 0.15, STONE, objects, high)
    finish(objects, max_edge=0.45 if high else 1.2, bevel_width=0.012 if high else 0.0)
    meta = {"id": MODEL_ID, "family": f"medieval.{MODEL_ID}", "seed": SEED, "level": level,
            "source": "assets-src/models/churchyard_cross.py"}
    return objects, [], meta
