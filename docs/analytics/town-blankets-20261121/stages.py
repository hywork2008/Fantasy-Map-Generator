"""Wool trade stages between markets, months 25-30, before/after (wool-dealers-20261119/stages.mts output).

    python3 docs/analytics/town-blankets-20261121/stages.py
"""
import json
import os
from collections import Counter

R = "docs/analytics/raw/town-blankets-20261121"
for name in ("stages-2103.json", "after-stages-2103.json"):
    path = f"{R}/{name}"
    if not os.path.exists(path):
        continue
    d = json.load(open(path))
    print("==", name)
    tot = Counter()
    units = Counter()
    for row in d["rows"]:
        if row["month"] < 25:
            continue
        for key, v in row["stages"].items():
            if key.startswith("Wool|"):
                tot[key] += v["n"]
                units[key] += v["units"]
    for key, n in tot.most_common():
        print(f"  {key:40s} {n:6d} {units[key]:8.1f}")
    print("  legs by stage", Counter(v["stage"] for v in d["woolLegs"].values()))
