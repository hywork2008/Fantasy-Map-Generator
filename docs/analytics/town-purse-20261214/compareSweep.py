"""Compare two townPurseByTownProbe / moneyChannelsProbe runs (docs/plan/town-purse-intra-month.md §6, P2).

Per map and year, for each run: the town-months that end production with an empty treasury and target left, the target
left (all goods and Tools), the median month-end treasury over the comfortable level (empty towns / others), the
unpaid consignment worth at month end, and from the money-channel run the markets' mean cash, mean lendable cash, the
year's `guild.surplusShare` into markets and the claims by kind at the year's last month.
Usage: python3 compareSweep.py <raw dir> <town prefix A> <money prefix A> <town prefix B> <money prefix B> <map> ...
"""

import json
import sys
from collections import defaultdict

EMPTY = 0.01
LEFT = 0.001


def load(path):
    with open(path) as f:
        return [row for row in map(json.loads, f) if not row.get("header")]


def median(values):
    values = sorted(values)
    if not values:
        return None
    n = len(values)
    return round(values[n // 2] if n % 2 else (values[n // 2 - 1] + values[n // 2]) / 2, 3)


def towns_year(months):
    empty = 0
    rows = 0
    left_all = left_tools = 0.0
    left_all_empty = 0.0
    end_empty, end_other = [], []
    owed_end = 0.0
    treasury_end = 0.0
    for m in months:
        for t in m["towns"]:
            rows += 1
            after, left, tools, comfortable, month_end, owed = t[5], t[8], t[9], t[12], t[13], t[14]
            left_all += left
            left_tools += tools
            owed_end += owed
            treasury_end += month_end
            is_empty = not (after > EMPTY) and left > LEFT
            if is_empty:
                empty += 1
                left_all_empty += left
            if comfortable > 0:
                (end_empty if is_empty else end_other).append(month_end / comfortable)
    return {
        "townMonths": rows,
        "emptyLeaving": empty,
        "emptyShare": round(empty / max(1, rows), 3),
        "leftAll": round(left_all),
        "leftAllByEmptyShare": round(left_all_empty / max(1e-9, left_all), 3),
        "leftTools": round(left_tools, 1),
        "monthEndOverComfortable[empty,others]": [median(end_empty), median(end_other)],
        "meanMonthlyTreasury": round(treasury_end / max(1, len(months))),
        "meanMonthlyConsignedOwed": round(owed_end / max(1, len(months))),
    }


def money_year(months):
    cash = [sum(x[1] for x in m["markets"]) for m in months]
    lend = [sum(x[2] for x in m["markets"]) for m in months]
    sweep = sum(m["channels"].get("market|guild.surplusShare", [0, 0])[0] for m in months)
    claims = defaultdict(float)
    for market in months[-1]["markets"]:
        for k, v in market[3].items():
            claims[k] += v
    return {
        "meanMarketCash": round(sum(cash) / len(cash)),
        "meanLendable": round(sum(lend) / len(lend)),
        "surplusShareToMarkets": round(sweep),
        "claimsAtYearEnd": {k: round(v) for k, v in sorted(claims.items())},
    }


def run(raw, town_prefix, money_prefix, name):
    towns = load(f"{raw}/{town_prefix}-{name}.jsonl")
    money = load(f"{raw}/{money_prefix}-{name}.jsonl")
    out = {}
    for y in (1, 2, 3):
        pick = lambda rows: [m for m in rows if (y - 1) * 12 < m["month"] <= y * 12]  # noqa: E731
        t, mo = pick(towns), pick(money)
        if t and mo:
            out[f"y{y}"] = {**towns_year(t), **money_year(mo)}
    return out


def main():
    raw, ta, ma, tb, mb, *maps = sys.argv[1:]
    result = {name: {ta: run(raw, ta, ma, name), tb: run(raw, tb, mb, name)} for name in maps}
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
