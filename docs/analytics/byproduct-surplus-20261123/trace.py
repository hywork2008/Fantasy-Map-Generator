"""Surplus closure step 2 (docs/plan/surplus-closure.md §3.2): what the household basket takes
back to the raw goods, and what is left of each good.

Reads dump.mts's output (goods with recipes, the goods annual balance of twelve months, the
staple food ledger of the last month). The basket is the households' own uses in the ledger
(householdFood, householdTextiles, householdHeating) plus the town demand for boots and candles,
which the households buy through the towns. Each basket good is traced back to the goods with
no recipe through its first recipe (the main one). Values are staple kg: units x value x 465
(Grain is worth 1 a 465 kg lot).

  python3 docs/analytics/byproduct-surplus-20261123/trace.py <dump.json> [<check.json>] > trace.json

With a check.mts output (goods-annual-balance-20261123) as the second argument, its world ledger is
read instead of the dump's; the farms' stores are then in the ledger (goods-annual-balance.md §2.7)
and the grain the households eat is the ledger's. Growth of stock is read as supply less uses less
the unsold part, which does not need the stock reads.
"""
import json
import sys
from collections import defaultdict

d = json.load(open(sys.argv[1]))
people = d["townPeople"] + d["ruralPeople"]
goods = {g["i"]: g for g in d["goods"]}
by_name = {g["name"]: g for g in d["goods"]}
balance = json.load(open(sys.argv[2]))["world"] if len(sys.argv) > 2 else d["balance"]
rows = {r["goodName"]: r for r in balance["rows"]}
months = len(balance["months"])
STAPLE_KG = 465.1162790697675
HOUSEHOLD = ("sink:householdFood", "sink:householdTextiles", "sink:householdHeating")
TOWN_HOUSEHOLD_GOODS = ("Boots", "Tallow Candles", "Candles")


def per_person(units):
    return units * 12 / months / people


def kg_value(name, units):
    return units * goods_value(name) * STAPLE_KG


def goods_value(name):
    return by_name[name]["value"] if name in by_name else 0


basket = {}
for name, r in rows.items():
    units = sum(r["entries"].get(k, [0, 0])[0] for k in HOUSEHOLD)
    if name in TOWN_HOUSEHOLD_GOODS:
        units += r["entries"].get("sink:burgDemand", [0, 0])[0]
    if units > 0:
        basket[name] = per_person(units)
# The staple food ledger (lots a month, last month) is the grain the households eat.
food = d["food"]
staple_lots = (food["ruralSupplied"] + food["urbanSupplied"] + food["lodgerSupplied"]) * 12 / people
basket_grain = {k: v for k, v in basket.items() if k in ("Wheat", "Barley", "Oats", "Rye", "Grain", "Spelt", "Millet", "Rice", "Buckwheat")}

need = defaultdict(float)  # raw good -> units per person a year
path = defaultdict(set)  # raw good -> basket goods that take it


def trace(name, units, root, depth=0):
    g = by_name.get(name)
    recipes = g["recipes"] if g else []
    if not recipes or depth > 8:
        need[name] += units
        path[name].add(root)
        return
    for gid, qty in recipes[0].items():
        trace(goods[int(gid)]["name"], units * qty, root, depth + 1)


for name, units in basket.items():
    trace(name, units, name)

out = []
for name in sorted(set(need) | set(basket), key=lambda n: -kg_value(n, per_person(rows[n]["supply"][0]) if n in rows else 0)):
    r = rows.get(name)
    if not r:
        continue
    gr = r["groups"]
    supply = per_person(r["supply"][0])
    used = per_person(r["uses"][0])
    raw = need.get(name, 0.0)
    out.append(
        {
            "good": name,
            "recipe": bool(by_name.get(name, {}).get("recipes")),
            "supply": supply,
            "basketDirect": basket.get(name, 0.0),
            "basketRaw": raw,
            "basketFor": sorted(path.get(name, [])),
            "processed": per_person(gr["processed"][0]),
            "usedAsIs": per_person(gr["usedAsIs"][0]),
            "unsold": per_person(gr["unsold"][0]),
            "toOffMap": per_person(gr["toOffMap"][0]),
            "lost": per_person(gr["lost"][0]),
            "stockChange": per_person(r["unused"][0] - gr["unsold"][0]),
            "leftAfterBasket": supply - (raw if raw else basket.get(name, 0.0)),
            "value": goods_value(name),
            "supplyKg": kg_value(name, supply),
            "leftKg": kg_value(name, supply - (raw if raw else basket.get(name, 0.0))),
        }
    )
json.dump({"people": people, "months": months, "stapleKgPerPerson": staple_lots * STAPLE_KG, "rows": out}, sys.stdout, indent=1)
