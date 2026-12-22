"""Summarise gapProbe.mts output (docs/analytics/ingot-gap-20261220.md).

Usage: python3 summarize.py <raw dir> <prefix> <first month> <last month> <seed>... > summary.json
For each map, over the months given: the iron goods' town floors and what was left, in Iron Ingot (lots x ingot per
lot), split by markets with and without iron works and by short markets (Iron Ingot empty on >= 30% of the days);
each market's row; and for the short markets the gates their Iron Ingot pairs reached, summed over exporters.
"""

import json
import sys
from collections import defaultdict

raw, prefix, first, last = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
seeds = sys.argv[5:]
SHORT = 0.3


def r(v, d=2):
    return round(v, d)


out = {}
for seed in seeds:
    lines = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")]
    head, months = lines[0], [m for m in lines[1:] if first <= m["month"] <= last]
    n = len(months)
    per_lot = head["ingotPerLot"]
    info = {m["i"]: m for m in head["markets"]}
    days = sum(m["days"] for m in months)
    mk = defaultdict(lambda: defaultdict(float))
    gates = defaultdict(lambda: defaultdict(float))
    for m in months:
        for k, v in m["emptyDays"].items():
            mk[int(k)]["empty"] += v
        for k, (stock, ratio) in m["markets"].items():
            mk[int(k)]["stock"] += stock / n
            mk[int(k)]["price"] += ratio / n
        for k, v in m["smelted"].items():
            mk[int(k)]["smelted"] += v / n
        for k, (a, b) in m["deals"].get("Iron Ingot", {}).items():
            mk[int(k)]["in"] += a / n
            mk[int(k)]["out"] += b / n
        for name, rows in m["deals"].items():
            if name == "Iron Ingot":
                continue
            for k, (a, b) in rows.items():
                mk[int(k)]["waresInIngot"] += a * per_lot.get(name, 0) / n
        for key, row in m["smith"].items():
            market, name = key.split("|")
            ing = per_lot.get(name, 0)
            mk[int(market)]["need"] += row["start"] * ing / n
            mk[int(market)]["left"] += row["left"] * ing / n
            mk[int(market)][f"left:{name}"] += row["left"] / n
            mk[int(market)][f"start:{name}"] += row["start"] / n
        for key, row in m["gates"].items():
            pair, stage = key.split("|")
            exporter, importer = (int(x) for x in pair.split(">"))
            g = gates[importer]
            g[stage] += row["n"] / n
            if stage == "deal":
                g["dealUnits"] += row["units"] / n
            if stage.startswith("unprofitable") and row.get("costs"):
                for i, label in enumerate(["exporterPrice", "importerPrice", "transport", "portStorage", "tax"]):
                    g[f"cost:{label}"] += row["costs"][i]
                g["cost:n"] += row["n"]
            if stage == "candidate" or stage == "deal":
                g["minDays"] = min(g.get("minDays", 1e9), row["days"]) if row["days"] else g.get("minDays", 1e9)
    rows = []
    for i, row in sorted(mk.items()):
        meta = info.get(i, {})
        rows.append(
            {
                "i": i,
                "iron": meta.get("iron", False),
                "townPop": meta.get("townPop", 0),
                "emptyShare": r(row["empty"] / days, 3),
                "stock": r(row["stock"]),
                "price": r(row["price"], 3),
                "smelted": r(row["smelted"]),
                "in": r(row["in"]),
                "out": r(row["out"]),
                "waresInIngot": r(row["waresInIngot"]),
                "need": r(row["need"]),
                "left": r(row["left"]),
                "leftShoes": r(row["left:Horseshoes"]),
                "startShoes": r(row["start:Horseshoes"]),
            }
        )
    groups = {"ironWorks": [], "noIronOk": [], "noIronShort": []}
    for row in rows:
        key = "ironWorks" if row["iron"] else ("noIronShort" if row["emptyShare"] >= SHORT else "noIronOk")
        groups[key].append(row)
    summary = {
        k: {
            "markets": len(v),
            "need": r(sum(x["need"] for x in v)),
            "left": r(sum(x["left"] for x in v)),
            "smelted": r(sum(x["smelted"] for x in v)),
            "in": r(sum(x["in"] for x in v)),
            "out": r(sum(x["out"] for x in v)),
            "startShoes": r(sum(x["startShoes"] for x in v)),
            "leftShoes": r(sum(x["leftShoes"] for x in v)),
            "meanEmpty": r(sum(x["emptyShare"] for x in v) / len(v), 3) if v else 0,
        }
        for k, v in groups.items()
    }
    short_gates = {}
    for row in groups["noIronShort"]:
        g = gates.get(row["i"], {})
        cn = g.get("cost:n", 0)
        short_gates[row["i"]] = {
            **{k: r(v, 1) for k, v in sorted(g.items()) if not k.startswith("cost:")},
            **(
                {
                    k[5:]: r(v / cn, 2)
                    for k, v in g.items()
                    if k.startswith("cost:") and k != "cost:n"
                }
                if cn
                else {}
            ),
        }
    out[seed] = {
        "months": [first, last],
        "worldSmelted": r(sum(x["smelted"] for x in rows)),
        "worldNeed": r(sum(x["need"] for x in rows)),
        "worldLeft": r(sum(x["left"] for x in rows)),
        "groups": summary,
        "shortGates": short_gates,
        "markets": rows,
    }
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
