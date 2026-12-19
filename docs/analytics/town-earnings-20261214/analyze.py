"""Summarise craftMoneyProbe rows (docs/plan/town-purse-intra-month.md P3).

Per map and year, for the town-months that end production with an empty treasury and target left ("empty", as in
I42) and for the others: what the workshops paid to make goods and what the goods brought (cash sales after the toll and
the guild's share, and the market's payments for consigned goods sold), by good; the cost and the revenue per unit
of the largest goods; how much of what was made was sold for cash, consigned and paid for in the same year, and still
unsold at the year's end; and, for the towns empty in at least 75% of the year's months, the same per town summed
over the year.
Usage: python3 analyze.py <raw dir> <prefix> <map> [<map> ...]  → prints JSON
"""

import json
import sys
from collections import defaultdict

EMPTY = 0.01
LEFT = 0.001
# Row columns (craftMoneyProbe.mts).
MADE, MATERIALS, WAGES, REUSE, SOLD, SALE, GUILD, CONSIGNED, PAID_UNITS, PAID, UNSOLD, UNSOLD_WORTH, PRICE, COST = range(14)


def load(path):
    header = None
    months = []
    with open(path) as f:
        for line in f:
            row = json.loads(line)
            if row.get("header"):
                header = row
            else:
                months.append(row)
    return dict((i, n) for i, n in header["goods"]), months


def summarise(goods_rows, names, top=6):
    by_good = defaultdict(lambda: [0.0] * 14)
    for gid, values in goods_rows:
        acc = by_good[gid]
        for k in range(10):
            acc[k] += values[k]
    pay = sum(v[MATERIALS] + v[WAGES] + v[REUSE] for v in by_good.values())
    earn = sum(v[SALE] + v[PAID] for v in by_good.values())
    largest = sorted(by_good.items(), key=lambda kv: -(kv[1][MATERIALS] + kv[1][WAGES] + kv[1][REUSE]))[:top]
    goods = {}
    for gid, v in largest:
        made = v[MADE]
        cost = v[MATERIALS] + v[WAGES] + v[REUSE]
        goods[names.get(int(gid), gid)] = {
            "payShare": round(cost / pay, 3) if pay else None,
            "made": round(made),
            "costPerUnit[materials,wages,reuse]": [round(v[k] / made, 3) for k in (MATERIALS, WAGES, REUSE)]
            if made
            else None,
            "cashSaleRevenuePerUnit": round(v[SALE] / v[SOLD], 3) if v[SOLD] else None,
            "guildSharePerUnit": round(v[GUILD] / v[SOLD], 3) if v[SOLD] else None,
            "consignmentRevenuePerUnit": round(v[PAID] / v[PAID_UNITS], 3) if v[PAID_UNITS] else None,
            "share[soldForCash,consigned,consignedPaid]": [round(v[k] / made, 3) for k in (SOLD, CONSIGNED, PAID_UNITS)]
            if made
            else None,
            "earnOverPay": round((v[SALE] + v[PAID]) / cost, 3) if cost else None,
        }
    return {"pay": round(pay), "earn": round(earn), "earnOverPay": round(earn / pay, 3) if pay else None, "goods": goods}


def year_summary(months, names, before):
    empty_rows, other_rows = [], []
    per_town = defaultdict(lambda: {"months": 0, "empty": 0, "rows": []})
    unsold_end = defaultdict(float)
    for m in months:
        for t in m["towns"]:
            burg, after, left = t[0], t[4], t[5]
            is_empty = not (after > EMPTY) and left > LEFT
            rows = list(m["goods"].get(str(burg), {}).items())
            (empty_rows if is_empty else other_rows).extend(rows)
            rec = per_town[burg]
            rec["months"] += 1
            rec["empty"] += is_empty
            rec["rows"].extend(rows)
    last = months[-1]
    for burg, byGood in last["goods"].items():
        for gid, v in byGood.items():
            unsold_end[gid] += v[UNSOLD_WORTH]
    end_of = {t[0]: t[6] for t in months[-1]["towns"]}
    start_of = {t[0]: t[6] for t in before["towns"]} if before else {}

    def other_flows(recs):
        # The year's change of the treasury less the craft's earn − pay: every other flow of the town's money.
        change = craft = 0.0
        for rec in recs:
            if rec["burg"] not in start_of or rec["burg"] not in end_of:
                continue
            change += end_of[rec["burg"]] - start_of[rec["burg"]]
            craft += sum(v[SALE] + v[PAID] - v[MATERIALS] - v[WAGES] - v[REUSE] for _, v in rec["rows"])
        return {"treasuryChange": round(change), "craftNet": round(craft), "otherNet": round(change - craft)}

    for burg, rec in per_town.items():
        rec["burg"] = burg
    chronic = [rec for rec in per_town.values() if rec["empty"] >= 0.75 * len(months)]
    chronic_rows = [row for rec in chronic for row in rec["rows"]]
    rest_rows = [row for rec in per_town.values() if rec["empty"] < 0.75 * len(months) for row in rec["rows"]]
    beer = {}
    if before and "beer" in months[-1] and "beer" in before:
        drunk = months[-1]["beer"][0] - before["beer"][0]
        unmet = months[-1]["beer"][1] - before["beer"][1]
        beer = {"aleDrunk": round(drunk), "aleDrunkShareOfDemand": round(drunk / max(1e-9, drunk + unmet), 3)}
    n_empty = sum(1 for m in months for t in m["towns"] if not (t[4] > EMPTY) and t[5] > LEFT)
    return {
        "townMonths": sum(len(m["towns"]) for m in months),
        "emptyLeaving": n_empty,
        "leftAll": round(sum(t[5] for m in months for t in m["towns"])),
        "townPeopleAtYearEnd": months[-1].get("people"),
        **beer,
        "emptyTownMonths": summarise(empty_rows, names),
        "otherTownMonths": summarise(other_rows, names),
        "chronicTowns": {"towns": len(chronic), **other_flows(chronic), **summarise(chronic_rows, names)},
        "otherTowns": {
            "towns": len(per_town) - len(chronic),
            **other_flows([rec for rec in per_town.values() if rec not in chronic]),
            **summarise(rest_rows, names),
        },
        "unsoldConsignedWorthAtYearEnd": {
            names.get(int(g), g): round(v) for g, v in sorted(unsold_end.items(), key=lambda kv: -kv[1])[:6]
        },
    }


def main():
    raw, prefix, *maps = sys.argv[1:]
    result = {}
    for name in maps:
        names, months = load(f"{raw}/{prefix}-{name}.jsonl")
        by_month = {m["month"]: m for m in months}
        result[name] = {
            f"y{y}": year_summary(
                [m for m in months if (y - 1) * 12 < m["month"] <= y * 12], names, by_month.get((y - 1) * 12)
            )
            for y in (1, 2, 3)
            if any((y - 1) * 12 < m["month"] <= y * 12 for m in months)
        }
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
