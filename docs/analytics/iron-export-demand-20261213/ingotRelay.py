"""docs/plan/iron-distribution.md §5 J1 (I27): the Iron Ingot the markets without an iron smelter passed on (dealt out,
t/month, months 13-36) in two runs, by market, with the ingot dealt in. Usage: python3 ingotRelay.py <a.jsonl> <b.jsonl>
"""

import json
import sys
from collections import Counter


def relay(path):
    months = [json.loads(line) for line in open(path)][1:]
    window = [m for m in months if 13 <= m["month"] <= 36]
    smelters = {s["market"] for m in months for s in m["smelters"]}
    out, into = Counter(), Counter()
    for m in window:
        for key, row in m["trade"].items():
            name, pair, stage = key.split("|")
            if name != "Iron Ingot" or stage != "deal":
                continue
            exporter, importer = map(int, pair.split(">"))
            into[importer] += row["units"] / len(window)
            if exporter not in smelters:
                out[exporter] += row["units"] / len(window)
    return out, into


(a_out, a_in), (b_out, b_in) = relay(sys.argv[1]), relay(sys.argv[2])
print("passed on in total:", round(sum(a_out.values()), 1), "->", round(sum(b_out.values()), 1))
for market in sorted(set(a_out) | set(b_out), key=lambda i: -(a_out[i] + b_out[i])):
    print(f"  market {market}: out {a_out[market]:.2f} -> {b_out[market]:.2f}, in {a_in[market]:.2f} -> {b_in[market]:.2f}")
