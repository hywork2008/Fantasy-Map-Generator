"""docs/plan/iron-distribution.md §5 J1 (I27): per market without an iron smelter that holds or takes Iron Ore, months
13-36 of an oreTradeProbe.mts output: whether it has an iron mine, its mean ore stock and stock at month 36 (t), mean
price over value, mean pricing demand (`rawGoodDemand`), and the ore dealt in and out (t/month) by trade stage kind.
Usage: python3 oreMarkets.py <s2-6-<seed>.jsonl>
"""

import json
import sys
from collections import Counter

lines = [json.loads(line) for line in open(sys.argv[1])]
months = lines[1:]
window = [m for m in months if 13 <= m["month"] <= 36]
n = len(window)
smelters = {s["market"] for m in months for s in m["smelters"]}
mines = {x["market"] for m in months for x in m["mines"]}
dealt_in, dealt_out = Counter(), Counter()
for m in window:
    for key, row in m["trade"].items():
        name, pair, stage = key.split("|")
        if name != "Iron Ore" or stage != "deal":
            continue
        exporter, importer = map(int, pair.split(">"))
        dealt_in[importer] += row["units"] / n
        dealt_out[exporter] += row["units"] / n
print("market mine stock stock36 price demand in out")
for market in sorted({int(k) for k in months[-1]["ore"]} - smelters):
    rows = [m["ore"].get(str(market), [0, 0, 0]) for m in window]
    stock = sum(r[0] for r in rows) / n
    if stock < 1 and dealt_in[market] < 0.05:
        continue
    price = sum(r[1] for r in rows) / n
    demand = sum(r[2] for r in rows) / n
    print(market, "mine" if market in mines else "-", round(stock, 1), months[-1]["ore"][str(market)][0],
          round(price, 2), round(demand, 2), round(dealt_in[market], 2), round(dealt_out[market], 2))
