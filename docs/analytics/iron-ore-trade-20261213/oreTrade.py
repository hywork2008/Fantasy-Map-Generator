"""docs/plan/iron-supply.md §26.18: where the Iron Ore trade takes ore. Usage: python3 oreTrade.py <file.jsonl>

From oreTradeProbe.mts over months 13-36, per market without an iron smelter that holds Iron Ore: the ore dealt in
(t/month) and from whom, its ore stock (mean and month 36), price over value and pricing demand (`rawGoodDemand`);
and over all Iron Ore pairs, the stages the tries stopped at.
"""

import json
import sys
from collections import Counter, defaultdict

lines = [json.loads(line) for line in open(sys.argv[1])]
header, months = lines[0], lines[1:]
window = [m for m in months if 13 <= m["month"] <= 36]
n = len(window)
smelters = {s["market"] for m in months for s in m["smelters"]}
mines = {x["market"] for m in months for x in m["mines"]}
dealt_in, dealt_out, sources, stages = Counter(), Counter(), defaultdict(Counter), Counter()
for m in window:
    for key, row in m["trade"].items():
        name, pair, stage = key.split("|")
        if name != "Iron Ore":
            continue
        exporter, importer = map(int, pair.split(">"))
        stages[(importer in smelters, stage)] += row["n"] / n
        if stage == "deal":
            dealt_in[importer] += row["units"] / n
            dealt_out[exporter] += row["units"] / n
            sources[importer][exporter] += row["units"] / n


def mean(market, index):
    return sum(m["ore"].get(str(market), [0, 0, 0])[index] for m in window) / n


print("markets without an iron smelter, by ore dealt in (t/month):")
for market in sorted({*dealt_in, *(int(k) for k in window[-1]["ore"])} - smelters, key=lambda i: -dealt_in[i]):
    if dealt_in[market] < 0.05 and mean(market, 0) < 5:
        continue
    print(
        f"  {market:3d} in {dealt_in[market]:5.2f} from {dict((e, round(v, 2)) for e, v in sources[market].most_common(3))}"
        f" stock {mean(market, 0):6.1f} (m36 {window[-1]['ore'].get(str(market), [0])[0]:6.1f})"
        f" price {mean(market, 1):.2f} demand {mean(market, 2):5.2f} mine {market in mines}"
    )
print("markets with one, ore dealt in and out:")
for market in sorted(smelters):
    print(f"  {market:3d} in {dealt_in[market]:5.2f} out {dealt_out[market]:5.2f} stock {mean(market, 0):6.1f} demand {mean(market, 2):5.2f}")
print("stages (importer has a smelter, stage): tries/month")
for (has, stage), count in sorted(stages.items(), key=lambda kv: -kv[1])[:16]:
    print(f"  {has!s:5s} {stage:28s} {count:7.1f}")
