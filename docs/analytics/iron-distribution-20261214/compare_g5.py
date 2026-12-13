"""I35 (g5, options R1 and R2) against I33 (x5), months 25-36, by map (iron-distribution.md §5 J-1.6 step 3). Per month:
ore smelted, ingots poured, ingots used by the smiths and taken in by trade, the smiths' Tools and Nails stops on
materials, Iron Ingot deals, the share of market-days with no Iron Ingot / Nails / Tools, the Tools made, the smelters'
crew share and the stock in the smelter markets against the rest.
Usage (repo root): python3 compare_g5.py <x5 raw dir> <g5 raw dir> <seed>...
"""
import collections
import json
import sys

old_dir, new_dir, seeds = sys.argv[1], sys.argv[2], sys.argv[3:]


def summary(path):
    rows = [json.loads(line) for line in open(path)][1:]
    late = [r for r in rows if r["month"] >= 25]
    n = len(late)
    s = collections.defaultdict(float)
    empty = collections.defaultdict(float)
    days = 0
    for r in late:
        days += r["days"]
        s["oreSmelted"] += sum(o.get("ore", 0) for o in r["smelterObs"] if "gate" in o) / n
        for k, v in r["flows"].items():
            g, d, c, m = k.split("|")
            if g == "Iron Ingot" and c in ("smelterSupply", "recipeInput", "importArrival"):
                s[c] += v / n
            if g == "Tools" and d == "source" and c == "burgCraft":
                s["toolsMade"] += v / n
        for m, p in r["production"].items():
            for row in p["rows"]:
                if row["good"] in ("Tools", "Nails") and "materials" in row["constraints"]:
                    s["materialStops"] += row["count"] / n
        for k, v in r["trade"].items():
            g, _, stage = k.split("|", 2)
            if g == "Iron Ingot" and stage == "deal":
                s["ingotDeals"] += v["n"] / n
                s["ingotDealUnits"] += v["units"] / n
        for k, v in r["emptyDays"].items():
            empty[k.split("|")[0]] += v
        smelter_markets = {str(x["market"]) for x in r["smelters"] if x.get("ironYr")}
        for m, v in r["markets"]["Iron Ingot"].items():
            s["stockSmelterMarkets" if m in smelter_markets else "stockOtherMarkets"] += v[0] / n
        crews = [(x["workers"], x["required"]) for x in r["smelters"] if x.get("ironYr")]
        s["smelterCrewShare"] += sum(w for w, _ in crews) / max(1e-9, sum(q for _, q in crews)) / n
    markets = len(late[0]["markets"]["Iron Ingot"])
    out = {k: round(v, 2) for k, v in s.items()}
    out["emptyShare"] = {g: round(v / (days * markets), 3) for g, v in empty.items()}
    return out


result = {}
for seed in seeds:
    result[seed] = {
        "x5": summary(f"{old_dir}/x5-{seed}.jsonl"),
        "g5": summary(f"{new_dir}/g5-{seed}.jsonl"),
    }
json.dump(result, sys.stdout, indent=1)
print()
