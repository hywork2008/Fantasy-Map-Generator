"""Summarise townPurseByTownProbe rows (docs/plan/town-purse-intra-month.md P1).

Per map and year: the town-months that end production with an empty treasury (<= 0.01, as in I42) and target left,
by town size; the production spend against the smoothed monthly spend the craft credit reads; why credit was not drawn;
how chronic the empty towns are; what the empty towns make; month-end treasury against the comfortable level; and the
markets' lendable cash.
Usage: python3 analyze.py <raw dir> <prefix> <map> [<map> ...]  → prints JSON
"""

import json
import sys
from collections import Counter, defaultdict

EMPTY = 0.01
LEFT = 0.001


def load(path):
    months = []
    with open(path) as f:
        for line in f:
            row = json.loads(line)
            if row.get("header"):
                continue
            months.append(row)
    return months


def median(values):
    values = sorted(values)
    if not values:
        return None
    n = len(values)
    return values[n // 2] if n % 2 else (values[n // 2 - 1] + values[n // 2]) / 2


def quantiles(values, qs=(0.25, 0.5, 0.75)):
    values = sorted(values)
    if not values:
        return [None for _ in qs]
    return [round(values[min(len(values) - 1, int(q * len(values)))], 3) for q in qs]


def summarise_year(months):
    rows = [(m["month"], t, m["made"].get(str(t[0]), [])) for m in months for t in m["towns"]]
    people = sorted(t[2] for _, t, _ in rows)
    cuts = [people[int(len(people) * q)] for q in (0.2, 0.4, 0.6, 0.8)] if people else []

    def size_bin(p):
        return sum(1 for c in cuts if p >= c)

    out = {"townMonths": len(rows)}
    empty_leaving = []
    others = []
    by_bin = defaultdict(lambda: [0, 0, 0.0, 0.0])
    per_town = Counter()
    towns_seen = set()
    made_by_empty = Counter()
    made_by_all = Counter()
    credit = Counter()
    for month, t, made in rows:
        (burg, market, pop, drawn, at_start, after, workforce, used, left_all, left_tools, owed, spend,
         comfortable, month_end) = t[:14]
        towns_seen.add(burg)
        is_empty = not (after > EMPTY)
        leaves = left_all > LEFT
        b = size_bin(pop)
        by_bin[b][0] += 1
        spent = at_start - after
        rec = {
            "spent": spent,
            "atStart": at_start,
            "spend": spend,
            "drawn": drawn,
            "owed": owed,
            "leftAll": left_all,
            "unused": max(0, workforce - used),
            "workforce": workforce,
            "monthEnd": month_end,
            "comfortable": comfortable,
        }
        # Why credit was or was not drawn this month.
        if drawn > 0:
            reason = "drawn"
        elif spend <= 0:
            reason = "noSpendYet"
        elif at_start - drawn >= spend:
            reason = "treasuryAtLeastSpend"
        elif owed >= 3 * spend - 1e-6:
            reason = "atCeiling"
        else:
            reason = "noLendable"
        credit[reason] += 1
        rec["reason"] = reason
        for name, value in made:
            made_by_all[name] += value
        if is_empty and leaves:
            empty_leaving.append(rec)
            by_bin[b][1] += 1
            by_bin[b][2] += left_all
            per_town[burg] += 1
            for name, value in made:
                made_by_empty[name] += value
        else:
            others.append(rec)
        by_bin[b][3] += left_all

    def describe(recs):
        ratio = [r["spent"] / r["spend"] for r in recs if r["spend"] > 0]
        start = [r["atStart"] / r["spend"] for r in recs if r["spend"] > 0]
        end = [r["monthEnd"] / r["comfortable"] for r in recs if r["comfortable"] > 0]
        return {
            "n": len(recs),
            "spentOverMonthlySpend": quantiles(ratio),
            "startOverMonthlySpend": quantiles(start),
            "monthEndOverComfortable": quantiles(end),
            "drawnShare": round(sum(1 for r in recs if r["drawn"] > 0) / len(recs), 3) if recs else None,
            "unusedShareOfWorkforce": round(sum(r["unused"] for r in recs) / max(1e-9, sum(r["workforce"] for r in recs)), 3),
            "leftAll": round(sum(r["leftAll"] for r in recs), 1),
            "credit": {k: round(v / len(recs), 3) for k, v in Counter(r["reason"] for r in recs).most_common()}
            if recs
            else {},
        }

    out["emptyLeaving"] = describe(empty_leaving)
    out["others"] = describe(others)
    out["bySizeQuintile"] = {
        str(b): {
            "townMonths": v[0],
            "emptyLeavingShare": round(v[1] / v[0], 3) if v[0] else None,
            "leftByEmptyShare": round(v[2] / v[3], 3) if v[3] else None,
        }
        for b, v in sorted(by_bin.items())
    }
    out["sizeCuts"] = [round(c, 3) for c in cuts]
    n_months = len(months)
    chronic = sum(1 for c in per_town.values() if c >= 0.75 * n_months)
    out["emptyTowns"] = {
        "towns": len(towns_seen),
        "everEmptyLeaving": len(per_town),
        "chronic": chronic,
        "chronicShareOfEmptyMonths": round(
            sum(c for c in per_town.values() if c >= 0.75 * n_months) / max(1, sum(per_town.values())), 3
        ),
    }
    total_empty = sum(made_by_empty.values()) or 1
    total_all = sum(made_by_all.values()) or 1
    out["madeByEmpty"] = {k: round(v / total_empty, 3) for k, v in made_by_empty.most_common(8)}
    out["madeByAll"] = {k: round(v / total_all, 3) for k, v in made_by_all.most_common(8)}
    out["credit"] = {k: round(v / max(1, len(rows)), 3) for k, v in credit.most_common()}
    return out


def markets_summary(months):
    out = []
    for m in months:
        cash = sum(x[1] for x in m["markets"])
        lend = sum(x[2] for x in m["markets"])
        dry = sum(1 for x in m["markets"] if x[2] < 1)
        out.append([m["month"], round(cash), round(lend), dry, len(m["markets"])])
    return out


def main():
    raw, prefix, *maps = sys.argv[1:]
    result = {}
    for name in maps:
        months = load(f"{raw}/{prefix}-{name}.jsonl")
        years = {}
        for y in (1, 2, 3):
            sel = [m for m in months if (y - 1) * 12 < m["month"] <= y * 12]
            if sel:
                years[f"y{y}"] = summarise_year(sel)
        result[name] = {"months": len(months), "years": years, "markets": markets_summary(months)}
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
