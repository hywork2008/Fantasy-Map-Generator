"""docs/plan/iron-supply.md §26.15: mine crews by ore stock months (three settings) against by price, all with the
smelters on ingot stock months 2-6. Usage: python3 compare.py <raw dir> <out.json> [maps...]

Runs mp- (mines by price), m<start>-<floor>- (mines by ore stock months), u2-6- (2-6 with the ore demand only the
furnaces' monthly use, PROBE_ORE_USE_ONLY) from oreProbe.mts. Per map and run:
- year 3 (months 25-36): iron mine and smelter crew ÷ crew needed, Iron Ingot poured (t/month);
- Iron Ore stock at all markets and Iron Ingot stock at the smelter markets at months 12, 24, 36 (t);
- months 13-36: the iron-less markets' mean share of days without Iron Ingot, how many are without it on 30% or
  more, and the Iron Ingot dealt into them (t/month), from summarize() of iron-pile-20261213/pile.py.
"""

import json
import os
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
source = open(os.path.join(HERE, "..", "iron-pile-20261213", "pile.py")).read()
exec(source[: source.rindex("main()")])  # summarize(), load() and the constants, without running pile.py

RUNS = ("mp", "m2-6", "m3-12", "m6-24", "u2-6", "c2-6")


def share(items):
    required = sum(item["required"] for item in items)
    return round(sum(item["workers"] for item in items) / required, 3) if required else None


def summary(path):
    header, months = load(path)
    by_month = {m["month"]: m for m in months}
    smelter_markets = sorted({s["market"] for m in months for s in m["smelters"]})
    iron = {m["i"] for m in header["markets"] if m["iron"]} | set(smelter_markets)
    year3 = [m for m in months if 25 <= m["month"] <= 36]
    window = [m for m in months if 13 <= m["month"] <= 36]
    days = sum(m["days"] for m in window)
    empty = Counter()
    for m in window:
        for key, count in m["emptyDays"].items():
            name, market = key.split("|")
            if name == "Iron Ingot":
                empty[int(market)] += count / days
    no_iron = sorted({int(i) for m in window for i in m["markets"]["Iron Ingot"]} - iron)
    base = summarize(path)
    return {
        "mineCrew": share([x for m in year3 for x in m["mines"]]),
        "smelterCrew": share([x for m in year3 for x in m["smelters"]]),
        "poured": round(sum(sum(m["poured"].values()) for m in year3) / len(year3), 1),
        "orePile": [round(sum(v[0] for v in by_month[k]["ore"].values())) for k in (12, 24, 36)],
        "ingotPile": [
            round(sum(by_month[k]["markets"]["Iron Ingot"].get(str(i), [0, 0])[0] for i in smelter_markets))
            for k in (12, 24, 36)
        ],
        "meanEmpty": round(sum(empty[i] for i in no_iron) / len(no_iron), 3),
        "short": len(base["shortMarkets"]),
        "dealtIntoNoIron": base["dealtIntoNoIron"],
        "noIronStock": base["noIronStock"],
    }


def main():
    raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {
        seed: {run: summary(f"{raw}/{run}-{seed}.jsonl") for run in RUNS if os.path.exists(f"{raw}/{run}-{seed}.jsonl")}
        for seed in maps
    }
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    for seed, runs in result.items():
        print(f"== {seed}")
        for run, r in runs.items():
            print(f"  {run:6s} {r}")


main()
