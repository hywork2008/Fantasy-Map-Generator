"""Compare aleCutProbe runs (docs/plan/town-purse-intra-month.md P5).

Per map and year, for a base run and a cut run: the Beer made, drunk and asked for; the brewers' and coopers' costs;
the towns' workforce used, the town-months that end production empty with target left, and the target left; the
markets' grain bought from the villages, imported, held, spoiled and left unsold; mean prices; the country households'
and the towns' money in and out; the people. Then the cut run less the base run: the largest changes of the craft
wages by good (where the brewers' hands went), of the country households' and the towns' money by channel, and of the
goods flows.
Usage: python3 compare.py <raw dir> <base prefix> <cut prefix> <map> [<map> ...]  → prints JSON
"""

import json
import sys
from collections import defaultdict

TOP = 8


def load(path):
    rows = [json.loads(line) for line in open(path)]
    return [row for row in rows if not row.get("header")]


def add_into(total, record):
    for key, value in record.items():
        if isinstance(value, list):
            acc = total.setdefault(key, [0.0] * len(value))
            for k, v in enumerate(value):
                acc[k] += v
        else:
            total[key] = total.get(key, 0.0) + value


def year(rows, before):
    craft, money, flows, grain = {}, {}, {}, {}
    towns = [0.0] * 6
    prices = defaultdict(float)
    beer_demand = 0.0
    for row in rows:
        add_into(craft, row["craft"])
        add_into(money, row["money"])
        add_into(flows, row["flows"])
        add_into(grain, row["grain"])
        for k in range(6):
            towns[k] += row["towns"][k]
        for name, price in row["prices"].items():
            prices[name] += price / len(rows)
        beer_demand += row["beer"][2]
    last = rows[-1]
    drunk = last["beer"][0] - (before["beer"][0] if before else 0)
    unmet = last["beer"][1] - (before["beer"][1] if before else 0)

    def kind_total(kind):
        into = sum(v[0] for k, v in money.items() if k.startswith(kind + "|"))
        out = sum(v[1] for k, v in money.items() if k.startswith(kind + "|"))
        return [round(into), round(out)]

    def made(name):
        return round(craft.get(name, [0, 0, 0, 0])[0])

    summary = {
        "beer[made,drunk,unmet,demand]": [made("Beer"), round(drunk), round(unmet), round(beer_demand)],
        "beerCost[materials,wages,reuse]": [round(v) for v in craft.get("Beer", [0, 0, 0, 0])[1:]],
        "barrelsMade": made("Barrels"),
        "craftWagesAll": round(sum(v[2] for v in craft.values())),
        "craftMaterialsAll": round(sum(v[1] for v in craft.values())),
        "towns[workforce,used,emptyLeaving,leftAll]": [round(towns[1]), round(towns[2]), round(towns[3]), round(towns[4])],
        "townTreasuryYearEnd": round(last["towns"][6]),
        "grain[bought,imported,unsoldHarvest,spoiled]": [
            round(grain.get(k, 0)) for k in ("bought", "imported", "unsoldHarvest", "spoiled")
        ],
        "grainMeanMonthly[granary,overflow,brewingDemand]": [
            round(grain.get(k, 0) / len(rows)) for k in ("granary", "overflow", "brewingGrainDemand")
        ],
        "food[ruralSupplied/need,urbanSupplied/need]": [
            round(grain.get("ruralSupplied", 0) / max(1e-9, grain.get("ruralNeed", 0)), 4),
            round(grain.get("urbanSupplied", 0) / max(1e-9, grain.get("urbanNeed", 0)), 4),
        ],
        "meanPrices": {k: round(v, 3) for k, v in prices.items()},
        "money[in,out]": {kind: kind_total(kind) for kind in ("ruralHousehold", "burg", "market", "state", "guild")},
        "people[towns,country]": last["people"],
    }
    return summary, craft, money, flows


def top_changes(base, cut, index=None, top=TOP):
    keys = set(base) | set(cut)

    def value(record, key):
        v = record.get(key, 0)
        if isinstance(v, list):
            return v[index] if index is not None else v[0] - v[1]
        return v

    changes = sorted(((key, value(cut, key) - value(base, key)) for key in keys), key=lambda kv: -abs(kv[1]))
    return {key: round(delta) for key, delta in changes[:top] if abs(delta) >= 0.5}


def main():
    raw, base_prefix, cut_prefix, *maps = sys.argv[1:]
    result = {}
    for name in maps:
        base_rows = load(f"{raw}/{base_prefix}-{name}.jsonl")
        cut_rows = load(f"{raw}/{cut_prefix}-{name}.jsonl")
        out = {}
        for y in (1, 2, 3):
            pick = lambda rows: [r for r in rows if (y - 1) * 12 < r["month"] <= y * 12]  # noqa: E731
            before = lambda rows: next((r for r in rows if r["month"] == (y - 1) * 12), None)  # noqa: E731
            b, c = pick(base_rows), pick(cut_rows)
            if not b or not c:
                continue
            bs, bcraft, bmoney, bflows = year(b, before(base_rows))
            cs, ccraft, cmoney, cflows = year(c, before(cut_rows))
            rural = lambda m: {k: v for k, v in m.items() if k.startswith("ruralHousehold|")}  # noqa: E731
            burg = lambda m: {k: v for k, v in m.items() if k.startswith("burg|")}  # noqa: E731
            out[f"y{y}"] = {
                base_prefix: bs,
                cut_prefix: cs,
                "change": {
                    "craftWagesByGood": top_changes(bcraft, ccraft, 2),
                    "craftUnitsByGood": top_changes(bcraft, ccraft, 0),
                    "ruralHouseholdNetByChannel": top_changes(rural(bmoney), rural(cmoney)),
                    "burgNetByChannel": top_changes(burg(bmoney), burg(cmoney)),
                    "flows": top_changes(bflows, cflows, top=12),
                },
            }
        result[name] = out
    json.dump(result, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
