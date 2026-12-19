"""Compare hiringProbe.mts runs before (b-) and after (s-) smelters cut crews at low ingot prices
(docs/plan/iron-supply.md §26.8). Usage: python3 compare.py <raw dir> <out.json> [maps...]

Per map, over months 4-15 and in months 12 and 15:
- iron ingots poured by smelters (t/month) and iron ore smelted (t/month), summed over markets;
- the smelters' crew ÷ crew needed, and their hiring share;
- Iron Ingot stock at the markets that have an iron smelter, and their ingot price ÷ base value;
- Iron Ingot stock and price at the markets with no iron smelter, and how many of them have less than 1 t.
"""

import json
import sys


def load(path):
    rows = [json.loads(line) for line in open(path)]
    return rows[0], [row for row in rows[1:] if not row.get("header")]


def summary(rows, first=4):
    smelter_markets = sorted({s["market"] for row in rows for s in row["smelters"]})
    out = {"months": {}, "smelterMarkets": smelter_markets}
    window = [row for row in rows if row["month"] >= first]
    for row in rows:
        markets = row["markets"]
        poured = sum(m.get("poured", [0])[0] for m in markets.values())
        smelted = sum(m.get("smelted", [0])[0] for m in markets.values())
        smelters = row["smelters"]
        workers = sum(s["workers"] for s in smelters)
        required = sum(s["required"] for s in smelters)
        with_smelter = [markets[str(i)]["Iron Ingot"] for i in smelter_markets if str(i) in markets]
        without = [m["Iron Ingot"] for k, m in markets.items() if int(k) not in smelter_markets]
        out["months"][row["month"]] = {
            "poured": round(poured, 1),
            "smelted": round(smelted, 1),
            "crewShare": round(workers / required, 3) if required else None,
            "minHiringShare": round(min((s["hiringShare"] for s in smelters), default=1), 3),
            "meanHiringShare": round(sum(s["hiringShare"] for s in smelters) / len(smelters), 3) if smelters else None,
            "ingotStockSmelterMarkets": round(sum(v[0] for v in with_smelter), 1),
            "ingotPriceSmelterMarkets": round(sum(v[1] for v in with_smelter) / len(with_smelter), 3)
            if with_smelter
            else None,
            "ingotStockOtherMarkets": round(sum(v[0] for v in without), 1),
            "ingotPriceOtherMarkets": round(sum(v[1] for v in without) / len(without), 3) if without else None,
            "emptyOtherMarkets": sum(1 for v in without if v[0] < 1),
        }
    months = out["months"]
    keys = [m["month"] for m in window]

    def mean(key):
        values = [months[k][key] for k in keys if months[k][key] is not None]
        return round(sum(values) / len(values), 3) if values else None

    out["mean4to15"] = {
        key: mean(key)
        for key in (
            "poured",
            "smelted",
            "crewShare",
            "meanHiringShare",
            "ingotStockSmelterMarkets",
            "ingotPriceSmelterMarkets",
            "ingotStockOtherMarkets",
            "ingotPriceOtherMarkets",
            "emptyOtherMarkets",
        )
    }
    return out


def main():
    raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {}
    for seed in maps:
        result[seed] = {}
        for prefix in ("b", "s"):
            _, rows = load(f"{raw}/{prefix}-{seed}.jsonl")
            result[seed][prefix] = summary(rows)
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    for seed, runs in result.items():
        print(f"== {seed}")
        for key in runs["b"]["mean4to15"]:
            print(f"  {key:28s} {runs['b']['mean4to15'][key]!s:>10} -> {runs['s']['mean4to15'][key]!s:>10}")
        for month in (8, 12, 15):
            b, s = runs["b"]["months"].get(month), runs["s"]["months"].get(month)
            if b and s:
                print(
                    f"  m{month:<2} poured {b['poured']}->{s['poured']}  crew {b['crewShare']}->{s['crewShare']}"
                    f"  stock(smelter mkts) {b['ingotStockSmelterMarkets']}->{s['ingotStockSmelterMarkets']}"
                    f"  price {b['ingotPriceSmelterMarkets']}->{s['ingotPriceSmelterMarkets']}"
                    f"  other stock {b['ingotStockOtherMarkets']}->{s['ingotStockOtherMarkets']}"
                    f" empty {b['emptyOtherMarkets']}->{s['emptyOtherMarkets']}"
                )


main()
