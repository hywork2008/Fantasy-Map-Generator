#!/usr/bin/env python3
"""Compare two measure.mts runs of one map (docs/analytics/grain-phantom-trade-20261202.md).

  python3 docs/analytics/grain-phantom-trade-20261202/compare.py <current.json> <nograin.json>

Prints, at months 1, 6, 12, 18 and 25: the people, what the granaries hold, the staple's price across the markets,
the towns' and the farms' grain supply against need, the food stress counters and the money by account kind; then the
25 months' staple moves on the Grain row and in the granaries by step and channel, side by side.
"""
import json
import sys
from collections import defaultdict


def load(path):
    return json.load(open(path))


def pct(a, b):
    return f"{(b - a) / a * 100:+.2f}%" if a else "—"


def main(cur_path, new_path):
    cur, new = load(cur_path), load(new_path)
    months = min(len(cur["monthly"]), len(new["monthly"]))
    for m in [1, 6, 12, 18, 25]:
        if m > months:
            continue
        a, b = cur["monthly"][m - 1], new["monthly"][m - 1]
        print(f"== month {m}")
        print(f"  people total {a['population']['total']:,.0f} -> {b['population']['total']:,.0f} ({pct(a['population']['total'], b['population']['total'])})")
        print(f"  granary {a['granaryTotal']:,.0f} -> {b['granaryTotal']:,.0f} ({pct(a['granaryTotal'], b['granaryTotal'])})")
        sa, sb = a["staplePrice"], b["staplePrice"]
        print(f"  staple price mean {sa['mean']} -> {sb['mean']}, median {sa['median']} -> {sb['median']}, max {sa['max']} -> {sb['max']}, cv {sa['cv']} -> {sb['cv']}")
        fa, fb = a["food"], b["food"]
        for side in ("rural", "urban"):
            ra = fa[f"{side}Supplied"] / fa[f"{side}Need"] if fa[f"{side}Need"] else 0
            rb = fb[f"{side}Supplied"] / fb[f"{side}Need"] if fb[f"{side}Need"] else 0
            print(f"  {side} supplied/need {ra:.4f} -> {rb:.4f}")
        print(f"  urban budget gap {fa['urbanBudgetGap']:,.0f} -> {fb['urbanBudgetGap']:,.0f}, stock gap {fa['urbanStockGap']:,.0f} -> {fb['urbanStockGap']:,.0f}")
        print(f"  stress {a['stress']} -> {b['stress']}")
        moved = {k: (a["money"][k], b["money"].get(k, 0)) for k in a["money"]}
        print("  money " + ", ".join(f"{k} {pct(x, y)}" for k, (x, y) in moved.items() if abs(y - x) > 0.005 * max(1, abs(x))))
    print("== staple moves over the months (current -> no Grain in general trade)")
    totals = defaultdict(lambda: [0.0, 0.0])
    for index, run in enumerate((cur, new)):
        for month in run["monthly"][:months]:
            for kind in ("rowMoves", "granaryMoves"):
                for row in month[kind]:
                    totals[(kind[:-5], row["step"], row["channel"], row["good"])][index] += row["net"]
    for key, (x, y) in sorted(totals.items(), key=lambda kv: -max(abs(kv[1][0]), abs(kv[1][1])))[:30]:
        print(f"  {key[0]:8s} {key[1]:32s} {key[2]:26s} {key[3]:12s} {x:12,.0f} {y:12,.0f}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
