"""Summarise charcoalProbe.mts output (docs/analytics/smith-charcoal-20261220.md).

Usage: python3 summarize.py <raw dir> <prefix> <seed>...
Per map, a month's mean over the recorded months, for markets with and without a working smelter: the towns' Charcoal
floor and what they made, the Charcoal the smiths' goods took, the months the market's Charcoal was under 0.5 sacks
after production, Charcoal and Wood price over value (mean of the markets), the planning diagnostics of Charcoal, and
the Charcoal deals.
"""

import json
import sys
from collections import defaultdict

raw, prefix = sys.argv[1], sys.argv[2]
for seed in sys.argv[3:]:
    lines = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")]
    head, months = lines[0], lines[1:]
    n = len(months)
    smelters = set(head["smelters"])
    groups = {"smelter": defaultdict(float), "noSmelter": defaultdict(float)}
    markets = set()
    for m in months:
        markets |= set(m["markets"])
    for key in markets:
        g = groups["smelter" if int(key) in smelters else "noSmelter"]
        g["markets"] += 1
        for m in months:
            stock, cprice, _, wprice = m["markets"][key]
            g["cPrice"] += cprice / n
            g["wPrice"] += wprice / n
            g["emptyMonths"] += (1 if stock < 0.5 else 0) / n
            row = m["rows"].get(key)
            if not row:
                continue
            g["floor"] += row["start"] / n
            g["made"] += row["made"] / n
            g["burned"] += sum(row["burned"].values()) / n
            for k, v in row["planning"].items():
                g[f"plan:{k}"] += v / n
            d = row["deals"].get("Charcoal", [0, 0])
            g["dealsIn"] += d[0] / n
    print(f"== {seed}")
    for name, g in groups.items():
        k = g["markets"] or 1
        plans = {key[5:]: round(v, 1) for key, v in sorted(g.items(), key=lambda x: -x[1]) if key.startswith("plan:")}
        print(
            f"  {name}: markets {int(g['markets'])}, floor {g['floor']:.1f} made {g['made']:.1f}"
            f" ({g['made'] / g['floor']:.0%} of floor), smiths burned {g['burned']:.1f}, empty market-months"
            f" {g['emptyMonths']:.1f}, Charcoal price {g['cPrice'] / k:.2f} Wood {g['wPrice'] / k:.2f} (x value),"
            f" deals in {g['dealsIn']:.1f}, planning {plans}"
            if g["floor"]
            else f"  {name}: markets {int(g['markets'])}, smiths burned {g['burned']:.1f}, Charcoal price {g['cPrice'] / k:.2f}"
            f" Wood {g['wPrice'] / k:.2f}, planning {plans}"
        )
