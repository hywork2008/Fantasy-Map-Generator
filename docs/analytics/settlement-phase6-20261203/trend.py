#!/usr/bin/env python3
"""Money, claims and main goods stocks of two probe.mts runs, month by month (docs/analytics/settlement-phase6-20261203.md).

  python3 docs/analytics/settlement-phase6-20261203/trend.py <base.json> <candidate.json>

Prints, for months 1, 12 and 25, candidate - base and its percentage of base.
"""
import json
import sys

base, cand = (json.load(open(p))["months"] for p in sys.argv[1:3])
GOODS = ["Wheat", "Rye", "Barley", "Oats", "Grain", "Flour", "Bread", "Beer", "Salt", "Wood", "Cloth", "Wool"]


def values(month):
    out = {f"money {k}": v for k, v in month["stocks"].items() if k != "stateCreditPool"}
    out["money TOTAL"] = sum(out.values())
    out["claims TOTAL"] = sum(v for k, v in month["claims"].items() if isinstance(v, (int, float)))
    goods = {g["good"]: g for g in month["goods"]}
    for name in GOODS:
        if name in goods:
            out[f"stock {name}"] = goods[name]["closing"]
    return out


picks = [1, 12, 25]
b = {n: values(base[n - 1]) for n in picks}
c = {n: values(cand[n - 1]) for n in picks}
print(f"{'':28}{'base m25':>14}" + "".join(f"{'m' + str(n):>12}{'%':>8}" for n in picks))
for key in b[25]:
    row = "".join(
        f"{c[n].get(key, 0) - b[n].get(key, 0):>12,.2f}"
        f"{100 * (c[n].get(key, 0) - b[n].get(key, 0)) / b[n][key] if b[n].get(key) else 0:>8.3f}"
        for n in picks
    )
    print(f"{key:28}{b[25][key]:>14,.1f}{row}")
