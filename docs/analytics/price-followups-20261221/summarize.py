"""Summarize followProbe.mts runs (docs/analytics/price-followups-20261221.md). Third year (months 25-36).

Usage: python3 summarize.py <raw dir> <run>[,<run>...] <seed>... [--section h19,h20,h21,h22]
- h19: the towns' fuel: people, Wood piles of heat a head a year (m3 = x10), what they paid a head a year and in wheat kg
  (Wood value 1 = one grain unit of 465 kg), the heating share of the town households' spending over the 36 months
  (as price-signal-20261221/townIncome.py), the Wood price over its value.
- h20: Leather, Tallow and Rennet: price over value (market-month median and mean, stock-weighted), stock in months of
  the town target, the towns' Leather purchases and workshop profit (36 months), Boots and Leather Goods prices.
- h21: Lead Ingot and White sand: short market-months (stock at the pricing pass below one month of priced demand),
  where the short markets stand (made there or not), their trade stages as importers, and the year's balance entries.
- h22: Horseshoes and Tools: the floor a month and what stopped it, read on the town's first plan with lots to make.
"""

import json
import sys
from collections import Counter, defaultdict
from statistics import median

WHEAT_KG_PER_VALUE = 465


def load(path):
    with open(path) as f:
        header = json.loads(f.readline())
        recs = [json.loads(line) for line in f]
    return header, recs


def year3(recs):
    return [r for r in recs if 25 <= r["month"] <= 36]


def h19(header, recs):
    ids = {n: (i, v) for i, n, v in header["goods"]}
    wood, wood_value = ids["Wood"]
    lots = demand = paid = 0.0
    prices = []
    for r in year3(recs):
        for m in r["markets"].values():
            fuel = m.get("townFuel")
            if fuel:
                lots += fuel[0]
                demand += fuel[1]
                paid += fuel[2]
            g = m["goods"].get(str(wood))
            if g and fuel and fuel[0] > 0:
                prices.append((g[0] / wood_value, fuel[0]))
    ledger = defaultdict(float)
    for r in recs:
        for key, v in r["money"].items():
            kind, channel = key.split("|", 1)
            if kind == "urbanHousehold":
                ledger[channel] += v
    spent = -sum(v for v in ledger.values() if v < 0)
    people_months = lots * 1000
    w = sum(p[1] for p in prices)
    return {
        "townPeople": round(people_months / 12),
        "woodPilesHeadYear": round(demand / lots * 12 / 1000, 4) if lots else None,
        "m3HeadYear": round(demand / lots * 12 / 1000 * 10, 2) if lots else None,
        "paidHeadYear": round(paid / people_months * 12, 4) if lots else None,
        "paidWheatKgHeadYear": round(paid / people_months * 12 * WHEAT_KG_PER_VALUE, 1) if lots else None,
        "heatingShare36": round(-ledger.get("heating.fuel", 0) / spent, 4) if spent else None,
        "woodPriceOverValue": round(sum(p * x for p, x in prices) / w, 3) if w else None,
    }


def h20(header, recs):
    ids = {n: (i, v) for i, n, v in header["goods"]}
    out = {}
    for name in ["Leather", "Tallow", "Rennet", "Boots", "Leather Goods"]:
        if name not in ids:
            continue
        gid, value = ids[name]
        ratios, cover = [], []
        pw = w = 0.0
        for r in year3(recs):
            for m in r["markets"].values():
                g = m["goods"].get(str(gid))
                target = m.get("byproductTargets", {}).get(str(gid))
                if not g:
                    continue
                if name in ("Leather", "Tallow", "Rennet") and not target:
                    continue
                ratios.append(g[0] / value)
                pw += g[0] * g[1]
                w += g[1]
                if target:
                    cover.append(g[1] / target)
        if not ratios:
            continue
        out[name] = {
            "priceMedian": round(median(ratios), 2),
            "priceMean": round(sum(ratios) / len(ratios), 2),
            "priceStockWeighted": round(pw / w / value, 2) if w else None,
            "stockMonthsMedian": round(median(cover), 2) if cover else None,
        }
    leather = str(ids["Leather"][0])
    bought = 0.0
    for r in year3(recs):
        ch = r["goodMoney"].get(leather, {})
        bought += ch.get("market.burgPurchase", [0, 0])[0]
    ledger = defaultdict(float)
    for r in recs:
        for key, v in r["money"].items():
            kind, channel = key.split("|", 1)
            if kind == "urbanHousehold":
                ledger[channel] += v
    out["townLeatherPurchasesY3"] = round(bought)
    out["workshopProfit36"] = round(ledger.get("craft.workshopProfit", 0))
    out["townHouseholdNet36"] = round(sum(ledger.values()))
    last = recs[-1]
    out["townHouseholdPurse36"] = round(sum(m["townHouseholds"] for m in last["markets"].values()))
    return out


def h21(header, recs):
    ids = {n: (i, v) for i, n, v in header["goods"]}
    out = {}
    for name in ["Lead Ingot", "White sand"]:
        gid = str(ids[name][0])
        short = total = 0
        makers = set()
        made = Counter()
        short_by_market = Counter()
        months_by_market = Counter()
        stages_short = Counter()
        stages_all = Counter()
        for r in year3(recs):
            for mid, units in r.get("shortMade", {}).get(gid, {}).items():
                makers.add(mid)
                made[mid] += units
        for r in year3(recs):
            for mid, byGood in r["pricing"].items():
                if gid not in byGood:
                    continue
                demand, stock = byGood[gid]
                total += 1
                months_by_market[mid] += 1
                is_short = stock < demand
                if is_short:
                    short += 1
                    short_by_market[mid] += 1
                for stage, n in r["stages"].get(gid, {}).get(mid, {}).items():
                    stages_all[stage] += n
                    if is_short:
                        stages_short[stage] += n
        short_makers = sum(n for mid, n in short_by_market.items() if mid in makers)
        bal = next((r["balance"].get(gid) for r in recs if r["month"] == 36 and "balance" in r), None)
        out[name] = {
            "shortShare": round(short / total, 3) if total else None,
            "marketMonths": total,
            "shortInMakingMarkets": short_makers,
            "makingMarkets": len(makers),
            "madePerMonth": round(sum(made.values()) / 12, 2),
            "stagesWhenShort": {k: round(v / 12, 2) for k, v in stages_short.most_common(12)},
            "stagesAll": {k: round(v / 12, 2) for k, v in stages_all.most_common(12)},
            "balance36": bal,
        }
    return out


def h22(header, recs):
    names = {str(i): n for i, n, _ in header["goods"]}
    out = {}
    for good, label in [(108, "Horseshoes"), (107, "Tools")]:
        reasons = Counter()
        floor = 0.0
        for r in year3(recs):
            for t in r.get("smithTrace", []):
                if t["good"] != good:
                    continue
                target = t["target0"]
                floor += target
                plan = t["plan"]
                if plan is None:
                    reasons["no plan with lots (labour or target gone)"] += target - t["made"]
                    reasons["made"] += t["made"]
                    continue
                reasons["made"] += t["made"]
                short = max(0.0, target - t["made"])
                if short <= 1e-6:
                    continue
                if not plan["ok"]:
                    lacking = [names.get(k, k) for k, (have, need) in plan["shelves"].items() if have < need - 1e-6]
                    if lacking:
                        reasons["plan failed: shelf short " + "+".join(sorted(lacking))] += short
                    else:
                        reasons["plan failed: " + (",".join(sorted(plan["added"])) or "-")] += short
                    continue
                last = t["last"]
                if last is None:
                    reasons["plan ok, no make"] += short
                elif last["made"] <= 1e-6 and last["treasury"] <= 0.01:
                    reasons["cut: town purse empty"] += short
                elif last["made"] >= last["maxYield"] * 0.98:
                    reasons["cut: shelves ran out"] += short
                elif last["laborBudget"] <= 1e-6:
                    reasons["cut: labour budget 0"] += short
                else:
                    reasons["cut: other"] += short
        out[label] = {
            "floorPerMonth": round(floor / 12, 2),
            "reasons": {k: [round(v / 12, 2), round(v / floor, 3) if floor else None] for k, v in reasons.most_common()},
        }
    return out


def main():
    args = sys.argv[1:]
    sections = ["h19", "h20", "h21", "h22"]
    if "--section" in args:
        i = args.index("--section")
        sections = args[i + 1].split(",")
        del args[i : i + 2]
    raw, runs, seeds = args[0], args[1].split(","), args[2:]
    result = {}
    for seed in seeds:
        for run in runs:
            try:
                header, recs = load(f"{raw}/{run}-{seed}.jsonl")
            except FileNotFoundError:
                continue
            row = {}
            for s in sections:
                if s == "h22" and not header.get("traceSmith"):
                    continue
                row[s] = globals()[s](header, recs)
            result[f"{run}-{seed}"] = row
    json.dump(result, sys.stdout, indent=1, ensure_ascii=False)
    print()


if __name__ == "__main__":
    main()
