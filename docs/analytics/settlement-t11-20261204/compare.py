#!/usr/bin/env python3
"""Rural wine by run: is 2203's drop after settling by the settled month chance or a bias? (settlement-t11-20261204.md)

  python3 docs/analytics/settlement-t11-20261204/compare.py [map ...]

Reads every <code>-<label>-<map>.json in raw/settlement-t11-20261204/ and the four runs of raw/settlement-wine-20261203/
(before, after, plus30, minus30 = before code nudged by +-30). Prints, per run, wine made by farms (ruralHarvest) and by
towns (burgCraft) in year 1 (months 1-12) and year 2 (months 13-24), and the year-2 rural wine of each market.
"""
import glob
import json
import os
import re
import sys

R = "docs/analytics/raw/"
MAPS = sys.argv[1:] or ["2201", "2202", "2203", "2204"]


def runs(n):
    found = {}
    for k in ("before", "after", "plus30", "minus30"):
        p = f"{R}settlement-wine-20261203/{k}-{n}.json"
        if os.path.exists(p):
            found[{"plus30": "before-n30", "minus30": "before-n-30"}.get(k, k)] = p
    for p in glob.glob(f"{R}settlement-t11-20261204/*-{n}.json"):
        found[re.sub(rf"-{n}\.json$", "", os.path.basename(p))] = p
    return found


def year(months, good, key, a, b):
    return sum(m["goods"].get(good, {}).get(key, 0) for m in months[a:b])


def market_rural(months, a, b):
    out = {}
    for m in months[a:b]:
        for mid, row in m.get("markets", {}).get("Wine", {}).items():
            out[mid] = out.get(mid, 0) + row.get("source.ruralHarvest", 0)
    return out


for n in MAPS:
    found = runs(n)
    if not found:
        continue
    data = {}
    for label, path in sorted(found.items()):
        months = json.load(open(path))["months"]
        if len(months) < 24:
            print(f"{n} {label}: only {len(months)} months")
            continue
        data[label] = months
    if "before" not in data:
        continue
    base = year(data["before"], "Wine", "ruralHarvest", 12, 24)
    print(f"\n{n}  rural wine y1, y2, y2 vs before %; town wine y2; stapleImport-free household wine y2")
    for label, months in data.items():
        y1 = year(months, "Wine", "ruralHarvest", 0, 12)
        y2 = year(months, "Wine", "ruralHarvest", 12, 24)
        town = year(months, "Wine", "burgCraft", 12, 24)
        food = year(months, "Wine", "householdFood", 12, 24)
        print(f"  {label:14}{y1:>9,.0f}{y2:>9,.0f}{100 * (y2 / base - 1):>8.1f}%{town:>8,.0f}{food:>9,.0f}")
    mk = {label: market_rural(months, 12, 24) for label, months in data.items()}
    ids = sorted({i for v in mk.values() for i in v if v.get(i, 0) > 0}, key=lambda i: -mk["before"].get(i, 0))
    print(f"  year-2 rural wine by market: {' '.join(f'{i:>6}' for i in ids)}")
    for label in data:
        print(f"  {label:14}               {' '.join(f'{mk[label].get(i, 0):>6,.0f}' for i in ids)}")
