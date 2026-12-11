"""Summarize nailsWait.mts output: per watched market and month, Nails made/bought/arrived, stock, yards waiting.
Usage: python3 summarize.py <before.jsonl> <after.jsonl> [out.json]"""
import json
import sys
from collections import defaultdict


def load(path):
    rows = [json.loads(line) for line in open(path)]
    return rows[0], rows[1:]


def market_rows(months, market):
    out = []
    for m in months:
        nails = m["flows"].get(f"{market}:Nails", {})
        ingot = m["flows"].get(f"{market}:Iron Ingot", {})
        made = nails.get("source|burgCraft", 0)
        town = nails.get("sink|marketInvestment", 0)
        yard = sum(v for k, v in nails.items() if k.startswith("sink|") and "ship" in k.lower())
        arrived = nails.get("source|importArrival", 0) + nails.get("transfer|importArrival", 0)
        other_sinks = {k: v for k, v in nails.items() if k.startswith("sink|") and k not in ("sink|marketInvestment",) and "ship" not in k.lower()}
        waiting = sum(y["days"] for k, y in m["yards"].items() if k.startswith(f"{market}:"))
        out.append({
            "month": m["month"],
            "nailsMade": round(made, 2),
            "townBought": round(town, 2),
            "yardDrew": round(yard, 2),
            "arrived": round(arrived, 2),
            "otherSinks": {k: round(v, 2) for k, v in other_sinks.items()},
            "nailsEnd": m["end"][f"{market}:Nails"]["stock"],
            "nailsPriceOverValue": m["end"][f"{market}:Nails"]["priceOverValue"],
            "daysUnder3": m["under3"].get(f"{market}:Nails", 0),
            "ingotIn": round(sum(v for k, v in ingot.items() if k.startswith("source|")), 2),
            "ingotUsed": round(sum(v for k, v in ingot.items() if k.startswith("sink|")), 2),
            "ingotToNails": round(ingot.get("sink|recipeInput>Nails", 0), 2),
            "ingotEnd": m["end"][f"{market}:Iron Ingot"]["stock"],
            "yardWaitDays": waiting,
            "yards": sorted({k.split(":", 2)[2] for k in m["yards"] if k.startswith(f"{market}:")}),
        })
    return out


def totals(rows):
    keys = ["nailsMade", "townBought", "yardDrew", "arrived", "ingotIn", "ingotUsed", "ingotToNails", "yardWaitDays"]
    return {k: round(sum(r[k] for r in rows), 1) for k in keys}


result = {}
for tag, path in (("before", sys.argv[1]), ("after", sys.argv[2])):
    header, months = load(path)
    result[tag] = {}
    for w in header["watched"]:
        rows = market_rows(months, w["marketId"])
        result[tag][w["marketId"]] = {"totals36": totals(rows), "months": rows}
for tag in result:
    for market, data in result[tag].items():
        print(tag, market, data["totals36"])
if len(sys.argv) > 3:
    json.dump(result, open(sys.argv[3], "w"), indent=1)
