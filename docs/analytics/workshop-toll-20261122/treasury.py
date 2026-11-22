# -*- coding: utf-8 -*-
"""Year-3 town treasury flows by simulation step, world totals (bands.mts output).

    python3 docs/analytics/workshop-toll-20261122/treasury.py before.json after.json
"""
import json
import sys
from collections import defaultdict

runs = []
for path in sys.argv[1:]:
    s = json.load(open(path))["snaps"]
    t = defaultdict(float)
    for x in s[24:36]:
        for st, row in x["steps"].items():
            for k, v in row.items():
                if k.startswith("t:m"):
                    t[st] += v
    tre = [round(sum(b["treasury"] for b in s[m - 1]["burgs"])) for m in (12, 24, 36)]
    runs.append((path, t, tre))
steps = sorted({k for _, t, _ in runs for k in t}, key=lambda k: -abs(runs[-1][1].get(k, 0)))
for k in steps:
    vals = [t.get(k, 0) for _, t, _ in runs]
    if max(abs(v) for v in vals) > 1000:
        print(f"{k:40s}" + "".join(f"{v:12.0f}" for v in vals))
print("treasury 12/24/36", [tre for _, _, tre in runs])
