"""docs/plan/iron-distribution.md §5 J-1.4 (case F-farm): the farm tool stock adds field labour where farm tools run
short (f5: `farmToolShortfallLabour` 0.5, the default; f0: 0, the same code without the extra labour; p5 and p0 the
same after option P1 of §5 J-1.5, the farms buying monthly with the town; pick with COMPARE_RUNS=p0,p5), with the farms'
yearly Tools target at `farmToolKgPerHectare` 0.1 kg a hectare. Both on farmToolProbe.mts. s2-6
(iron-export-demand-20261213, oreTradeProbe.mts, the code before F-farm) is read for the iron totals only.
Usage: python3 compare.py <raw dir> <s2-6 raw dir> <out.json> [maps...]

Per map and run:
- the iron totals of iron-ore-hiring-20261213/compare.py summary() (output t/month in months 25-36, ingot piles,
  share of days without Iron Ingot in the markets without iron works, months 13-36);
- farmStock: the farm tool stock weighted by cultivated hectares, at months 1, 12, 13, 24, 25 and 36 (it changes at
  the yearly settlement, the first month of each year), and its lowest market at month 36;
- toolBuys: by buyer (farm, state, industry, ironware, other) and year, Tools requested and bought (sets; a set is
  500 kg); with option P1 the farms buy inside "ironware", and farmMonthly gives their years (asked, bought) from
  `farmToolsYear`, the last one still open;
- farms (months 25-36, mean of the months): field labour needed, labour coverage weighted by cultivated hectares,
  harvest proxy (t, cultivated ha x yield x coverage), cultivated ha, rural adults (points);
- tools: share of market-days without Tools (months 13-36) and the mean Tools price over value;
- smelterStockMonths: the iron smelters' months of demand in their market's ingots (months 25-36, capped at 24);
- flowsYear3: with the probes that record flows (s5 on), each watched good's flows per month in months 25-36, by
  direction and category (e.g. Tools|source|burgCraft is the tools the smiths made). Pick s5 with COMPARE_RUNS=p5,s5.
"""

import json
import os
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
source = open(os.path.join(HERE, "..", "iron-ore-hiring-20261213", "compare.py")).read()
exec(source[: source.rindex("main()")])  # summary(), load() and the constants, without running compare.py

# Runs compared, the control first: f0,f5 (Tools bought once a year) or p0,p5 (option P1, bought monthly).
RUNS = tuple(os.environ.get("COMPARE_RUNS", "f0,f5").split(","))
BUYERS = ("farm", "state", "industry", "ironware", "other")


def farm_summary(path):
    header, months = load(path)
    at = {m["month"]: m for m in months}

    def weighted_stock(month):
        farms = month["farms"]
        area = sum(v[1] for v in farms.values())
        return round(sum(v[0] * v[1] for v in farms.values()) / area, 4) if area else None

    stock = {k: weighted_stock(at[k]) for k in (1, 12, 13, 24, 25, 36) if k in at}
    last = at.get(36) or months[-1]
    lowest = min(last["farms"].items(), key=lambda kv: kv[1][0])
    buys = {}
    for buyer in BUYERS:
        years = []
        for year in range(3):
            req = got = 0.0
            for m in months:
                if year * 12 < m["month"] <= (year + 1) * 12:
                    for row in m.get("toolBuys", {}).get(buyer, {}).values():
                        req += row[0]
                        got += row[1]
            years.append([round(req, 1), round(got, 2)])
        if any(r or g for r, g in years):
            buys[buyer] = years
    # Option P1: the farms' closed years (asked, bought), then the year still open at the last month.
    farm_years = []
    for m in months:
        closed = m.get("farmYearClosed") or {}
        if closed:
            farm_years.append([round(sum(v[0] for v in closed.values()), 1), round(sum(v[1] for v in closed.values()), 1)])
    if months[-1].get("farmYear"):
        open_year = months[-1]["farmYear"].values()
        farm_years.append([round(sum(v[0] for v in open_year), 1), round(sum(v[1] for v in open_year), 1)])
    if farm_years:
        buys["farmMonthly"] = farm_years
    year3 = [m for m in months if 25 <= m["month"] <= 36]
    totals = defaultdict(float)
    for m in year3:
        area = sum(v[1] for v in m["farms"].values())
        totals["labour"] += sum(v[2] for v in m["farms"].values()) / len(year3)
        totals["coverage"] += (sum(v[3] * v[1] for v in m["farms"].values()) / area if area else 1) / len(year3)
        totals["harvest"] += sum(v[4] for v in m["farms"].values()) / len(year3)
        totals["hectares"] += area / len(year3)
        totals["adults"] += sum(v[5] for v in m["farms"].values()) / len(year3)
    window = [m for m in months if 13 <= m["month"] <= 36]
    days = sum(m["days"] for m in window)
    markets = {int(i) for m in window for i in m["markets"]["Tools"]}
    empty = Counter()
    for m in window:
        for key, count in m["emptyDays"].items():
            name, market = key.split("|")
            if name == "Tools":
                empty[int(market)] += count
    prices = [v[1] for m in window for v in m["markets"]["Tools"].values() if v[1] > 0]
    # Flows of the watched goods (probes from §5 J-1.6 step 1 on), months 25-36 per month, by good|direction|category.
    flow_totals = defaultdict(float)
    for m in year3:
        for key, units in (m.get("flows") or {}).items():
            good, direction, category, _ = key.split("|")
            flow_totals[f"{good}|{direction}|{category}"] += units / len(year3)
    smelters = [x for m in year3 for x in m["smelters"]]
    return {
        "flowsYear3": {k: round(v, 1) for k, v in sorted(flow_totals.items())},
        "smelterStockMonths": round(sum(min(x["stockMonths"], 24) for x in smelters) / len(smelters), 2)
        if smelters
        else None,
        "farmStock": stock,
        "lowestStock36": [int(lowest[0]), lowest[1][0]],
        "toolBuys": buys,
        "farms": {
            "labour": round(totals["labour"]),
            "coverage": round(totals["coverage"], 4),
            "harvestT": round(totals["harvest"]),
            "hectares": round(totals["hectares"]),
            "adults": round(totals["adults"]),
        },
        "tools": {
            "emptyShare": round(sum(empty.values()) / (days * len(markets)), 3) if markets else None,
            "priceRatio": round(sum(prices) / len(prices), 3) if prices else None,
        },
        "stockByMarket36": {int(k): v[0] for k, v in last["farms"].items()},
        "harvestByMarket": {
            int(k): round(sum(m["farms"][k][4] for m in year3) / len(year3)) for k in last["farms"]
        },
    }


def main():
    raw, base_raw, output, *maps = sys.argv[1:]
    maps = maps or ["2101", "2103", "2104", "2113"]
    result = {}
    for seed in maps:
        result[seed] = {}
        base = f"{base_raw}/s2-6-{seed}.jsonl"
        if os.path.exists(base):
            result[seed]["s2-6"] = summary(base)
        for run in RUNS:
            path = f"{raw}/{run}-{seed}.jsonl"
            if os.path.exists(path):
                result[seed][run] = {**summary(path), **farm_summary(path)}
    json.dump(result, open(output, "w"), ensure_ascii=False, indent=1)
    for seed, runs in result.items():
        print(f"== {seed}")
        for run, r in runs.items():
            keys = (
                "poured",
                "mineCrew",
                "smelterCrew",
                "smelterStockMonths",
                "ingotPile",
                "meanEmpty",
                "short",
                "farmStock",
                "lowestStock36",
                "farms",
                "tools",
            )
            print(f"  {run:5s} " + json.dumps({k: r[k] for k in keys if k in r}, ensure_ascii=False))
            for buyer, years in r.get("toolBuys", {}).items():
                print(f"        buys {buyer:8s} {years}")
            flows = r.get("flowsYear3") or {}
            if flows:
                print("        flows/month y3 " + json.dumps(flows, ensure_ascii=False))
        if all(run in runs for run in RUNS):
            a, b = (runs[run] for run in RUNS)
            diffs = {
                i: (a["harvestByMarket"].get(i, 0), b["harvestByMarket"][i], b["stockByMarket36"][i])
                for i in b["harvestByMarket"]
                if a["harvestByMarket"].get(i) and abs(b["harvestByMarket"][i] / a["harvestByMarket"][i] - 1) >= 0.02
            }
            print(f"  harvest {RUNS[0]} -> {RUNS[1]} (2%+), stock36: {diffs}")


main()
