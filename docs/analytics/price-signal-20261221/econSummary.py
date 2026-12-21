"""Summarize econProbe.mts runs side by side (docs/analytics/price-signal-20261221.md §8).

Usage: python3 econSummary.py <raw dir> <run,...> <seed>... [--from 25] [--to 36] [--top 12]
Each run is a file prefix (before, mid, after). Per seed and run, over the months given (third year by default):
- prices: per good, the mean over markets and months of price / value; across goods, their median, the share below
  0.5 and above 1.5, and the mean spread between markets (per good and month, standard deviation / mean of the
  price over the markets that hold the good or price it);
- trade: deals, units and value (the deal events' value) summed over goods, per month;
- money at the last month and its change over the months given: market cash, town treasuries, town household purses,
  farm families' wealth;
- production: units made per month, priced at the goods' values;
- the smiths' goods and Charcoal made per month, Charcoal outside smelter markets;
- Iron Ingots in markets without ingot works: price / value, price / landed-cost floor, market-months with under
  1 t in stock, and the Ingots traded per month.
With --top, the goods whose mean price / value moved most between the first and the last run.
"""

import json
import statistics
import sys
from collections import defaultdict


def load(path):
    with open(path) as f:
        lines = [json.loads(line) for line in f if line.strip()]
    return lines[0], lines[1:]


def summarize(path, first, last):
    header, months = load(path)
    goods = {g[0]: (g[1], g[2]) for g in header["goods"]}
    ingot = next(i for i, (n, _) in goods.items() if n == "Iron Ingot")
    ingot_value = goods[ingot][1]
    works = set(header["ingotWorks"])
    smelters = set(header["smelters"])
    ratio = defaultdict(list)
    spread = defaultdict(list)
    trade = [0, 0.0, 0.0]
    deals_by_good = defaultdict(float)
    produced_value = 0.0
    smith = defaultdict(float)
    charcoal_out = 0.0
    ingot_ratio, ingot_landed, ingot_empty, ingot_n, ingot_traded = [], [], 0, 0, 0.0
    n = 0
    start_money = end_money = None
    for rec in months:
        if rec["month"] == first - 1:
            start_money = money_totals(rec)
        if not first <= rec["month"] <= last:
            continue
        n += 1
        end_money = money_totals(rec)
        by_good = defaultdict(list)
        for mid, m in rec["markets"].items():
            for gid, (price, stock) in m["goods"].items():
                gid = int(gid)
                if gid not in goods or not goods[gid][1] or price <= 0:
                    continue
                by_good[gid].append(price / goods[gid][1])
            if int(mid) not in works:
                row = m["goods"].get(str(ingot))
                if row:
                    ingot_n += 1
                    ingot_ratio.append(row[0] / ingot_value)
                    if row[1] < 1:
                        ingot_empty += 1
                    floor = (rec.get("landed") or {}).get(mid)
                    if floor:
                        ingot_landed.append(row[0] / floor)
        for gid, xs in by_good.items():
            ratio[gid].append(statistics.fmean(xs))
            if len(xs) > 1:
                mean = statistics.fmean(xs)
                if mean > 0:
                    spread[gid].append(statistics.pstdev(xs) / mean)
        for gid, (count, units, value) in rec["deals"].items():
            trade[0] += count
            trade[1] += units
            trade[2] += value
            deals_by_good[int(gid)] += value
        for gid, units in rec["produced"].items():
            gid = int(gid)
            if gid in goods:
                produced_value += units * goods[gid][1]
        for mid, row in rec["smith"].items():
            for name, lots in row.items():
                smith[name] += lots
                if name == "Charcoal" and int(mid) not in smelters:
                    charcoal_out += lots
        for mid, (bought, sold) in rec["ingotDeals"].items():
            ingot_traded += bought
    means = {gid: statistics.fmean(xs) for gid, xs in ratio.items()}
    values = sorted(means.values())
    money = {k: round(v, 0) for k, v in (end_money or {}).items()}
    if start_money and end_money:
        money.update({f"{k}Change": round(end_money[k] - start_money[k], 0) for k in end_money})
    return {
        "prices": {
            "goods": len(values),
            "medianPrice/value": round(statistics.median(values), 3),
            "shareBelow0.5": round(sum(v < 0.5 for v in values) / len(values), 3),
            "shareAbove1.5": round(sum(v > 1.5 for v in values) / len(values), 3),
            "meanSpreadBetweenMarkets": round(statistics.fmean(statistics.fmean(xs) for xs in spread.values()), 3),
        },
        "tradePerMonth": {"deals": round(trade[0] / n, 1), "units": round(trade[1] / n, 0), "value": round(trade[2] / n, 0)},
        "money": money,
        "producedValuePerMonth": round(produced_value / n, 0),
        "smithPerMonth": {k: round(v / n, 1) for k, v in sorted(smith.items())},
        "charcoalOutsideSmeltersPerMonth": round(charcoal_out / n, 1),
        "ingotNoWorks": {
            "price/value": round(statistics.fmean(ingot_ratio), 3) if ingot_ratio else None,
            "price/landedFloor": round(statistics.fmean(ingot_landed), 3) if ingot_landed else None,
            "emptyShare": round(ingot_empty / ingot_n, 3) if ingot_n else None,
            "tradedPerMonth": round(ingot_traded / n, 1),
        },
        "_means": means,
        "_names": {gid: name for gid, (name, _) in goods.items()},
        "_dealValue": {gid: v / n for gid, v in deals_by_good.items()},
    }


def money_totals(rec):
    totals = defaultdict(float)
    for m in rec["markets"].values():
        for key in ("cash", "townTreasury", "townHouseholds", "rural"):
            totals[key] += m[key]
    return totals


def main():
    args = sys.argv[1:]
    opts = {"--from": 25, "--to": 36, "--top": 0}
    for key in list(opts):
        if key in args:
            i = args.index(key)
            opts[key] = int(args[i + 1])
            del args[i : i + 2]
    raw, runs, seeds = args[0], args[1].split(","), args[2:]
    out = {}
    for seed in seeds:
        res = {run: summarize(f"{raw}/{run}-{seed}.jsonl", opts["--from"], opts["--to"]) for run in runs}
        row = {run: {k: v for k, v in r.items() if not k.startswith("_")} for run, r in res.items()}
        if opts["--top"]:
            a, b = res[runs[0]], res[runs[-1]]
            names = b["_names"]
            moves = [
                (names[g], round(a["_means"][g], 3), round(b["_means"][g], 3))
                for g in b["_means"]
                if g in a["_means"] and a["_means"][g] > 0
            ]
            moves.sort(key=lambda x: x[2] / x[1])
            row["priceFalls"] = moves[: opts["--top"]]
            row["priceRises"] = moves[-opts["--top"] :][::-1]
        out[seed] = row
    json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
    print()


if __name__ == "__main__":
    main()
