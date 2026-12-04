#!/usr/bin/env python3
"""Feed month = settled month, against navywage-$N (docs/analytics/settlement-feedmonth-20261203.md).

  python3 docs/analytics/settlement-feedmonth-20261203/compare.py
"""
import json

R = "docs/analytics/raw/settlement-baseline-20261202/"
GOODS = ["Fodder", "Cattle", "Sheep", "Pigs", "Horses", "Meat", "Cheese", "Hides", "Leather", "Wool", "Cloth", "Wheat", "Oats", "Barley", "Rye"]
for n in (2201, 2203):
    b, c = (json.load(open(f"{R}{k}-{n}.json"))["months"] for k in ("navywage", "feedmonth"))
    reports = [json.loads(line) for line in open(f"{R}feedmonth-reports-{n}.ndjson")]
    print(f"\n== {n}: {len(c)} months, max residual money {max(r['conservation']['money'] for r in reports):.1e}"
          f" goods {max(r['conservation']['goods'] for r in reports):.1e}, undeclared {sum(len(r.get('undeclaredMoves', [])) for r in reports)}")
    print("money, % of base (m1 m6 m12 m18 m25)")
    for key in b[0]["stocks"]:
        if key == "stateCreditPool" or not b[24]["stocks"][key]:
            continue
        print(f"  {key:18}{b[24]['stocks'][key]:>12,.0f}" + "".join(
            f"{100 * (c[m - 1]['stocks'][key] / b[m - 1]['stocks'][key] - 1) if b[m - 1]['stocks'][key] else 0:>9.2f}" for m in (1, 6, 12, 18, 25)))
    total = lambda m: sum(v for k, v in m["stocks"].items() if k != "stateCreditPool")
    print("  total             " + f"{total(b[24]):>12,.0f}" + "".join(f"{100 * (total(c[m - 1]) / total(b[m - 1]) - 1):>9.2f}" for m in (1, 6, 12, 18, 25)))
    print("goods: sources over 12 months (1-12, 13-24), closing stock m12 m25, % of base")
    for g in GOODS:
        row = lambda ms, f: [next((x[f] for x in m["goods"] if x["good"] == g), 0) for m in ms]
        bs, cs, bc, cc = row(b, "sources"), row(c, "sources"), row(b, "closing"), row(c, "closing")
        p = lambda x, y: f"{100 * (y / x - 1):>9.2f}" if x else "        -"
        if sum(bs) or sum(bc):
            print(f"  {g:10}{sum(bs[:12]):>13,.0f}" + p(sum(bs[:12]), sum(cs[:12])) + p(sum(bs[12:24]), sum(cs[12:24])) + p(bc[11], cc[11]) + p(bc[24], cc[24]))
    for g in ("Fodder", "Cattle", "Sheep"):
        for k, m in (("base", b), ("new", c)):
            print(f"  {g} sources by month {k:4}", [round(next((x['sources'] for x in y['goods'] if x['good'] == g), 0)) for y in m])
