"""I33 against I32 (iron-distribution.md §5 J-1.6 step 2): options W1a (no water-power cut, foot-blown hearth crews),
L2a (Charcoal journeys up to half a day, the furnaces' Wood bids) and the monthly crew review of the mines and
smelters. Months 25-36 unless given, both runs on worksSizeProbe.mts.
Per map and run: iron ore smelted and ingots poured (t/month); the iron smelters' crew share (workers / required) and,
from x5, their real crew (people, hearth count); the iron mines' ore supplied (t/month) and crew share; the smelters'
months of ingot demand; Tools the smiths made and bought through the
smiths' buyers, farms and towns (sets/month); Charcoal and Wood deals between
markets (count, units/month, longest km), and the Wood the furnaces bid for (units asked, affordable, by market).
Usage (repo root): python3 compare_x5.py <raw dir> <base prefix> <run prefix> <seed>... > compare-x5.json
"""
import collections
import json
import sys

raw, base, run, *seeds = sys.argv[1:]


def summary(prefix, seed):
    rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")][1:]
    late = [r for r in rows if 25 <= r["month"] <= 36]
    n = len(late)
    out = collections.defaultdict(float)
    deals = collections.defaultdict(lambda: [0, 0.0, 0])
    wood_bids = collections.defaultdict(lambda: [0.0, 0.0])
    for r in late:
        out["oreSmelted"] += sum(r["smelted"].values()) / n
        out["ingotsPoured"] += sum(r["poured"].values()) / n
        sm = r["smelters"]
        req = sum(s["required"] for s in sm)
        out["smelterCrewShare"] += (sum(min(s["workers"], s["required"]) for s in sm) / req if req else 0) / n
        out["smelterCrewPeople"] += sum(s.get("crewPeople", 0) for s in sm) / n
        out["smelterStockMonths"] += (sum(min(24, s["stockMonths"]) for s in sm) / len(sm) if sm else 0) / n
        mo = r["mineObs"]
        out["mineOreSupplied"] += sum(o.get("sup", 0) for o in mo) / n
        mreq = sum(o["required"] for o in mo)
        out["mineCrewShare"] += (sum(min(o["workers"], o["required"]) for o in mo) / mreq if mreq else 0) / n
        for k, v in r["flows"].items():
            if k.startswith("Tools|source|burgCraft|"):
                out["toolsMade"] += v / n
        for k, v in r["trade"].items():
            good, pair, stage = k.split("|", 2)
            if good in ("Charcoal", "Wood") and stage == "deal":
                d = deals[good]
                d[0] += v["n"]
                d[1] += v["units"] / n
                d[2] = max(d[2], v["km"])
        for m, (asked, affordable) in (r.get("woodBids") or {}).items():
            wood_bids[m][0] += asked / n
            wood_bids[m][1] += affordable / n
    farm = farm_bought(late)
    return {
        **{k: round(v, 2) for k, v in out.items()},
        "ironwareToolsBought": farm,
        "deals": {g: {"n": d[0], "unitsPerMonth": round(d[1], 1), "maxKm": d[2]} for g, d in deals.items()},
        "woodBids": {m: [round(a, 1), round(b, 1)] for m, (a, b) in sorted(wood_bids.items(), key=lambda x: -x[1][0])},
    }


def farm_bought(late):
    """Tools sets a month bought through the smiths' buyers (toolBuys 'ironware', by market [requested, bought, cost,
    budget]): the farms' buys since option P1 with the towns'."""
    total = 0.0
    for r in late:
        for market_row in ((r.get("toolBuys") or {}).get("ironware") or {}).values():
            total += market_row[1] / len(late)
    return round(total, 2)


out = {seed: {base: summary(base, seed), run: summary(run, seed)} for seed in seeds}
json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
print()
