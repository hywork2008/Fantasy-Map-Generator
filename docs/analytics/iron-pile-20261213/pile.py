"""docs/plan/iron-supply.md §26.10.1, items 2 and 3, from pileProbe.mts runs before (b-, smelters keep their crew)
and after (s-, smelters cut their crew at low ingot prices). Usage: python3 pile.py <raw dir> <out.json> [maps...]

Over months 13-36 (years 2 and 3, when the crews have been cut) per map and run:
- shortMarkets: markets without iron works that are empty of Iron Ingot on 30% or more of the days;
- intoNoIron: Iron Ingot dealt into the markets without iron works (t/month), and the stages the tries of those pairs
  stopped at (tries/month), by exporter;
- ironMarkets: per market with an iron smelter, the ingots it poured, bought in and sold out (t/month), its stock at
  month 12 and 36, the local use left over (poured + in - out - stock change), its price over value, and its
  smelters' crew share, hiring share and the price they hire at.
"""

import json
import sys
from collections import Counter, defaultdict

FIRST, LAST = 13, 36
ENDS = ("shipmentRule", "orgReach", "noHouse", "noRoute", "unprofitable", "belowFlowBudget", "noCapital",
        "noTransport", "noBuyerCash", "routeNotViable", "quoteUnprofitable")


def load(path):
    lines = [json.loads(line) for line in open(path)]
    return lines[0], lines[1:]


def ingot(month, market):
    return month["markets"]["Iron Ingot"].get(str(market), [0, 0])


def summarize(path):
    header, months = load(path)
    window = [m for m in months if FIRST <= m["month"] <= LAST]
    n = len(window)
    days = sum(m["days"] for m in window)
    smelter_markets = sorted({s["market"] for m in months for s in m["smelters"]})
    iron = {m["i"] for m in header["markets"] if m["iron"]} | set(smelter_markets)
    markets = sorted({int(i) for m in months for i in m["markets"]["Iron Ingot"]})

    empty = Counter()
    for m in window:
        for key, count in m["emptyDays"].items():
            name, market = key.split("|")
            if name == "Iron Ingot":
                empty[int(market)] += count / days
    short = sorted((i for i in markets if i not in iron and empty[i] >= 0.3), key=lambda i: -empty[i])

    deal_in = Counter()  # by importer
    deal_out = Counter()  # by exporter
    into_no_iron_by_exporter = defaultdict(lambda: {"dealt": 0.0, "stages": Counter()})
    stages_into_no_iron = Counter()
    stages_into_short = Counter()
    for m in window:
        for key, row in m["trade"].items():
            name, pair, stage = key.split("|")
            if name != "Iron Ingot":
                continue
            exporter, importer = map(int, pair.split(">"))
            if stage == "deal":
                deal_in[importer] += row["units"] / n
                deal_out[exporter] += row["units"] / n
            if importer in iron:
                continue
            entry = into_no_iron_by_exporter[exporter]
            if stage == "deal":
                entry["dealt"] += row["units"] / n
            if stage.split(":")[0] in ENDS or stage in ("pair", "deal"):
                entry["stages"][stage] += row["n"] / n
                stages_into_no_iron[stage] += row["n"] / n
                if importer in short:
                    stages_into_short[stage] += row["n"] / n

    def stock_at(month, market):
        row = next((m for m in months if m["month"] == month), None)
        return row["markets"]["Iron Ingot"].get(str(market), [0, 0])[0] if row else None

    iron_markets = {}
    for market in smelter_markets:
        poured = sum(m["poured"].get(str(market), 0) for m in window) / n
        start, end = stock_at(FIRST - 1, market), stock_at(LAST, market)
        change = (end - start) / n if start is not None and end is not None else 0
        smelters = [s for m in window for s in m["smelters"] if s["market"] == market]
        required = sum(s["required"] for s in smelters)
        iron_markets[market] = {
            "poured": round(poured, 1),
            "in": round(deal_in[market], 1),
            "out": round(deal_out[market], 1),
            "stock12": start,
            "stock36": end,
            "localUse": round(poured + deal_in[market] - deal_out[market] - change, 1),
            "price": round(sum(m["markets"]["Iron Ingot"].get(str(market), [0, 0])[1] for m in window) / n, 3),
            "crewShare": round(sum(s["workers"] for s in smelters) / required, 3) if required else None,
            "hiringShare": round(sum(s["hiringShare"] for s in smelters) / len(smelters), 3) if smelters else None,
            "ratioHired": round(sum(s["ingotRatioHired"] for s in smelters) / len(smelters), 3) if smelters else None,
        }

    no_iron = [i for i in markets if i not in iron]
    return {
        "shortMarkets": {i: round(empty[i], 2) for i in short},
        "noIronStock": round(sum(sum(ingot(m, i)[0] for i in no_iron) for m in window) / n, 1),
        "noIronPrice": round(sum(sum(ingot(m, i)[1] for i in no_iron) / len(no_iron) for m in window) / n, 3),
        "dealtIntoNoIron": round(sum(deal_in[i] for i in no_iron), 1),
        "stagesIntoNoIron": {k: round(v, 1) for k, v in stages_into_no_iron.most_common()},
        "stagesIntoShort": {k: round(v, 1) for k, v in stages_into_short.most_common()},
        "intoNoIronByExporter": {
            e: {"dealt": round(v["dealt"], 1), "stages": {k: round(c, 1) for k, c in v["stages"].most_common(6)}}
            for e, v in sorted(into_no_iron_by_exporter.items(), key=lambda kv: -kv[1]["dealt"])
            if v["dealt"] > 0.05 or e in iron
        },
        "ironMarkets": iron_markets,
    }


def main():
    raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {seed: {p: summarize(f"{raw}/{p}-{seed}.jsonl") for p in ("b", "s")} for seed in maps}
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    for seed, runs in result.items():
        print(f"== {seed}")
        for p in ("b", "s"):
            r = runs[p]
            print(f" [{p}] short {r['shortMarkets']}")
            print(f"     no-iron stock {r['noIronStock']} price {r['noIronPrice']} dealt in {r['dealtIntoNoIron']}")
            print(f"     stages into no-iron {r['stagesIntoNoIron']}")
            print(f"     stages into short {r['stagesIntoShort']}")
            for e, v in list(r["intoNoIronByExporter"].items())[:6]:
                print(f"     from {e}: {v}")
            for mkt, v in r["ironMarkets"].items():
                print(f"     iron market {mkt}: {v}")


main()
