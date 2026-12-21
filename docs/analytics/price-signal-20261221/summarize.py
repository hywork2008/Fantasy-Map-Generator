"""Summarize priceProbe.mts output (docs/analytics/price-signal-20261221.md).

Usage: python3 summarize.py <raw dir> <prefix> <seed>... [--from 25] [--to 36] [--trace market,...]
For each seed, the third-year months (or the range given), averaged over market-months:
- Charcoal by markets with and without a smelter: the smiths' floor Charcoal, the demand the pricing counted and its
  terms, the stock before pricing, the demand/stock ratio, the implied target, the local bias multiplier, the price
  over value and over the Wood cost of a sack;
- Iron Ingots by markets with and without iron works, split by the stock before pricing (< 1 t or not): demand and its
  terms, stock, the target (value x (demand + 5) / (stock + 5), floor 0.25, ceiling 3), the price before and after the
  move and after the local bias, and the price after the month (after trade).
"""

import json
import sys
from collections import defaultdict

RATE = 0.4
LAPLACE = 5


def load(path):
    with open(path) as f:
        lines = [json.loads(line) for line in f if line.strip()]
    return lines[0], lines[1:]


def mean(xs):
    xs = list(xs)
    return sum(xs) / len(xs) if xs else float("nan")


def median(xs):
    xs = sorted(xs)
    if not xs:
        return float("nan")
    n = len(xs)
    return xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2


def implied_target(prev, relaxed):
    return prev + (relaxed - prev) / RATE


def main():
    args = sys.argv[1:]
    first, last, trace = 25, 36, []
    if "--from" in args:
        i = args.index("--from")
        first = int(args[i + 1])
        del args[i : i + 2]
    if "--to" in args:
        i = args.index("--to")
        last = int(args[i + 1])
        del args[i : i + 2]
    if "--trace" in args:
        i = args.index("--trace")
        trace = [int(x) for x in args[i + 1].split(",")]
        del args[i : i + 2]
    raw, prefix, seeds = args[0], args[1], args[2:]
    out = {}
    for seed in seeds:
        header, months = load(f"{raw}/{prefix}-{seed}.jsonl")
        values = header["values"]
        charcoal_value, ingot_value = values["charcoal"], values["ingot"]
        wood_per_sack = float(next(iter(header["charcoalRecipes"][0].values())))
        smelters, iron = set(header["smelters"]), set(header["iron"])
        ch = defaultdict(lambda: defaultdict(list))
        ig = defaultdict(lambda: defaultdict(list))
        traces = defaultdict(list)
        per_head = []
        for rec in months:
            if not first <= rec["month"] <= last:
                continue
            for p in rec["passes"]:
                per_head.append(sum(p["charcoalPerHead"]))
                for k, m in p["markets"].items():
                    mid = int(k)
                    row = rec["rows"].get(k, {})
                    c, g, w = m["c"], m["i"], m["w"]
                    # Charcoal
                    group = "smelter" if mid in smelters else "noSmelter"
                    d = c["household"] + c["yard"] + c["ironware"]
                    floor = sum(row.get("floorCharcoal", {}).values())
                    x = ch[group]
                    x["floor"].append(floor)
                    x["pricingDemand"].append(d)
                    x["household"].append(c["household"])
                    x["stock"].append(c["stock"])
                    x["ratio"].append((d + LAPLACE) / (c["stock"] + LAPLACE))
                    x["ratioWithFloor"].append((d + floor + LAPLACE) / (c["stock"] + LAPLACE))
                    if c["relaxed"]:
                        x["target/value"].append(implied_target(c["prev"], c["relaxed"]) / charcoal_value)
                        x["bias"].append(c["price"] / c["relaxed"])
                    x["price/value"].append(c["price"] / charcoal_value)
                    wood_cost = w["price"] * wood_per_sack
                    x["woodCost/value"].append(wood_cost / charcoal_value)
                    x["price/woodCost"].append(c["price"] / wood_cost if wood_cost else float("nan"))
                    x["made"].append(row.get("charcoalMade", 0))
                    # Ingots
                    ingot_group = ("iron" if mid in iron else "noIron") + ("<1t" if g["stock"] < 1 else ">=1t")
                    base = g["baseValue"] or ingot_value
                    target = min(3 * base, max(0.25 * base, base * (g["demand"] + LAPLACE) / (g["stock"] + LAPLACE)))
                    y = ig[ingot_group]
                    y["demand"].append(g["demand"])
                    y["calibrated"].append(g["calibrated"])
                    y["state"].append(g["state"])
                    y["household"].append(g["household"])
                    y["exports"].append(g["exports"])
                    y["floorIngot"].append(sum(row.get("floorIngot", {}).values()))
                    y["stock"].append(g["stock"])
                    y["target/value"].append(target / base)
                    y["prev/value"].append(g["prev"] / base)
                    if g["relaxed"]:
                        y["relaxed/value"].append(g["relaxed"] / base)
                        y["bias"].append(g["price"] / g["relaxed"])
                    y["price/value"].append(g["price"] / base)
                    after = rec["after"].get(k)
                    if after:
                        y["afterMonth/value"].append(after[3] / base)
                    y["n"].append(1)
                    if mid in trace:
                        traces[mid].append(
                            {
                                "month": rec["month"],
                                "stock": g["stock"],
                                "demand": g["demand"],
                                "target": round(target / base, 2),
                                "prev": round(g["prev"] / base, 2),
                                "relaxed": round((g["relaxed"] or 0) / base, 2),
                                "price": round(g["price"] / base, 2),
                                "after": round(after[3] / base, 2) if after else None,
                                "afterStock": after[2] if after else None,
                                "deals": row.get("ingotDeals"),
                            }
                        )

        def summarize(groups):
            res = {}
            for name, cols in groups.items():
                res[name] = {"marketMonths": len(cols["price/value"])}
                for col, xs in cols.items():
                    if col == "n":
                        continue
                    res[name][col] = round(mean(xs), 4)
                    if col in ("bias", "price/value", "ratio"):
                        res[name][col + "Median"] = round(median(xs), 4)
            return res

        out[seed] = {
            "charcoalPerHeadFactor": round(mean(per_head), 6),
            "charcoal": summarize(ch),
            "ingot": summarize(ig),
            "trace": traces,
        }
    json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
    print()


if __name__ == "__main__":
    main()
