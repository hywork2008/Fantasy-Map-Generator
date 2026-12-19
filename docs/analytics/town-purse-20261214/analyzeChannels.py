"""Summarise moneyChannelsProbe rows (docs/plan/town-purse-intra-month.md §4 item 2).

Per map and year: each account kind's channels in and out summed over the year (largest first), and per month the
markets' cash, lendable cash and claims by kind.
Usage: python3 analyzeChannels.py <raw dir> <prefix> <kind> <map> [<map> ...]  → prints JSON
"""

import json
import sys
from collections import defaultdict


def load(path):
    with open(path) as f:
        return [row for row in map(json.loads, f) if not row.get("header")]


def main():
    raw, prefix, kind, *maps = sys.argv[1:]
    result = {}
    for name in maps:
        months = load(f"{raw}/{prefix}-{name}.jsonl")
        years = {}
        for y in (1, 2, 3):
            sel = [m for m in months if (y - 1) * 12 < m["month"] <= y * 12]
            if not sel:
                continue
            sums = defaultdict(lambda: [0.0, 0.0])
            for m in sel:
                for key, (into, out) in m["channels"].items():
                    k, channel = key.split("|", 1)
                    if k != kind:
                        continue
                    sums[channel][0] += into
                    sums[channel][1] += out
            net = sorted(((c, round(i), round(o), round(i - o)) for c, (i, o) in sums.items()), key=lambda r: r[3])
            years[f"y{y}"] = {
                "in": round(sum(r[1] for r in net)),
                "out": round(sum(r[2] for r in net)),
                "channels[name,in,out,net]": [list(r) for r in net if r[1] or r[2]],
            }
        claims = []
        for m in months:
            by = defaultdict(float)
            for market in m["markets"]:
                for k, v in market[3].items():
                    by[k] += v
            cash = sum(x[1] for x in m["markets"])
            lend = sum(x[2] for x in m["markets"])
            claims.append([m["month"], round(cash), round(lend), {k: round(v) for k, v in sorted(by.items())}])
        result[name] = {"years": years, "markets[month,cash,lendable,claims]": claims}
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
