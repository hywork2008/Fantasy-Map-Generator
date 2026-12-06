"""Year-3 flows of the goods whose town category coverage changes (docs/plan/town-demand-coverage.md §2),
before and after, from basket.mts runs.
   python3 compare.py <base.json> <after.json> [<base.json> <after.json> ...]
made: town crafts (snap.craft, the units of the six months before, at months 30 and 36); town buy: the towns' purchases
(sinks "burgDemand:<good>", units); ships: shipbuilding materials (sinks "shipbuilding:<good>"); price: the mean
of months 30 and 36 over the good's value."""
import json, sys

GOODS = ["Sails", "Tar", "Ropes", "Wood", "Arms", "Harnesses", "Arrows", "Boots", "Leather Goods", "Tools",
         "Barrels", "Ceramics", "Linen", "Cloth", "Liquor", "Scarlet Cloth", "Roman Concrete"]
YEAR3 = range(25, 37)


def load(path):
    return {s["month"]: s for s in json.load(open(path))["snaps"]}


def year3(S, good):
    made = sum(S[m].get("craft", {}).get(good) or 0 for m in (30, 36))
    buy = sum((S[m]["sinks"].get("burgDemand:" + good) or [0])[0] for m in YEAR3 if m in S)
    ships = sum((S[m]["sinks"].get("shipbuilding:" + good) or [0])[0] for m in YEAR3 if m in S)
    price = sum(S[m]["prices"].get(good, 0) / (S[36]["values"].get(good) or 1) for m in (30, 36)) / 2
    return made, buy, ships, price


args = sys.argv[1:]
for base, after in zip(args[::2], args[1::2]):
    A, B = load(base), load(after)
    print(f"## {base.split('/')[-1]} -> {after.split('/')[-1]}")
    print("| good | made | town buy | ships | price/value |")
    print("| --- | ---: | ---: | ---: | ---: |")
    for good in GOODS:
        a, b = year3(A, good), year3(B, good)
        print(f"| {good} | {a[0]:.1f} → {b[0]:.1f} | {a[1]:.1f} → {b[1]:.1f} | {a[2]:.1f} → {b[2]:.1f} "
              f"| {a[3]:.2f} → {b[3]:.2f} |")
    print()
