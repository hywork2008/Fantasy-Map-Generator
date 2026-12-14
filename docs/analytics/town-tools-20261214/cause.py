"""Why towns buy only part of their Tools (iron-distribution.md §5「J-1.10 の次に決めること」1), from
townToolsCauseProbe.mts. By year and map: the town's sets asked, what the shared stock cut, what the treasury cut, the
sets bought; the farms' sets asked; the Tools made and every other flow by category.
Usage (repo root): python3 cause.py <raw dir> <prefix> <out.json> <seed>...
"""
import collections
import json
import sys

raw, prefix, out_path, seeds = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
result = {}
for seed in seeds:
    rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")][1:]
    years = {}
    for r in rows:
        y = (r["month"] - 1) // 12 + 1
        a = years.setdefault(y, collections.defaultdict(float))
        for mid, (asked, farm, stock, after, treasury, price, bought) in r["purchases"].items():
            a["townAsked"] += asked
            a["farmAsked"] += farm
            a["cutByStock"] += asked - after
            a["cutByTreasury"] += max(0, after - bought)
            a["bought"] += bought
            if after - bought > 1e-6:
                a["treasuryShortMonths"] += 1
            a["marketMonths"] += 1
            if stock <= 0.05:
                a["emptyStockMonths"] += 1
        for k, v in r["flows"].items():
            _, good, direction, category = k.split("|")
            a[f"{good}|{direction}|{category}"] += v
    result[seed] = {y: {k: round(v, 1) for k, v in sorted(a.items())} for y, a in years.items()}
json.dump(result, open(out_path, "w"), indent=1)
for seed, years in result.items():
    print(f"== {seed}")
    for y, a in years.items():
        made = sum(v for k, v in a.items() if k.startswith("Tools|source") and "importArrival" not in k)
        print(
            f"  year {y}: town asked {a['townAsked']:.0f}, cut by stock {a['cutByStock']:.0f}, by treasury {a['cutByTreasury']:.0f}, "
            f"bought {a['bought']:.0f} ({a['bought'] / max(1, a['townAsked']):.0%}); farms asked {a['farmAsked']:.0f}; "
            f"Tools made {made:.0f}; empty stock {a.get('emptyStockMonths', 0):.0f}/{a['marketMonths']:.0f} market-months, treasury short {a.get('treasuryShortMonths', 0):.0f}"
        )
    last = years[max(years)]
    print("   Tools flows (year 3): " + ", ".join(f"{k[6:]} {v:.0f}" for k, v in last.items() if k.startswith("Tools|")))
