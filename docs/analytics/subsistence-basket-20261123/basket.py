"""Subsistence basket per person and year (docs/plan/surplus-closure.md section 3.1).

Source side: Horrell (2023) 1299 expenditure weights on Dyer's Bishop's Cleeve household
(53 s 6.5 d a year, couple and three children), in pence and in staple (wheat) kg at Clark's
1300-09 wheat price (0.265 d/kg, prices-1300-20261119.md). Quantities only where a source price
is already recorded there.

Sim side: the third year (months 25-36) of a basket.mts run. Market household sinks are monthly
[units, value]; the food-processing ledger (fp) is cumulative since the start, so the year is
month 36 minus month 24. Values are turned into staple kg with each month's staple median price
(per 465 kg lot).

  python3 docs/analytics/subsistence-basket-20261123/basket.py <basket.json> <measures.json> > out.json
"""
import json
import sys

basket_path, measures_path = sys.argv[1:3]
WHEAT_D_PER_KG = 0.265
HOUSEHOLD_D = 53 * 12 + 6.5
PERSONS = 5
PER_PERSON_D = HOUSEHOLD_D / PERSONS
LB = 0.4536
GALLON_L = 4.546

# (row, weight, source quantity note: (unit, d per unit low, d per unit high) or None)
SOURCE = [
    ("grain", 0.606, None),
    ("  wheat", 0.257, ("kg", WHEAT_D_PER_KG, WHEAT_D_PER_KG)),
    ("  barley (incl. home-brewed malt)", 0.33, None),
    ("  oats", 0.019, None),
    ("bought ale", 0.054, ("L", 0.75 / GALLON_L, 1.25 / GALLON_L)),
    ("dairy (cheese)", 0.032, ("kg", 0.55 / LB, 0.55 / LB)),
    ("meat, poultry, eggs", 0.044, None),
    ("vegetables, honey, salt", 0.031, None),
    ("fuel and light", 0.030, None),
    ("  firewood", 0.022, None),
    ("  tallow candles", 0.008, ("kg", 1.5 / LB, 2.5 / LB)),
    ("clothing (incl. shoes)", 0.115, ("wool garment set at 3 s", 36, 36)),
    ("rent", 0.060, None),
    ("furnishings", 0.037, None),
]

# Sim rows: (row, [(source, key)]); source "sink" = monthly market sink, "fp" = food-processing ledger.
SIM = [
    ("grain (staple food ledger)", [("staple", None)]),
    ("ale and mead", [("sink", "householdFood:Beer"), ("sink", "householdFood:Mead")]),
    ("wine, cider, perry", [("sink", "householdFood:Wine"), ("sink", "householdFood:Cider"), ("sink", "householdFood:Perry")]),
    ("dairy", [("fp", "Cheese"), ("fp", "Milk")]),
    ("meat", [("sink", "householdFood:Meat")]),
    ("honey, salt, fruit", [("fp", "Honey"), ("sink", "householdFood:Salt"), ("fp", "Apples"), ("fp", "Pears"), ("fp", "Grapes"), ("fp", "Raisins")]),
    ("firewood", [("sink", "householdHeating:Wood")]),
    ("candles (town demand)", [("sink", "burgDemand:Candles"), ("sink", "burgDemand:Tallow Candles")]),
    ("clothing", [("sink", "householdTextiles:Garments"), ("sink", "householdTextiles:Linen Garments"), ("sink", "householdTextiles:Wool Garments"), ("sink", "householdTextiles:Wool Blankets")]),
    ("boots (town demand)", [("sink", "burgDemand:Boots")]),
    ("soap", [("sink", "householdFood:Soap"), ("sink", "householdFood:Castile Soap")]),
]

data = json.load(open(basket_path))
measures = json.load(open(measures_path))
snaps = {s["month"]: s for s in data["snaps"]}
year = [snaps[m] for m in range(25, 37)]
heads = sum(s["heads"] for s in year) / len(year)
price_per_kg = [s["stapleMedianPrice"] / 465.1162790697675 for s in year]
mean_price_per_kg = sum(price_per_kg) / len(price_per_kg)


def sim_part(kind, key):
    """Returns (staple kg, physical amount, physical unit) per person for the year."""
    if kind == "staple":
        kg = sum(s["staple"] / p for s, p in zip(year, price_per_kg))
        return kg / heads, None, None
    if kind == "sink":
        units = value = 0.0
        for s, p in zip(year, price_per_kg):
            u, v = s["sinks"].get(key, [0, 0])
            units += u
            value += v / p
        good = key.split(":", 1)[1]
    else:
        a, b = snaps[36]["ledgers"]["fp"].get(key, {}), snaps[24]["ledgers"]["fp"].get(key, {})
        units = a.get("householdConsumption", 0) - b.get("householdConsumption", 0)
        value = (a.get("valueOfHouseholdUse", 0) - b.get("valueOfHouseholdUse", 0)) / mean_price_per_kg
        good = key
    m = measures.get(good, {})
    unit = "L" if good in ("Beer", "Mead", "Wine", "Cider", "Perry", "Milk") else "kg"
    amount = units * (m.get("liters") if unit == "L" else m.get("kg", 0) or 0)
    if good in ("Garments", "Linen Garments", "Wool Garments"):
        amount, unit = units * 1000, "sets"
    if good == "Wool Blankets":
        amount, unit = units * 100, "blankets"
    if good == "Boots":
        amount, unit = units * 20, "pairs"
    return value / heads, amount / heads, f"{good} {unit}"


source_rows = []
for name, w, q in SOURCE:
    d = PER_PERSON_D * w
    row = {"row": name, "weight": w, "pence": round(d, 2), "stapleKg": round(d / WHEAT_D_PER_KG, 1)}
    if q:
        unit, lo, hi = q
        row["quantity"] = [round(d / hi, 2), round(d / lo, 2), unit]
    source_rows.append(row)

sim_rows = []
for name, parts in SIM:
    kg = 0.0
    amounts = []
    for kind, key in parts:
        v, a, u = sim_part(kind, key)
        kg += v
        if a:
            amounts.append([u, round(a, 3)])
    sim_rows.append({"row": name, "stapleKg": round(kg, 1), "amounts": amounts})

json.dump(
    {
        "input": basket_path,
        "months": [25, 36],
        "heads": round(heads),
        "stapleMedianPricePerLot": [s["stapleMedianPrice"] for s in year],
        "source": {"perPersonPence": round(PER_PERSON_D, 2), "perPersonStapleKg": round(PER_PERSON_D / WHEAT_D_PER_KG, 1), "rows": source_rows},
        "sim": {"perPersonStapleKg": round(sum(r["stapleKg"] for r in sim_rows), 1), "rows": sim_rows},
    },
    sys.stdout,
    indent=1,
)
