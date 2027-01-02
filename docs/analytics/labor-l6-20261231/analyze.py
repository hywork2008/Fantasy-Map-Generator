#!/usr/bin/env python3
"""labor-per-good.md §11 L6: means of employmentProbe.mts over the months from the 7th, as in L5.

The towns' numbers are per 1,000 population points; the shares are of the market labour force. "beforeL6" takes the
servants and clergy back out of the ledger; "noOverlap" keeps them but gives them no household care.
Usage: analyze.py <l6-SEED.jsonl>...   Prints JSON.
"""
import json
import sys

CARE_SHARE = 199 / 299  # SERVANT_HOUSEHOLD_CARE_SHARE, townServiceWork.ts

out = {}
for path in sys.argv[1:]:
    rows = [json.loads(line) for line in open(path)]
    months = [row for row in rows if row.get("month", 0) >= 7]
    if not months:
        continue
    total = {key: sum(row["towns"][key] for row in months) for key in months[0]["towns"]}
    states = {key: sum(row["states"][key] for row in months) for key in months[0]["states"]}
    care = total["servants"] * CARE_SHARE
    served = total["servants"] + total["clergy"]
    force, residual = total["marketLaborForce"], total["residual"]
    result = {key: round(1000 * value / total["population"], 1) for key, value in total.items() if key != "count"}
    result["share"] = {
        "l6": round(residual / force, 3),
        "beforeL6": round((residual - care + served) / (force - care), 3),
        "noOverlap": round((residual - care) / (force - care), 3),
    }
    result["towns10_50_90"] = [round(sum(row["shares"][i] for row in months) / len(months), 3) for i in range(3)]
    result["negativeTowns"] = max(row["negative"] for row in months)
    people = states["ruralPopulation"] + states["urbanPopulation"]
    result["states"] = {
        "rural": round(states["ruralSurplus"] / states["ruralPopulation"], 3),
        "urban": round(states["urbanSurplus"] / states["urbanPopulation"], 3),
        "all": round((states["ruralSurplus"] + states["urbanSurplus"]) / people, 3),
        "allBeforeUnitFix": round((states["ruralSurplus"] + states["urbanSurplus"] / 1000)
                                  / (states["ruralPopulation"] + states["urbanPopulation"] / 1000), 3),
        "urbanShareOfForce": round(states["urbanPopulation"] / people, 3),
    }
    result["months"] = [row["month"] for row in months]
    result["region"] = rows[0]["region"]
    out[path.split("-")[-1].removesuffix(".jsonl")] = result
print(json.dumps(out, indent=2))
