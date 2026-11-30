"""Soap before/after (docs/plan/soap-value-1300.md): prices, makes, uses and the aggregates of map 2103.

    python3 docs/analytics/soap-value-20261121/compare.py
"""
import json

RAW = "docs/analytics/raw"
RUNS = {
    "before": f"{RAW}/state-reserve-annual-20261121/annual-2103.json",
    "soap": f"{RAW}/soap-value-20261121/soap-2103.json",
}
GOODS = ["Soap", "Castile Soap", "Tallow", "Potash", "Tallow Candles", "Grain"]
WHEAT_D_PER_KG = 0.265
GRAIN_KG = 465
SOAP_KG = 120
# Rogers i p.467: 0.75-1.5 d a pound, mean about 0.95 d.
SOAP_SOURCE_KG = [d / 0.4536 / WHEAT_D_PER_KG for d in (0.75, 0.95, 1.5)]


def snap(data, month):
    return data["snaps"][month - 1]


def year_sum(data, key, year):
    return sum(s[key] for s in data["snaps"][(year - 1) * 12 : year * 12])


for name, path in RUNS.items():
    data = json.load(open(path))
    print(f"== {name}")
    for month in (12, 24, 30, 36):
        s = snap(data, month)
        print(month, {g: s["prices"].get(g) for g in GOODS})
    s30, s36 = snap(data, 30), snap(data, 36)
    soap_price = (s30["prices"]["Soap"] / s30["prices"]["Grain"] + s36["prices"]["Soap"] / s36["prices"]["Grain"]) / 2
    soap_kg = soap_price * GRAIN_KG / SOAP_KG
    print("soap price in staple kg/kg", round(soap_kg, 1), "vs source", [round(soap_kg / x, 2) for x in SOAP_SOURCE_KG[::-1]])
    tallow_price = (s30["prices"]["Tallow"] / s30["prices"]["Grain"] + s36["prices"]["Tallow"] / s36["prices"]["Grain"]) / 2
    print("tallow price in staple kg/kg", round(tallow_price * GRAIN_KG / 108, 1))
    for month in (30, 36):
        s = snap(data, month)
        print(month, "craft", {g: round(s["craft"].get(g, 0), 1) for g in ["Soap", "Castile Soap", "Potash", "Tallow Candles"]})
        print(month, "sinks", {k: v for k, v in s["sinks"].items() if any(t in k for t in ("Soap", "Tallow", "Potash"))})
        print(month, "byGood", {k: round(v) for k, v in s["byGood"].items() if any(t in k for t in ("Soap", "Tallow", "Potash", "Cattle"))})
        print(month, "urbanFood", s["urbanFood"])
    for year in (3,):
        print("year", year, {k: round(year_sum(data, k, year)) for k in ("goodsVA", "staple", "services", "publicSpending")})
    t = s36["totals"]
    print("36 totals", {k: round(t[k]) for k in ("urbanHouseholds", "ruralHouseholds", "burgTreasury", "stateTreasury")})
    print("36 emptyTownShare", round(s36["emptyTownShare"], 4), "heads", round(s36["heads"]))
