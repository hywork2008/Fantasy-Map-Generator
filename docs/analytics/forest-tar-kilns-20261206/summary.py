"""Summarise flows.mts outputs side by side: 12-month totals of each good's flows, and the Tar market rows.

    python3 docs/analytics/forest-tar-kilns-20261206/summary.py flows-off.json flows-on.json
"""
import json
import sys
from collections import defaultdict

runs = [(path, json.load(open(path))) for path in sys.argv[1:]]
labels = [path.rsplit("/", 1)[-1].removesuffix(".json") for path, _ in runs]


def totals(data):
    out = defaultdict(float)
    for month in data["months"]:
        for key, units in month["flows"].items():
            out[key] += units
    return out


all_totals = [totals(data) for _, data in runs]
keys = sorted(set().union(*all_totals))
print("| flow | " + " | ".join(labels) + " |")
print("| --- |" + " ---: |" * len(labels))
for key in keys:
    print(f"| {key} | " + " | ".join(f"{t.get(key, 0):.2f}" for t in all_totals) + " |")

print()
print("Tar by month (all markets): stock / mean price / kiln lots / kiln capacity")
for label, (_, data) in zip(labels, runs):
    print(f"## {label}")
    for month in data["months"]:
        rows = month["markets"]
        stock = sum(r["tarStock"] for r in rows)
        price = sum(r["tarPrice"] for r in rows) / max(1, len(rows))
        lots = sum(r["kilnLots"] for r in rows)
        cap = sum(r["kilnCapacity"] for r in rows)
        made = month["flows"].get("Tar:source:burgCraft", 0)
        ropes = month["flows"].get("Ropes:source:burgCraft", 0)
        print(
            f"m{month['month']:>2}: stock {stock:7.2f}  price {price:5.2f}  kiln {lots:6.2f}  "
            f"town tar {made:6.2f}  ropes {ropes:6.2f}  cap {cap:10.1f}"
        )
