"""H17: the town households' purses before, between and after H13-H15 (docs/analytics/price-signal-20261221.md §9.2).

Usage: python3 townIncome.py <raw econ dir> <run,...> <seed>... [--top 12]
From econProbe.mts output, over the 36 months:
- the town household ledger (`urbanHousehold` kind) by channel;
- the heating fuel's share of the town households' spending: heating.fuel over the sum of every channel that takes
  money from the town households, the purse's surplus spending (`household.urbanSurplus`) included, against the
  Phelps Brown & Hopkins basket (fuel and light 7.5%, docs/plan/household-basket-scale.md);
- the towns' craft sales by good (`market.burgSale` and `craft.consign`, what the market pays the towns for what they
  made), and the towns' market purchases by good (`market.burgPurchase`), over the third year (months 25-36).
"""

import json
import sys
from collections import defaultdict


def main():
    args = sys.argv[1:]
    top = 12
    if "--top" in args:
        i = args.index("--top")
        top = int(args[i + 1])
        del args[i : i + 2]
    raw, runs, seeds = args[0], args[1].split(","), args[2:]
    out = {}
    for seed in seeds:
        res = {}
        names = {}
        for run in runs:
            ledger = defaultdict(float)
            sales = defaultdict(float)
            bought = defaultdict(float)
            with open(f"{raw}/{run}-{seed}.jsonl") as f:
                for line in f:
                    rec = json.loads(line)
                    if rec.get("header"):
                        names = {g[0]: g[1] for g in rec["goods"]}
                        continue
                    for key, v in rec["money"].items():
                        kind, channel = key.split("|", 1)
                        if kind == "urbanHousehold":
                            ledger[channel] += v
                    if not 25 <= rec["month"] <= 36:
                        continue
                    for gid, channels in rec["goodMoney"].items():
                        for channel, (amount, _units) in channels.items():
                            if channel in ("market.burgSale", "craft.consign"):
                                sales[int(gid)] -= amount
                            elif channel == "market.burgPurchase":
                                bought[int(gid)] += amount
            spent = -sum(v for v in ledger.values() if v < 0)
            res[run] = {
                "ledger": ledger,
                "heatingShare": -ledger.get("heating.fuel", 0) / spent if spent else None,
                "spent": spent,
                "sales": sales,
                "bought": bought,
            }
        first, last = res[runs[0]], res[runs[-1]]
        row = {
            run: {
                "net": round(sum(r["ledger"].values())),
                "spent": round(r["spent"]),
                "heatingShare": round(r["heatingShare"], 4),
                "workshopProfit": round(r["ledger"].get("craft.workshopProfit", 0)),
                "heating": round(r["ledger"].get("heating.fuel", 0)),
                "craftSalesY3": round(sum(r["sales"].values())),
                "townPurchasesY3": round(sum(r["bought"].values())),
            }
            for run, r in res.items()
        }
        diff = sorted(
            set(first["sales"]) | set(last["sales"]),
            key=lambda g: last["sales"].get(g, 0) - first["sales"].get(g, 0),
        )
        row["salesFalls"] = [
            (names.get(g, g), round(first["sales"].get(g, 0)), round(last["sales"].get(g, 0))) for g in diff[:top]
        ]
        row["salesRises"] = [
            (names.get(g, g), round(first["sales"].get(g, 0)), round(last["sales"].get(g, 0))) for g in diff[-5:][::-1]
        ]
        diff = sorted(
            set(first["bought"]) | set(last["bought"]),
            key=lambda g: last["bought"].get(g, 0) - first["bought"].get(g, 0),
        )
        row["purchaseRises"] = [
            (names.get(g, g), round(first["bought"].get(g, 0)), round(last["bought"].get(g, 0))) for g in diff[-8:][::-1]
        ]
        out[seed] = row
    json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
    print()


if __name__ == "__main__":
    main()
