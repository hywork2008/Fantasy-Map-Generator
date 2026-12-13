"""docs/plan/iron-distribution.md §5 J-1: the markets without iron works of the four maps, with their culture type, biome,
main livelihood, town people and State's ironToolsAndDraftAnimals stage (markets-<seed>.jsonl from marketGeography.mts),
joined with their share of days without Iron Ingot over months 13-36 of I27 (s2-6, iron-export-demand-20261213).
Usage: python3 joinEmpty.py <raw dir of I27>
"""

import json
import os
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
rows = []
for seed in ("2101", "2103", "2104", "2113"):
    geo = {g["market"]: g for g in map(json.loads, open(os.path.join(HERE, f"markets-{seed}.jsonl")))}
    months = [json.loads(line) for line in open(os.path.join(sys.argv[1], f"s2-6-{seed}.jsonl"))][1:]
    window = [m for m in months if 13 <= m["month"] <= 36]
    days = sum(m["days"] for m in window)
    smelters = {s["market"] for m in months for s in m["smelters"]}
    empty = defaultdict(float)
    for m in window:
        for key, count in m["emptyDays"].items():
            name, market = key.split("|")
            if name == "Iron Ingot":
                empty[int(market)] += count / days
    for market, g in geo.items():
        if g["ironWorks"] or market in smelters:
            continue
        main = max(g["livelihood"].items(), key=lambda kv: kv[1])[0] if g["livelihood"] else "none"
        rows.append((seed, market, round(empty[market], 2), g["cultureType"], g["biome"], main, g["townPeople"], g["ironTools"]))
rows.sort(key=lambda r: -r[2])
print("map market empty cultureType biome livelihood townPeople ironTools")
for r in rows:
    print(*r)
by_type = defaultdict(list)
for r in rows:
    by_type[r[3]].append(r[2])
print("\nby culture type: markets, mean empty, short (>=0.3)")
for k, v in sorted(by_type.items(), key=lambda kv: -sum(kv[1]) / len(kv[1])):
    print(k, len(v), round(sum(v) / len(v), 3), sum(1 for x in v if x >= 0.3))
