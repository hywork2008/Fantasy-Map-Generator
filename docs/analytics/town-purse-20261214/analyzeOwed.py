"""Unpaid consignment against the treasury, for towns that end production empty and the others (tc rows).

Per map and year: the worth the market owed the town for its consigned goods already sold, when production ran and
at month end, against the town's smoothed monthly spend (`monthlySpend`) and its comfortable level; and the treasury
the town would have held had the market paid.
Usage: python3 analyzeOwed.py <raw dir> <prefix> <map> [<map> ...]  → prints JSON
"""

import json
import sys


def q(values, qs=(0.25, 0.5, 0.75)):
    values = sorted(values)
    return [round(values[min(len(values) - 1, int(p * len(values)))], 3) for p in qs] if values else []


def main():
    raw, prefix, *maps = sys.argv[1:]
    out = {}
    for name in maps:
        rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{name}.jsonl")][1:]
        years = {}
        for y in (1, 2, 3):
            groups = {"emptyLeaving": [], "others": []}
            for m in rows[(y - 1) * 12 : y * 12]:
                for t in m["towns"]:
                    at_start, after, left, spend, comfortable, month_end, owed_end, owed_prod = (
                        t[4], t[5], t[8], t[11], t[12], t[13], t[14], t[15])
                    key = "emptyLeaving" if after <= 0.01 and left > 0.001 else "others"
                    groups[key].append((at_start, spend, comfortable, month_end, owed_end, owed_prod))
            years[f"y{y}"] = {
                key: {
                    "n": len(g),
                    "owedAtProductionOverMonthlySpend": q([r[5] / r[1] for r in g if r[1] > 0]),
                    "owedAtProductionOverStartTreasury": q([r[5] / r[0] for r in g if r[0] > 0]),
                    "owedAtMonthEndOverComfortable": q([r[4] / r[2] for r in g if r[2] > 0]),
                    "monthEndOverComfortable": q([r[3] / r[2] for r in g if r[2] > 0]),
                    "monthEndPlusOwedOverComfortable": q([(r[3] + r[4]) / r[2] for r in g if r[2] > 0]),
                    "sumOwedAtMonthEnd": round(sum(r[4] for r in g)),
                    "sumMonthEnd": round(sum(r[3] for r in g)),
                }
                for key, g in groups.items()
            }
        out[name] = years
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
