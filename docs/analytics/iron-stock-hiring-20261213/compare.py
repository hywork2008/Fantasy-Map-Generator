"""docs/plan/iron-supply.md §26.13: smelter crews by ingot stock months, three settings, against by price and no cut.
Usage: python3 compare.py <pile raw dir> <stock raw dir> <out.json> [maps...]

Runs: b- and s- from iron-pile-20261213 (no cut; by price, 6-month mean), k<start>-<floor>- from stockProbe.mts.
Summaries per map and run use summarize() of iron-pile-20261213/pile.py (months 13-36), plus over months 25-36:
the ingots poured (t/month), the smelters' crew share and the ingot stock at the smelter markets at months 12, 24, 36.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
source = open(os.path.join(HERE, "..", "iron-pile-20261213", "pile.py")).read()
exec(source[: source.rindex("main()")])  # summarize(), load() and the constants, without running pile.py

RUNS = ("b", "s", "k2-6", "k3-12", "k6-24")


def year3(path):
    _, months = load(path)
    smelter_markets = sorted({s["market"] for m in months for s in m["smelters"]})
    window = [m for m in months if 25 <= m["month"] <= 36]
    smelters = [s for m in window for s in m["smelters"]]
    required = sum(s["required"] for s in smelters)

    def stock(month):
        row = next(m for m in months if m["month"] == month)
        return round(sum(row["markets"]["Iron Ingot"].get(str(i), [0, 0])[0] for i in smelter_markets))

    return {
        "poured": round(sum(sum(m["poured"].values()) for m in window) / len(window), 1),
        "crew": round(sum(s["workers"] for s in smelters) / required, 3) if required else None,
        "pile": [stock(12), stock(24), stock(36)],
    }


def main():
    pile_raw, stock_raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {}
    for seed in maps:
        result[seed] = {}
        for run in RUNS:
            path = f"{pile_raw if run in ('b', 's') else stock_raw}/{run}-{seed}.jsonl"
            if not os.path.exists(path) or '"month":36,' not in open(path).read():
                continue
            summary = summarize(path)
            result[seed][run] = {**year3(path), **summary}
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    for seed, runs in result.items():
        print(f"== {seed}")
        for run, r in runs.items():
            print(
                f"  {run:6s} poured {r['poured']:6} crew {r['crew']} pile {r['pile']} short {len(r['shortMarkets'])}"
                f" {r['shortMarkets']} noIronStock {r['noIronStock']} dealtIn {r['dealtIntoNoIron']}"
            )
        for run, r in runs.items():
            crews = {m: v["crewShare"] for m, v in r["ironMarkets"].items()}
            print(f"  {run:6s} crew by market (13-36) {crews}")


main()
