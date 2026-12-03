#!/usr/bin/env python3
"""Section 9 as a whole: navywage against reservemonth, next to the ±30 coin controls (settlement-month-summary-20261203.md).

  python3 docs/analytics/settlement-seasonmonth-20261203/before-after.py

A season moved one month later, so Goods are also compared with the base window one month earlier (12-23 vs 13-24).
"""
import json

R = "docs/analytics/raw/settlement-baseline-20261202/"
L = lambda k, n: json.load(open(f"{R}{k}-{n}.json"))["months"]
NOISE = ("phase6-noise-plus30", "phase6-noise-minus30")
for n in (2201, 2203):
    b, c, g = L("navywage", n), L("reservemonth", n), L("guildhall", n)
    noise = [L(k, n) for k in NOISE]
    print(f"\n{n}  accounts, mean of months 13-24: change %, then the controls' change %")
    for s in ("tradeCapital", "marketBalance", "guilds", "ruralHouseholds", "urbanHouseholds", "burgTreasury", "stateTreasury", "lordPurses"):
        m = lambda x: sum(v["stocks"][s] for v in x[12:24])
        print(f"  {s:16}{100 * (m(c) / m(b) - 1):>7.1f}   ", [round(100 * (m(x) / m(g) - 1), 1) for x in noise])
    print("  sources: same window 13-24 %, shifted window %, controls %")
    for w in ("Wine", "Fodder", "Cheese", "Soap", "Beer"):
        f = lambda x, a, z: sum(v["sources"] for m in x[a:z] for v in m["goods"] if v["good"] == w)
        print(f"  {w:16}{100 * (f(c, 12, 24) / f(b, 12, 24) - 1):>7.1f}{100 * (f(c, 12, 24) / f(b, 11, 23) - 1):>7.1f}   ",
              [round(100 * (f(x, 12, 24) / f(g, 12, 24) - 1), 1) for x in noise])
