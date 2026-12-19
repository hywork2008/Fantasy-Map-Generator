"""docs/plan/iron-distribution.md §5 J1 (I27): ore and ingot exports counted in the pricing demand only where a mine or
furnace works them (s2-6, oreTradeProbe.mts) against k2-6 (iron-chromite-20261213, oreProbe.mts), both with mines
capped by their smelter and smelters on ingot stock months 2-6. Copied from iron-chromite-20261213/compare.py, adding
per run the Iron Ore of the markets without an iron smelter: their stock at months 12, 24 and 36 (t), mean price over
value, and (s2-6 only, the probe that records the ore trade) the ore dealt into them (t/month), months 13-36.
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

RUNS = ("k2-6", "s2-6")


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
    smelters = set(smelter_markets)
    no_smelter = sorted({int(i) for m in months for i in m["ore"]} - smelters)
    at = {m["month"]: m for m in months}
    ore_stock = [round(sum(at[k]["ore"].get(str(i), [0])[0] for i in no_smelter)) for k in (12, 24, 36) if k in at]
    ore_price = [m["ore"].get(str(i), [0, 0])[1] for m in window for i in no_smelter if m["ore"].get(str(i), [0])[0] > 0]
    dealt = 0.0
    for m in window:
        for key, row in m["trade"].items():
            name, pair, stage = key.split("|")
            if name == "Iron Ore" and stage == "deal" and int(pair.split(">")[1]) in smelters:
                continue
            if name == "Iron Ore" and stage == "deal":
                dealt += row["units"] / len(window)
    return {
        "noSmelterOre": {
            "stock": ore_stock,
            "priceRatio": round(sum(ore_price) / len(ore_price), 3) if ore_price else None,
            "dealtIn": round(dealt, 1),
        },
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
