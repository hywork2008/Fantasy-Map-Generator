"""What holds the iron smelters under their deposits' capacity (iron-distribution.md §5 J-1.6 step 2).

Months FROM..TO (default 25..36) of worksSizeProbe.mts output. For each iron smelter (by deposit), the deposit's
iron ore a month (`ironYr`/12) is followed down to the ore it smelted: smelter stopped, site and technology factors
(water power x technology x tools investment x guild, capped at 1), crew, charcoal bound, market ore. The mines on
the same deposits: iron ore a month, extraction factor, ore supplied and gates.
With --no-water (runs after option W1a, §5 J-1.6 step 2), water power is no factor of the processing.
Usage (repo root): python3 size.py <raw dir> <prefix> <seed>... [--from 25 --to 36] [--no-water] > size-<prefix>.json
"""
import collections
import json
import sys

args = sys.argv[1:]
lo, hi = 25, 36
if "--from" in args:
    i = args.index("--from"); lo = int(args[i + 1]); del args[i:i + 2]
if "--to" in args:
    i = args.index("--to"); hi = int(args[i + 1]); del args[i:i + 2]
no_water = "--no-water" in args
if no_water:
    args.remove("--no-water")
raw, prefix, seeds = args[0], args[1], args[2:]
out = {}
for seed in seeds:
    rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")][1:]
    late = [r for r in rows if lo <= r["month"] <= hi]
    n = len(late)
    keys = ["deposit", "stopped", "site", "water", "crew", "charcoal", "ore", "smelted"]
    by_dep = collections.defaultdict(lambda: collections.defaultdict(float))
    meta = {}
    gates = collections.Counter()
    for r in late:
        static = {s["dep"]: s for s in r["smelters"]}
        obs = {o["dep"]: o for o in r["smelterObs"]}
        for dep, s in static.items():
            d = s["ironYr"] / 12
            row = by_dep[dep]
            meta[dep] = {"market": s["market"], "ironYr": s["ironYr"], "capYr": s["capYr"], "wp": s["wp"],
                         "fuel": s["fuel"], "tech": s["tech"], "inv": s["inv"], "guild": s["guild"]}
            row["deposit"] += d / n
            o = obs.get(dep)
            if not o or o.get("stop") or "gate" not in o:
                row["stopped"] += d / n
                gates[(o or {}).get("stop", "noObservation")] += 1
                continue
            nocrew = min(1, (1 if no_water else s["wp"]) * s["tech"] * (1 + 0.3 * s["inv"]) * s["guild"])
            crew = min(1, s["workers"] / s["required"]) if s["required"] else 1
            pf = o["pf"]
            row["site"] += d * (1 - nocrew) / n
            row["water"] += 0 if no_water else d * (1 - min(1, s["wp"])) / n
            row["crew"] += d * (nocrew - pf) / n
            cap = o["capT"]
            bound = min(cap, o["charT"])
            row["charcoal"] += (cap - bound) / n
            row["ore"] += (bound - o["ore"]) / n
            row["smelted"] += o["ore"] / n
            row["crewShare"] += crew / n
            row["pf"] += pf / n
            row["oreStock"] += o["oreStock"] / n
            gates[o["gate"]] += 1
    mines = collections.defaultdict(lambda: collections.defaultdict(float))
    mgates = collections.Counter()
    for r in late:
        static = {m["dep"]: m for m in r["mines"]}
        for o in r["mineObs"]:
            s = static.get(o["dep"])
            if not s:
                continue
            row = mines[o["dep"]]
            row["deposit"] += s["ironYr"] / 12 / n
            row["potential"] += s["ironYr"] / 12 * o["ef"] / n
            row["supplied"] += o.get("sup", 0) / n
            row["ef"] += o["ef"] / n
            for k, v in (o.get("f") or {}).items():
                row[f"f_{k}"] += v / n
            mgates[o.get("gate", o.get("stop", "none"))] += 1
            meta.setdefault(o["dep"], {})["mineMarket"] = o["m"]
            meta[o["dep"]]["richness"] = s["richness"]
            meta[o["dep"]]["depth"] = s["depth"]
    total = {k: round(sum(row[k] for row in by_dep.values()), 1) for k in keys}
    mtotal = {k: round(sum(row[k] for row in mines.values()), 1) for k in ["deposit", "potential", "supplied"]}
    deps = sorted(by_dep, key=lambda dep: -by_dep[dep]["deposit"])
    out[seed] = {
        "months": [lo, hi],
        "smelterTotal": total,
        "smelterGates": dict(gates),
        "mineTotal": mtotal,
        "mineGates": dict(mgates),
        "deposits": [
            {"dep": dep, **meta.get(dep, {}),
             "smelter": {k: round(v, 2) for k, v in by_dep[dep].items()},
             "mine": {k: round(v, 2) for k, v in mines.get(dep, {}).items()}}
            for dep in deps
        ],
    }
json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
print()
