#!/usr/bin/env python3
"""Flows by category before and after settling by the settled month (settlement-wine-20261203.md).

  python3 docs/analytics/settlement-wine-20261203/compare.py [good ...]

The base is also read one month earlier (12-23 vs 13-24), as a season moved one month later.
"""
import json
import sys

R = "docs/analytics/raw/settlement-wine-20261203/"
GOODS = sys.argv[1:] or ["Wine", "Grapes", "Fodder", "Cheese", "Soap", "Beer"]
load = lambda k, n: [m["goods"] for m in json.load(open(f"{R}{k}-{n}.json"))["months"]]


def add_unlisted(rows):
    """Flows with no column of their own in the interval (the staple ships' returns, spoilage aside)."""
    cols = ("openingStock", "closingStock", "totalSources", "totalSinks")
    into = {"ruralHarvest", "ruralCraft", "clearanceSupply", "mineSupply", "smelterSupply", "burgCraft", "importArrival",
            "navyImport", "vesselSalvage", "containerReturn", "hearthAsh", "forestGlass"}
    for month in rows:
        for row in month.values():
            row["source, no column"] = row.get("totalSources", 0) - sum(row.get(k, 0) for k in into)
            row["sink, no column"] = row.get("totalSinks", 0) - sum(
                v for k, v in row.items() if k not in into and k not in cols and "no column" not in k)
    return rows


pct = lambda a, b: f"{100 * (a / b - 1):>8.1f}" if b else "       -"
for n in (2201, 2203):
    b, a, p, m = (add_unlisted(load(k, n)) for k in ("before", "after", "plus30", "minus30"))
    print(f"\n{n}  months 13-24: base units, after %, after % shifted window, +30 %, -30 % | all 25 months: base, after %, +30 %, -30 %")
    for g in GOODS:
        s = lambda x, k, f, t: sum(v.get(g, {}).get(k, 0) for v in x[f:t])
        keys = {k for x in (b, a) for v in x for k in v.get(g, {}) if k not in ("openingStock", "closingStock")}
        for k in sorted(keys, key=lambda k: -s(b, k, 0, 25)):
            o, w = s(b, k, 12, 24), s(b, k, 0, 25)
            if max(w, s(a, k, 0, 25)) < 0.005 * s(b, "totalSources", 0, 25):
                continue
            print(f"  {g:8}{k:18}{o:>11,.0f}{pct(s(a, k, 12, 24), o)}{pct(s(a, k, 12, 24), s(b, k, 11, 23))}"
                  f"{pct(s(p, k, 12, 24), o)}{pct(s(m, k, 12, 24), o)} |{w:>11,.0f}{pct(s(a, k, 0, 25), w)}{pct(s(p, k, 0, 25), w)}{pct(s(m, k, 0, 25), w)}")
        c = lambda x: x[23].get(g, {}).get("closingStock", 0)
        print(f"  {g:8}{'stock, month 24':18}{c(b):>11,.0f}{pct(c(a), c(b))}        {pct(c(p), c(b))}{pct(c(m), c(b))} |")
