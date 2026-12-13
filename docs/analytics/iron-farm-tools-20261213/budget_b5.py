"""docs/plan/iron-distribution.md §5 J-1.7 option B1: what holds the farms' Tools back in the b5 runs (farmToolProbe.mts).
Per map, months 25-36, a month's mean over the markets with farmland:
- asked and bought: the farms' sets (the month's change of `farmToolsYear`; the first month of a year starts again);
- payable: sets the goods part of the farm families' town budget would pay at the Tools price (`ruralBudget`, read at
  the month's end, so the coming month's budget), capped at what they asked;
- markets by limit: budget (payable < asked), and of the rest, those with the Tools stock empty some day of the month;
- made: the Tools the smiths made (flow Tools|source|burgCraft), and the smiths' Tools constraints by count.
Usage: python3 budget_b5.py <raw dir> [run] [maps...]
"""
import json
import sys
from collections import Counter, defaultdict

raw = sys.argv[1]
run = sys.argv[2] if len(sys.argv) > 2 else "b5"
maps = sys.argv[3:] or ["2101", "2103", "2104", "2113"]
out = {}
for seed in maps:
    months = [json.loads(line) for line in open(f"{raw}/{run}-{seed}.jsonl")][1:]
    prev = {}
    rows = defaultdict(float)
    limits = Counter()
    constraints = Counter()
    n = 0
    for m in months:
        year = m.get("farmYear") or {}
        month_in_year = (m["month"] - 1) % 12
        if 25 <= m["month"] <= 36:
            n += 1
            empty = {k.split("|")[1] for k, c in m["emptyDays"].items() if k.startswith("Tools|") and c > 0}
            for market, (asked_year, bought_year) in year.items():
                before = prev.get(market, [0, 0]) if month_in_year else [0, 0]
                asked = asked_year - before[0]
                bought = bought_year - before[1]
                if not asked > 0:
                    continue
                budget, purse, price = (m.get("ruralBudget") or {}).get(market, [0, 0, 0])
                payable = min(asked, budget / price) if price > 0 else 0
                rows["asked"] += asked
                rows["bought"] += bought
                rows["payable"] += payable
                rows["budget"] += budget
                rows["spent"] += bought * price
                if payable + 1e-6 < asked:
                    limits["budget"] += 1
                elif market in empty:
                    limits["toolsEmpty"] += 1
                else:
                    limits["other"] += 1
            for key, units in (m.get("flows") or {}).items():
                if key.startswith("Tools|source|burgCraft|"):
                    rows["made"] += units
            for market in (m.get("production") or {}).values():
                for row in market["rows"]:
                    if row["good"] == "Tools":
                        for c in row["constraints"]:
                            constraints[c] += row["count"]
        prev = {k: list(v) for k, v in year.items()}
    out[seed] = {
        **{k: round(v / n, 1) for k, v in rows.items()},
        "spentShareOfBudget": round(rows["spent"] / rows["budget"], 4) if rows["budget"] else None,
        "marketMonthsByLimit": dict(limits),
        "toolsConstraints": dict(constraints.most_common(8)),
    }
    print(seed, json.dumps(out[seed], ensure_ascii=False))
json.dump(out, open(f"budget-{run}.json", "w"), ensure_ascii=False, indent=1)
