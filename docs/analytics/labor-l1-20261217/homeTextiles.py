"""The farm households' home textile work before and after L1 (docs/plan/labor-per-good.md §10).

Reads laborProbe.mts rows and, per map, averages over the months given (default 7-12) the sum over the markets of
the home textile labour used and available (population points), the wardrobes and blankets made at home, and those
made from bought cloth.
Usage: python3 homeTextiles.py <raw dir> <out.json> <prefix>,<prefix> <seed>... [--months 7-12]
"""

import json
import sys

KEYS = {"lu": "laborUsed", "lc": "laborCapacity", "g": "garments", "bl": "blankets", "pg": "boughtClothGarments",
        "pb": "boughtClothBlankets"}


def read(path, months):
    totals = {name: 0.0 for name in KEYS.values()}
    count = 0
    with open(path) as handle:
        for line in handle:
            row = json.loads(line)
            if row.get("month") not in months:
                continue
            count += 1
            for market in row.get("markets", []):
                for key, name in KEYS.items():
                    totals[name] += market.get(key) or 0
    return {name: round(value / max(1, count), 3) for name, value in totals.items()}


def main():
    args = sys.argv[1:]
    months = range(7, 13)
    if "--months" in args:
        i = args.index("--months")
        low, high = args[i + 1].split("-")
        months = range(int(low), int(high) + 1)
        del args[i : i + 2]
    raw, output, prefixes, *seeds = args
    prefixes = prefixes.split(",")
    result = {}
    for seed in seeds:
        result[seed] = {prefix: read(f"{raw}/{prefix}-{seed}.jsonl", set(months)) for prefix in prefixes}
    with open(output, "w") as handle:
        json.dump(result, handle, indent=1)
        handle.write("\n")


if __name__ == "__main__":
    main()
