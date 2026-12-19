"""Splits what holds a furnace under its capacity between ore and fuel (iron-distribution.md §5 J-1.6 step 2). A
furnace coals Wood only for the ore its market holds (`ensureCharcoalReserve()`: half the ore stock), so its charcoal
bound falls with the ore: the ore bound is half the market's ore stock before the draw, and only the part of the
capacity below that and above the charcoal bound is held by fuel. Months 25-36, iron smelters, ore t/month, by map
and by deposit (the five largest).
Usage (repo root): python3 fuel_ore.py <raw dir> <prefix> <seed>...
"""
import collections
import json
import sys

raw, prefix, seeds = sys.argv[1], sys.argv[2], sys.argv[3:]
out = {}
for seed in seeds:
    rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")][1:]
    late = [r for r in rows if r["month"] >= 25]
    n = len(late)
    by = collections.defaultdict(lambda: collections.defaultdict(float))
    for r in late:
        static = {s["dep"]: s for s in r["smelters"]}
        for o in r["smelterObs"]:
            if "gate" not in o or o.get("stop"):
                continue
            cap, char, ore_bound = o["capT"], o["charT"], 0.5 * o["oreStock"]
            row = by[o["dep"]]
            row["cap"] += cap / n
            row["oreHeld"] += max(0, cap - min(cap, ore_bound)) / n
            row["fuelHeld"] += max(0, min(cap, ore_bound) - char) / n
            row["smelted"] += o["ore"] / n
            row["market"] = o["m"]
            row["ironYr"] = static.get(o["dep"], {}).get("ironYr", 0)
    total = {k: round(sum(v[k] for v in by.values()), 1) for k in ("cap", "oreHeld", "fuelHeld", "smelted")}
    top = sorted(by.items(), key=lambda kv: -kv[1]["ironYr"])[:5]
    out[seed] = {"total": total, "largest": {dep: {k: round(v, 1) for k, v in row.items()} for dep, row in top}}
json.dump(out, sys.stdout, indent=1)
print()
