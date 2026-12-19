"""Year-by-year comparison of hiringProbe.mts runs before (b-) and after (s-) smelters cut crews at low ingot
prices (docs/plan/iron-supply.md §26.9.1, item 1: does the pile of ingots and ore stop within 36 months).
Usage: python3 compare_years.py <raw dir> <out.json> [maps...]

Per map and per simulated year (months 1-12, 13-24, 25-36), monthly means of:
- ingots poured and ore smelted by the iron smelters (t);
- smelter and mine crew ÷ crew needed;
- Iron Ingot and Iron Ore stock (t) and price ÷ base value at the markets with an iron smelter;
- Iron Ingot stock and price at the markets with none, and how many of them hold less than 1 t;
and the stocks at the end of each year (months 12, 24, 36).
"""

import json
import sys


def load(path):
    rows = [json.loads(line) for line in open(path)]
    return [row for row in rows if not row.get("header")]


def month_row(row, smelter_markets):
    markets = row["markets"]
    smelters, mines = row["smelters"], row["mines"]
    inside = [markets[str(i)] for i in smelter_markets if str(i) in markets]
    outside = [m for k, m in markets.items() if int(k) not in smelter_markets]

    def share(items):
        required = sum(item["required"] for item in items)
        return sum(item["workers"] for item in items) / required if required else None

    def avg(values):
        return sum(values) / len(values) if values else None

    return {
        "poured": sum(m.get("poured", [0])[0] for m in markets.values()),
        "smelted": sum(m.get("smelted", [0])[0] for m in markets.values()),
        "smelterCrew": share(smelters),
        "mineCrew": share(mines),
        "ingotStockIn": sum(m["Iron Ingot"][0] for m in inside),
        "ingotPriceIn": avg([m["Iron Ingot"][1] for m in inside]),
        "oreStockIn": sum(m["Iron Ore"][0] for m in inside),
        "orePriceIn": avg([m["Iron Ore"][1] for m in inside]),
        "ingotStockOut": sum(m["Iron Ingot"][0] for m in outside),
        "ingotPriceOut": avg([m["Iron Ingot"][1] for m in outside]),
        "emptyOut": sum(1 for m in outside if m["Iron Ingot"][0] < 1),
    }


def summary(rows):
    smelter_markets = sorted({s["market"] for row in rows for s in row["smelters"]})
    months = {row["month"]: month_row(row, smelter_markets) for row in rows}
    years = {}
    for year in (1, 2, 3):
        keys = [m for m in range(12 * year - 11, 12 * year + 1) if m in months]
        if not keys:
            continue
        mean = {}
        for key in months[keys[0]]:
            values = [months[m][key] for m in keys if months[m][key] is not None]
            mean[key] = round(sum(values) / len(values), 3) if values else None
        end = months[keys[-1]]
        mean["end"] = {k: round(end[k], 3) for k in ("ingotStockIn", "oreStockIn", "ingotStockOut", "emptyOut")}
        years[year] = mean
    return {"smelterMarkets": smelter_markets, "years": years}


def main():
    raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {seed: {p: summary(load(f"{raw}/{p}-{seed}.jsonl")) for p in ("b", "s")} for seed in maps}
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    keys = list(result[maps[0]]["b"]["years"][1].keys())
    keys.remove("end")
    for seed, runs in result.items():
        print(f"== {seed}")
        for key in keys:
            cells = []
            for year in sorted(runs["b"]["years"]):
                b, s = runs["b"]["years"][year][key], runs["s"]["years"][year][key]
                cells.append(f"y{year} {b!s:>8} -> {s!s:>8}")
            print(f"  {key:14s} " + " | ".join(cells))
        for year in sorted(runs["b"]["years"]):
            print(f"  end y{year}: {runs['b']['years'][year]['end']} -> {runs['s']['years'][year]['end']}")


main()
