"""Compare priceProbe.mts runs before and after the Charcoal floor demand (docs/analytics/price-signal-20261221.md §4).

Usage: python3 compare.py <before dir>/<prefix> <after dir>/<prefix> <seed>... [--from 25] [--to 36]
Per seed and run, monthly means over the months given:
- markets without a smelter: the Charcoal the towns made, their floor, the price over value and over the Wood cost;
- every market: the smiths' goods made (lots) and the share of their start lots (lots = floor Ingots ÷ Ingots a lot).
"""

import json
import sys
from collections import defaultdict


def load(path):
    with open(path) as f:
        lines = [json.loads(line) for line in f if line.strip()]
    return lines[0], lines[1:]


def run(path, first, last):
    header, months = load(path)
    smelters = set(header["smelters"])
    ingot_per_lot = header["ingotPerLot"]
    wood_per_sack = float(next(iter(header["charcoalRecipes"][0].values())))
    charcoal_value = header["values"]["charcoal"]
    n = 0
    made = floor = 0.0
    prices, over_wood = [], []
    smith_made = defaultdict(float)
    smith_lots = defaultdict(float)
    for rec in months:
        if not first <= rec["month"] <= last:
            continue
        n += 1
        for k, m in rec["passes"][0]["markets"].items():
            row = rec["rows"].get(k, {})
            for good, units in row.get("floorIngot", {}).items():
                if ingot_per_lot.get(good):
                    smith_lots[good] += units / ingot_per_lot[good]
            for good, lots in row.get("smithMade", {}).items():
                smith_made[good] += lots
            if int(k) in smelters:
                continue
            made += row.get("charcoalMade", 0)
            floor += sum(row.get("floorCharcoal", {}).values())
            prices.append(m["c"]["price"] / charcoal_value)
            wood_cost = m["w"]["price"] * wood_per_sack
            if wood_cost:
                over_wood.append(m["c"]["price"] / wood_cost)
    mean = lambda xs: sum(xs) / len(xs) if xs else float("nan")
    return {
        "charcoalMade": round(made / n, 1),
        "charcoalFloor": round(floor / n, 1),
        "charcoalMadeShare": round(made / floor, 3) if floor else None,
        "charcoalPrice/value": round(mean(prices), 3),
        "charcoalPrice/woodCost": round(mean(over_wood), 3),
        "smithMade": {g: round(v / n, 2) for g, v in sorted(smith_made.items())},
        "smithMadeShare": {g: round(smith_made[g] / v, 3) for g, v in sorted(smith_lots.items()) if v},
    }


def main():
    args = sys.argv[1:]
    first, last = 25, 36
    if "--from" in args:
        i = args.index("--from")
        first = int(args[i + 1])
        del args[i : i + 2]
    if "--to" in args:
        i = args.index("--to")
        last = int(args[i + 1])
        del args[i : i + 2]
    before, after, seeds = args[0], args[1], args[2:]
    out = {s: {"before": run(f"{before}-{s}.jsonl", first, last), "after": run(f"{after}-{s}.jsonl", first, last)} for s in seeds}
    json.dump(out, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
