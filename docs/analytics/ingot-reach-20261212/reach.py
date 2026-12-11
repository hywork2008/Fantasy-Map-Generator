"""§24.6 and §25.15 of docs/plan/iron-supply.md: for Iron Ingot and Nails, the markets often empty (from month 4 on) and, for
each, the markets that offered it some (trade pairs), with the straight km between the centre towns, the route km
and days, the gate where most of the pair's tries stopped, and the deals' units. For the tries the exporter's flow
budget stopped (belowFlowBudget), the side that was smallest and the mean exporter stock over its reserve
(available), importer reserve over its stock (needed) and export budget, in units.
Usage: python3 reach.py <reachProbe output dir> > reach.json
"""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

FIRST_MONTH = 4
SHORT_SHARE = 0.3
ENDS = ("shipmentRule", "orgReach", "noHouse", "noRoute", "unprofitable", "belowFlowBudget", "noCapital",
        "noTransport", "noBuyerCash", "routeNotViable", "quoteUnprofitable", "deal")


def summarize(path):
    lines = [json.loads(line) for line in open(path)]
    header, months = lines[0], [m for m in lines[1:] if m["month"] >= FIRST_MONTH]
    info = {m["i"]: m for m in header["markets"]}
    days = sum(m["days"] for m in months)
    out = {"months": f"{FIRST_MONTH}-{months[-1]['month']}"}
    for good in ("Iron Ingot", "Nails"):
        empty = Counter()
        for m in months:
            for key, n in m["emptyDays"].items():
                name, market = key.split("|")
                if name == good:
                    empty[int(market)] += n
        pairs = defaultdict(lambda: {"stages": Counter(), "units": 0.0, "km": 0, "days": 0, "binding": Counter(),
                                     "flow": Counter()})
        for m in months:
            for key, row in m["trade"].items():
                name, pair, stage = key.split("|")
                if name != good:
                    continue
                p = pairs[pair]
                p["stages"][stage] += row["n"]
                if stage.split(":")[0] in ENDS and row["km"]:
                    p["km"], p["days"] = row["km"], row["days"]
                if stage == "deal":
                    p["units"] += row["units"]
                if stage == "belowFlowBudget":
                    p["binding"].update(row.get("binding", {}))
                    for k in ("available", "needed", "exportBudget"):
                        p["flow"][k] += row.get(k, 0)
        short = []
        for market, n in sorted(empty.items(), key=lambda kv: -kv[1]):
            if n < SHORT_SHARE * days:
                continue
            offers = []
            for pair, p in pairs.items():
                exporter, importer = map(int, pair.split(">"))
                if importer != market:
                    continue
                ends = Counter({s: c for s, c in p["stages"].items() if s.split(":")[0] in ENDS and s != "deal"})
                a, b = sorted((exporter, importer))
                offers.append({
                    "from": exporter,
                    "fromIron": info.get(exporter, {}).get("iron"),
                    "straightKm": header["straightKm"].get(f"{a}>{b}"),
                    "routeKm": p["km"],
                    "days": p["days"],
                    "tries": p["stages"]["pair"],
                    "stoppedMostly": ends.most_common(1)[0][0] if ends else None,
                    "deals": p["stages"]["deal"],
                    "dealUnitsPerMonth": round(p["units"] / len(months), 2),
                    **({"flowBudget": {
                        "binding": dict(p["binding"]),
                        **{k: round(v / p["stages"]["belowFlowBudget"], 2) for k, v in p["flow"].items()},
                    }} if p["stages"]["belowFlowBudget"] else {}),
                })
            offers.sort(key=lambda o: o["straightKm"] or 0)
            short.append({
                "market": market,
                "burg": info.get(market, {}).get("burg"),
                "iron": info.get(market, {}).get("iron"),
                "emptyShare": round(n / days, 2),
                "offers": offers,
            })
        out[good] = short
    return out


raw = Path(sys.argv[1])
print(json.dumps({p.stem[2:]: summarize(p) for p in sorted(raw.glob("r-*.jsonl"))}, ensure_ascii=False, indent=1))
