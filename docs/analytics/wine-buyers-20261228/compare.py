"""Before and after the wine buyers (docs/plan/wine-buyers.md): third year of the probe's outputs. compare.py <before.json> <after.json>"""
import json, sys

runs = [json.load(open(p))["snaps"] for p in sys.argv[1:3]]
GOODS = ("Wine", "Beer", "Mead", "Cider", "Honey", "Cheese", "Raisins")
FLOWS = ("sink:householdFood", "sink:lordHousehold", "sink:exportDeparture", "source:ruralHarvest", "source:burgCraft",
         "source:stapleImport", "money:foodProcessing.townBuy", "money:household.townCredit",
         "money:household.freeGoodsTown", "money:household.freeTake", "money:foodProcessing.householdBuy",
         "money:household.ruralCredit")
for good in GOODS:
    print("==", good)
    table = []
    for snaps in runs:
        year = snaps[24:36]
        rows = [m["goods"][good] for s in year for m in s["markets"]]
        end = [m["goods"][good] for m in snaps[35]["markets"]]
        flow = lambda key: sum(g["flows"].get(key, [0])[0] for g in rows)
        table.append({"demand": sum(g["demand"] for g in rows), **{key: flow(key) for key in FLOWS},
                      "stock m12": sum(m["goods"][good]["stock"] for m in snaps[11]["markets"]),
                      "stock m24": sum(m["goods"][good]["stock"] for m in snaps[23]["markets"]),
                      "stock m36": sum(g["stock"] for g in end),
                      "price/value": sum(g["price"] for g in rows) / len(rows) / snaps[35]["values"][good]})
    for key in table[0]:
        a, b = table[0][key], table[1][key]
        if a or b:
            print(f"  {key:34}{a:12.2f}{b:12.2f}" + (f"  {b / a - 1:+.0%}" if a else ""))
print("== purses, people")
for key in ("people", "town", "ruralPurse", "townPurse", "ruralTownSpend"):
    a, b = (sum(m[key] for s in snaps[24:36] for m in s["markets"]) / 12 for snaps in runs)
    print(f"  {key:34}{a:12.0f}{b:12.0f}  {b / a - 1:+.1%}")
print("== farm sales, third year (money the markets pay or owe)")
sales = []
for snaps in runs:
    total = {}
    for s in snaps[24:36]:
        for name, rows in s["totals"].items():
            total[name] = total.get(name, 0) - rows.get("rural.goodsPurchase", [0, 0])[1]
    sales.append(total)
for name in sorted(sales[0], key=lambda n: -sales[0][n])[:8]:
    print(f"  {name:34}{sales[0][name]:12.0f}{sales[1].get(name, 0):12.0f}")
print(f"  {'all':34}{sum(sales[0].values()):12.0f}{sum(sales[1].values()):12.0f}")
