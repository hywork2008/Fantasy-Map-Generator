"""§26.5 of docs/plan/iron-supply.md: per market, Iron Ingot stock, price over value and share of days empty (months
4 on), before and after 案V1a; and for the markets holding the most, the pairs they offered (as exporter) with the
stage where most tries stopped and, for the flow budget, the side that was smallest.
Usage: python3 markets.py <before reachProbe dir> <after reachProbe dir> <seed> [<seed> ...] > markets.json
"""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

FIRST_MONTH = 4
TOP = 4
ENDS = ("shipmentRule", "orgReach", "noHouse", "noRoute", "unprofitable", "belowFlowBudget", "noCapital",
        "noTransport", "noBuyerCash", "routeNotViable", "quoteUnprofitable")


def summarize(path):
    lines = [json.loads(line) for line in open(path)]
    header, months = lines[0], [m for m in lines[1:] if m["month"] >= FIRST_MONTH]
    info = {m["i"]: m for m in header["markets"]}
    days = sum(m["days"] for m in months)
    n = len(months)
    stock, price, empty = Counter(), Counter(), Counter()
    for m in months:
        for market, (s, p) in m["markets"]["Iron Ingot"].items():
            stock[int(market)] += s / n
            price[int(market)] += p / n
        for key, count in m["emptyDays"].items():
            name, market = key.split("|")
            if name == "Iron Ingot":
                empty[int(market)] += count / days
    markets = {
        i: {"iron": info[i]["iron"], "stock": round(stock[i], 1), "priceOverValue": round(price[i], 2),
            "emptyShare": round(empty[i], 2)}
        for i in sorted(stock)
    }
    out_pairs = defaultdict(lambda: {"stages": Counter(), "units": 0.0, "binding": Counter(), "km": 0})
    for m in months:
        for key, row in m["trade"].items():
            name, pair, stage = key.split("|")
            if name != "Iron Ingot":
                continue
            p = out_pairs[pair]
            p["stages"][stage] += row["n"]
            p["km"] = row["km"] or p["km"]
            if stage == "deal":
                p["units"] += row["units"]
            if stage == "belowFlowBudget":
                p["binding"].update(row.get("binding", {}))
    top = sorted((i for i in markets if markets[i]["iron"]), key=lambda i: -markets[i]["stock"])[:TOP]
    exporters = {}
    for i in top:
        offers = []
        for pair, p in out_pairs.items():
            exporter, importer = map(int, pair.split(">"))
            if exporter != i:
                continue
            ends = Counter({s: c for s, c in p["stages"].items() if s.split(":")[0] in ENDS})
            offers.append({"to": importer, "toEmptyShare": markets.get(importer, {}).get("emptyShare"),
                           "km": p["km"], "tries": p["stages"]["pair"],
                           "stoppedMostly": ends.most_common(1)[0][0] if ends else None,
                           "dealUnitsPerMonth": round(p["units"] / n, 2), "binding": dict(p["binding"])})
        offers.sort(key=lambda o: -(o["toEmptyShare"] or 0))
        exporters[i] = {"market": markets[i], "offers": offers}
    return {"markets": markets, "topIronMarkets": exporters}


before, after = Path(sys.argv[1]), Path(sys.argv[2])
print(json.dumps({seed: {"before": summarize(before / f"r-{seed}.jsonl"), "after": summarize(after / f"r-{seed}.jsonl")}
                  for seed in sys.argv[3:]}, ensure_ascii=False, indent=1))
