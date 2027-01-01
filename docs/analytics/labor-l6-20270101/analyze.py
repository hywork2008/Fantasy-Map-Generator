#!/usr/bin/env python3
"""The rest of L6: means of haulageProbe.mts over months 7-12, per 1,000 population points (1,000 people a point).

"withoutHaulage" is the share without work before the freight and the wine sellers were counted.
Usage: analyze.py <haulage-SEED.jsonl>...   Prints JSON.
"""
import json
import sys

WORK_DAYS_YEAR = 250  # CRAFT_WORK_DAYS_PER_MONTH x 12

out = {}
for path in sys.argv[1:]:
    rows = [r for r in map(json.loads, open(path)) if r.get("month", 0) >= 7]
    total = {k: sum(r["towns"][k] for r in rows) for k in rows[0]["towns"]}
    result = {k: round(1000 * v / total["population"], 1) for k, v in total.items() if k != "population"}
    added = total["service_freight"] + total["service_drinkSelling"]
    result["share"] = round(total["residual"] / total["marketLaborForce"], 3)
    result["withoutHaulage"] = round((total["residual"] + added) / total["marketLaborForce"], 3)
    last = rows[-1]
    people = last["towns"]["population"] * 1000
    result["perPersonYear"] = {k: round(12 * v / people, 1) for k, v in last["haulage"].items()}
    # The ledger rounds each town's work to 0.01 point, which hides these two in small towns: reckon them whole.
    # 1.4 days a tonne, 10 days for 1,000 L.
    year = result["perPersonYear"]
    result["exact"] = {
        "freight": round((year["tradeKg"] + year["buildingKg"]) * 1.4 / WORK_DAYS_YEAR, 2),
        "drinkSelling": round(year["drinkLiters"] * 10 / WORK_DAYS_YEAR, 2),
    }
    result["towns10_50_90"] = [round(v, 3) for v in last["spread"]["shares"]]
    result["freight10_50_90"] = [round(v, 1) for v in last["spread"]["freight"]]
    out[path.split("-")[-1].removesuffix(".jsonl")] = result
print(json.dumps(out, indent=1))
