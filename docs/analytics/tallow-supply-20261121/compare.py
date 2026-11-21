"""Tallow before/after (docs/plan/tallow-supply-and-farm-uses.md) on map 2103.

    python3 docs/analytics/tallow-supply-20261121/compare.py
"""
import json

RAW = "docs/analytics/raw"
RUNS = {
    "before": f"{RAW}/soap-value-20261121/soap-2103.json",
    "tallow": f"{RAW}/tallow-supply-20261121/tallow-2103.json",
    "price": f"{RAW}/tallow-supply-20261121/price-2103.json",
}
GRAIN_KG, TALLOW_KG = 465, 108
# Rogers i pp.411-413: fat 1-2 d a pound about 1301-30, wheat 0.265 d/kg.
SOURCE_KG = [d / 0.4536 / 0.265 for d in (1, 2)]
GOODS = ["Tallow", "Tallow Candles", "Soap", "Leather", "Boots", "Leather Goods", "Harnesses", "Rennet", "Cheese", "Grain"]


def mean_months(data, months, fn):
    return sum(fn(data["snaps"][m - 1]) for m in months) / len(months)


import os

for name, path in RUNS.items():
    if not os.path.exists(path):
        continue
    data = json.load(open(path))
    print(f"== {name}")
    for m in (12, 24, 30, 36):
        print(m, {g: data["snaps"][m - 1]["prices"].get(g) for g in GOODS})
    kg = mean_months(data, (30, 36), lambda s: s["prices"]["Tallow"] / s["prices"]["Grain"]) * GRAIN_KG / TALLOW_KG
    print("tallow price staple kg/kg", round(kg, 1), "vs source", [round(kg / x, 2) for x in SOURCE_KG[::-1]])
    for m in (30, 36):
        s = data["snaps"][m - 1]
        price = s["prices"]["Tallow"]
        made = s["byGood"].get("burgCraft:Tallow", 0) / price
        print(m, "tallow made (barrels)", round(made), "recipeInput", round(-s["byGood"].get("recipeInput:Tallow", 0) / price),
              {k: v for k, v in s["sinks"].items() if "Tallow" in k})
        print(m, "leather sinks", {k: v for k, v in s["sinks"].items() if "Leather" in k or "Boots" in k},
              "byGood", {k: round(v) for k, v in s["byGood"].items() if "Leather" in k or "Boots" in k})
        print(m, "craft", {g: round(s["craft"].get(g, 0), 1) for g in ("Tallow Candles", "Soap", "Boots", "Leather Goods")})
        print(m, "urbanFood", s["urbanFood"])
    s36 = data["snaps"][35]
    print("year 3", {k: round(sum(s[k] for s in data["snaps"][24:36])) for k in ("goodsVA", "staple", "services")})
    print("36 totals", {k: round(s36["totals"][k]) for k in ("urbanHouseholds", "ruralHouseholds", "burgTreasury", "stateTreasury")},
          "empty", round(s36["emptyTownShare"], 4), "heads", round(s36["heads"]))
