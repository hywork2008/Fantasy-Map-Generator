"""docs/plan/iron-supply.md §26.23: the laterite and chromite yields rescaled on load and the furnace capacity held to
the ores it smelts apart (k2-6) against n2-6 (iron-nickel-laterite-20261213), both with mines capped by their smelter
and smelters on ingot stock months 2-6. Copied from iron-nickel-laterite-20261213/compare.py.
Usage: python3 compare.py <raw dir> <out.json> [maps...]

Per map and run, the totals of iron-ore-hiring-20261213/compare.py summary(), and over months 13-36:
- per market with an iron smelter: its smelters' crew share, the ingots it poured (t/month) and its price;
- per market without iron works: the share of days without Iron Ingot (only the markets where the two runs differ
  by 0.05 or more are printed).
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
source = open(os.path.join(HERE, "..", "iron-ore-hiring-20261213", "compare.py")).read()
exec(source[: source.rindex("main()")])  # summary(), summarize() and the constants, without running compare.py

RUNS = ("n2-6", "k2-6")


def detail(path):
    header, months = load(path)
    window = [m for m in months if FIRST <= m["month"] <= LAST]
    days = sum(m["days"] for m in window)
    smelter_markets = sorted({s["market"] for m in months for s in m["smelters"]})
    iron = {m["i"] for m in header["markets"] if m["iron"]} | set(smelter_markets)
    empty = Counter()
    for m in window:
        for key, count in m["emptyDays"].items():
            name, market = key.split("|")
            if name == "Iron Ingot":
                empty[int(market)] += count / days
    no_iron = sorted({int(i) for m in window for i in m["markets"]["Iron Ingot"]} - iron)
    markets = summarize(path)["ironMarkets"]
    return {
        "ironMarkets": {i: {k: v[k] for k in ("crewShare", "poured", "price")} for i, v in markets.items()},
        "emptyByMarket": {i: round(empty[i], 3) for i in no_iron},
    }


def main():
    raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {}
    for seed in maps:
        result[seed] = {}
        for run in RUNS:
            path = f"{raw}/{run}-{seed}.jsonl"
            if os.path.exists(path):
                result[seed][run] = {**summary(path), **detail(path)}
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    for seed, runs in result.items():
        print(f"== {seed}")
        for run, r in runs.items():
            print(f"  {run:6s} " + str({k: v for k, v in r.items() if k not in ("ironMarkets", "emptyByMarket")}))
        if len(runs) < 2:
            continue
        a, b = (runs[run] for run in RUNS)
        for i in sorted(set(a["ironMarkets"]) | set(b["ironMarkets"]), key=int):
            print(f"  smelter market {i}: {a['ironMarkets'].get(i)} -> {b['ironMarkets'].get(i)}")
        for i, e in a["emptyByMarket"].items():
            f = b["emptyByMarket"].get(i, 0)
            if abs(f - e) >= 0.05:
                print(f"  empty market {i}: {e} -> {f}")


main()
