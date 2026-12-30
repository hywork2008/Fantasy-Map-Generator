"""Closed cargo containers on the quay (MV families `container.barrel-closed`, `container.crate-closed`).

Designed from the record, not from any other MV model:
- Casks were the general shipping container of the period: wine, beer, herring, flour and nails all travelled in
  staved casks of standard sizes, headed up and hooped (see props.py; Kilby, "The Cooper and His Trade"). The
  quay cask here is a puncheon of the earlier model's size, 0.76 m across and 1.02 m high.
- Goods that would not go in a cask went in nailed board chests and crates, battened across the ends, with rope
  handles for the porters, marked with the merchant's mark.

Both keep the earlier models' sizes (crate 0.92 x 0.68 x 0.72 m).
"""

import props
from kit import box, finish, log
from masonry import sharp

MODEL_ID = "container.barrel-closed"
SEED = 72
LEVELS = ("low", "high")
AO_DISTANCE = 0.4

BOARD = {"rgb": (0.56, 0.44, 0.3), "vary": 0.12, "grime": 0.2, "freq": 8.0}
BATTEN = {"rgb": (0.44, 0.34, 0.23), "vary": 0.1, "grime": 0.2, "freq": 6.0}
ROPE = {"rgb": (0.62, 0.55, 0.42), "vary": 0.04, "grime": 0.0}
MARK = {"rgb": (0.12, 0.1, 0.08), "vary": 0.0, "grime": 0.0}
NAIL = {"rgb": (0.2, 0.19, 0.17), "vary": 0.05, "grime": 0.0}


def configure(model_id):
    global MODEL_ID, SEED
    MODEL_ID = model_id
    SEED = 72 if model_id.startswith("container.barrel") else 73


def crate(objects, high):
    add = objects.append
    w, d, h = 0.918, 0.678, 0.72  # a hair inside the earlier 0.92 x 0.68 m, which CE scales to the pile
    bw, bd = w / 2 - 0.037, d / 2 - 0.012  # battens and nail heads within the 0.92 m
    # The board box: sides of three boards each with their joints, the lid, battens across the ends and the lid.
    n = 3
    for k in range(n):
        y0, y1 = 0.02 + k * (h - 0.06) / n, 0.02 + (k + 1) * (h - 0.06) / n - (0.006 if high else 0.0)
        for s in (-1, 1):
            add(sharp(box(f"side{s}{k}", (-bw, y0, s * bd - 0.012), (bw, y1, s * bd + 0.012), BOARD)))
            add(sharp(box(f"end{s}{k}", (s * bw - 0.012, y0, -bd), (s * bw + 0.012, y1, bd), BOARD)))
    add(sharp(box("bottom", (-bw, 0.0, -bd), (bw, 0.03, bd), BOARD)))
    add(sharp(box("lid", (-bw - 0.012, h - 0.05, -bd - 0.012), (bw + 0.012, h - 0.025, bd + 0.012), BOARD)))
    for s in (-1, 1):
        for y0, y1 in ((0.0, 0.1), (h - 0.14, h - 0.04)):
            lo, hi = sorted((s * bw, s * (bw + 0.035)))
            add(sharp(box(f"end-batten{s}{y0:.1f}", (lo, y0, -bd), (hi, y1, bd), BATTEN)))
        for z0, z1 in ((-bd, -bd + 0.08), (bd - 0.08, bd)):
            lo, hi = sorted((s * bw, s * (bw + 0.035)))
            add(sharp(box(f"end-upright{s}{z0:+.1f}", (lo, 0.1, z0), (hi, h - 0.14, z1), BATTEN)))
        lo, hi = sorted((s * (w / 2 - 0.15), s * (w / 2 - 0.27)))
        add(sharp(box(f"lid-batten{s}", (lo, h - 0.025, -bd - 0.012), (hi, h, bd + 0.012), BATTEN)))
        # A rope handle through each end.
        add(sharp(log(f"handle{s}", (s * (w / 2 - 0.016), 0.5, -0.14), (s * (w / 2 - 0.016), 0.5, 0.14), 0.016, ROPE, 6)))
    if high:
        # The merchant's mark burnt into the side, nails in the battens.
        add(sharp(box("mark-stem", (-0.02, 0.22, bd + 0.012), (0.02, 0.5, bd + 0.014), MARK)))
        add(sharp(box("mark-arm", (-0.1, 0.42, bd + 0.012), (0.1, 0.45, bd + 0.014), MARK)))
        add(sharp(box("mark-foot", (-0.08, 0.22, bd + 0.012), (0.08, 0.25, bd + 0.014), MARK)))
        for s in (-1, 1):
            for z in (-0.2, 0.0, 0.2):
                lo, hi = sorted((s * (bw + 0.035), s * (bw + 0.037)))
                add(sharp(box(f"nail{s}{z:+.1f}", (lo, 0.05, z - 0.008), (hi, 0.066, z + 0.008), NAIL)))


def build(level="high"):
    high = level == "high"
    objects = []
    if MODEL_ID.startswith("container.barrel"):
        objects.extend(props.cask("puncheon", (0, 0, 0), "puncheon", high))
    else:
        crate(objects, high)
    finish(objects, max_edge=99, bevel_width=0.0)
    meta = {"id": MODEL_ID, "family": MODEL_ID, "seed": SEED, "level": level, "source": "assets-src/models/containers.py"}
    return objects, [], meta
