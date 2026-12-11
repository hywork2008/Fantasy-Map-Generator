"""textile-base-* against textile-after-* (textileProbe.mts output): months 25-36 means.

For wardrobes and blankets, town and country: supplied ÷ need, bought in the market ÷ need, money paid, and the
gaps by cause ÷ need; rural home work and commissions; market stock.
Usage: python3 compareTextile.py <raw dir> > compareTextile.json
"""

import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
MAPS = ["2101", "2103", "2104", "2113"]
FROM = 25


def summarize(path):
    months = [json.loads(line) for line in path.open()][1:]
    body = [m for m in months if m["month"] >= FROM]
    n = len(body)
    out = {"months": len(months)}
    for item in ["garments", "blankets"]:
        row = {}
        for side in ["town", "country"]:
            total = {k: sum(m[item][side].get(k, 0) for m in body) / n for k in body[0][item][side]}
            need = total["need"] or 1
            row[side] = {
                "need": round(total["need"], 1),
                "suppliedShare": round(total["supplied"] / need, 3),
                "marketShare": round(total["marketSupplied"] / need, 3),
                "paid": round(total["marketPaid"], 1),
                "budgetGapShare": round(total["budgetGap"] / need, 3),
                "stockGapShare": round(total["stockGap"] / need, 3),
                "priorityGapShare": round(total["priorityGap"] / need, 3),
            }
        need = sum(sum(m[item][s]["need"] for s in ["town", "country"]) for m in body) / n or 1
        supplied = sum(sum(m[item][s]["supplied"] for s in ["town", "country"]) for m in body) / n
        row["all"] = {"suppliedShare": round(supplied / need, 3)}
        row["ruralHomeProduction"] = round(sum(m[item]["ruralHomeProduction"] for m in body) / n, 1)
        row["commissionDeliveries"] = round(sum(m[item]["commissionDeliveries"] for m in body) / n, 1)
        row["stock"] = round(sum(m["stock"][item] for m in body) / n, 1)
        out[item] = row
    return out


result = {}
for name in MAPS:
    base, after = root / f"textile-base-{name}.jsonl", root / f"textile-after-{name}.jsonl"
    if base.exists() and after.exists():
        result[name] = {"base": summarize(base), "after": summarize(after)}
json.dump(result, sys.stdout, ensure_ascii=False, indent=1)
