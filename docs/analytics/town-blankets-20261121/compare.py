"""Town reserve, inland wool keep and domestic tolls before/after on map 2103
(docs/plan/town-household-reserve.md, docs/plan/wool-domestic-trade.md).

    python3 docs/analytics/town-blankets-20261121/compare.py [after.json ...]
"""
import json
import os
import sys

RAW = "docs/analytics/raw"
RUNS = {"before": f"{RAW}/tallow-supply-20261121/price-2103.json"}
for path in sys.argv[1:] or [f"{RAW}/town-blankets-20261121/after-2103.json"]:
    RUNS[os.path.basename(os.path.dirname(path)) + "/" + os.path.basename(path).replace(".json", "")] = path


def wool_flows(s):
    tot = {}
    for m in s["woolMarkets"]:
        for k, v in m["flows"].items():
            tot[k] = tot.get(k, 0) + v
    return tot


for name, path in RUNS.items():
    if not os.path.exists(path):
        continue
    data = json.load(open(path))
    snaps = data["snaps"]
    print(f"== {name}")
    for m in (30, 36):
        s = snaps[m - 1]
        w = wool_flows(s)
        print(m, "wool", {k: round(w.get(k, 0), 1) for k in ("+ruralHarvest:Wool", "-stapleExport:Wool", "-recipeInput:Wool", "+importArrival:Wool",
                                                            "+burgCraft:Wool Cloth", "+burgCraft:Wool Blankets", "+ruralCraft:Wool Blankets")})
        inland = [x for x in s["woolMarkets"] if x["priceRatio"] is not None]
        print(m, "wool stock", round(sum(x["stock"] or 0 for x in inland), 1), "price/value",
              sorted(round(x["priceRatio"], 2) for x in inland))
        g = s["textileGaps"]
        print(m, "blankets urban", round(g["Wool Blankets:urban"]["supplied"], 1), "/", round(g["Wool Blankets:urban"]["need"], 1),
              "rural", round(g["Wool Blankets:rural"]["supplied"], 1), "/", round(g["Wool Blankets:rural"]["need"], 1),
              "garments urban", round(g["Garments:urban"]["supplied"], 1), "/", round(g["Garments:urban"]["need"], 1),
              "rural", round(g["Garments:rural"]["supplied"], 1), "/", round(g["Garments:rural"]["need"], 1))
        print(m, "prices", {k: s["prices"].get(k) for k in ("Wool", "Wool Cloth", "Wool Blankets", "Garments", "Grain")})
    print("urban food budget gap by month", [round(s["urbanFood"]["budgetGap"]) for s in snaps])
    print("empty town share by month", [round(s["emptyTownShare"] * 100, 1) for s in snaps])
    y3 = snaps[24:36]
    print("year 3", {k: round(sum(s[k] for s in y3)) for k in ("goodsVA", "staple", "services")},
          "food gap", round(sum(s["urbanFood"]["budgetGap"] for s in y3)), "food need", round(sum(s["urbanFood"]["need"] for s in y3)))
    inc = {}
    for s in y3:
        for k, v in s["stateIncome"].items():
            inc[k] = inc.get(k, 0) + v
    print("year 3 state income", {k: round(v) for k, v in inc.items()})
    flows = {}
    for s in y3:
        for k, v in s["householdFlows"].items():
            flows[k] = flows.get(k, 0) + v.get("urban", 0)
    print("year 3 urban household flows", {k: round(v) for k, v in sorted(flows.items()) if abs(v) > 3000})
    for m in (12, 24, 36):
        t = snaps[m - 1]["totals"]
        print(m, {k: round(t[k]) for k in ("urbanHouseholds", "ruralHouseholds", "burgTreasury", "stateTreasury")},
              "empty", round(snaps[m - 1]["emptyTownShare"], 4), "heads", round(snaps[m - 1]["heads"]))
