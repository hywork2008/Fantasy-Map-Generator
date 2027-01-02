#!/usr/bin/env python3
"""rural-slack-20270101.md: slackProbe.mts as days a year for an adult and for a farm family of 4.5 people.

Usage: analyze.py <slack-SEED.jsonl>...   Prints JSON.
"""
import json
import sys

out = {}
for path in sys.argv[1:]:
    data = json.loads(open(path).read())
    result = {}
    everyone = data["rows"]["all"]["adults"]
    for group, r in data["rows"].items():
        fishing = data["fishingDays"] if group == "all" else 0
        adult_livestock = r["livestock"] - r["livestockChildren"]
        adult_total = r["crop"] + adult_livestock + r["textile"] + r["milling"] + r["hunting"] + r["viticulture"] + fishing
        families = r["people"] / 4.5
        result[group] = {
            "shareOfAdults": round(r["adults"] / everyone, 3),
            "adultsPerFamily": round(r["adults"] / families, 2),
            "freeShare": round(r["free"] / r["adults"], 3),
            "perAdult": {
                "crop": round(r["crop"] / r["adults"], 1),
                "livestock": round(adult_livestock / r["adults"], 1),
                "textile": round(r["textile"] / r["adults"], 1),
                "other": round((r["milling"] + r["hunting"] + r["viticulture"] + fishing) / r["adults"], 1),
                "total": round(adult_total / r["adults"], 1),
                "calendar": round(r["calendar"] / r["adults"], 1),
            },
            "perFamily": {
                "crop": round(r["crop"] / families, 1),
                "livestockWithChildren": round(r["livestock"] / families, 1),
                "farmTotal": round((r["crop"] + r["livestock"]) / families, 1),
                "fieldsHa": round(r["fields"] / families, 2),
            },
            "cropDaysPerHa": round(r["crop"] / r["fields"], 1) if r["fields"] else None,
            "fieldsOfPotential": round(r["fields"] / r["potential"], 3) if r["potential"] else None,
            "unmetOfRequired": round(r["unmet"] / r["required"], 3) if r["required"] else None,
            "yieldKgPerHa": round(r["grain"] / r["fields"]) if r["fields"] else None,
        }
    out[path.split("-")[-1].removesuffix(".jsonl")] = result
print(json.dumps(out, indent=1))
