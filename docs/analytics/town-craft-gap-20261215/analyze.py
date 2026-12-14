"""Where the towns' craft labour stops (docs/plan/town-employment-and-poor.md E2).

Reads craftGapProbe.mts rows and, per map, over the months given (default 7-12), sums per guild domain:
the urban table's expected workers, the labour of the calibrated floor before the reserve, after it, the orders,
the labour the worker loop spent, the work done outside it; and the target labour left unmade, by what stopped it.
Units: labour points per 1,000 town population points, a month.
Usage: python3 analyze.py <raw dir> <prefix> <out.json> <seed>... [--months 7-12]
"""

import json
import os
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
POOLS = json.load(open(os.path.join(HERE, "pools.json")))
DOMAIN_OF_POOL = {row["pool"]: row["domain"] for row in POOLS}
# guildKnowledgeTypes.ts CRAFT_DOMAIN_BY_GOOD_NAME, written by dumpDomains.mts.
DOMAIN_OF_GOOD = json.load(open(os.path.join(HERE, "domains.json")))


GARMENTS = {"Garments", "Linen Garments", "Wool Garments", "Undyed Wool Garments"}


def reason_group(reason):
    """The four causes of the plan (purse, demand, target, materials), and the loop's own limits."""
    if reason in ("fail:funds", "made:funds", "made:freshCost", "fail:procurementFailed"):
        return "funds"
    if "excessStock" in reason or "outputTarget" in reason or "householdBudget" in reason or "noDemand" in reason:
        return "demand"
    if "materials" in reason or "recipeUnavailable" in reason or "forestSupplied" in reason or "nonPositive" in reason:
        return "materials"
    if "profitability" in reason:
        return "margin"
    if reason == "made:labour":
        return "labourCap"
    if reason in ("notTried", "plan:ranking"):
        return "notReached"
    if "technology" in reason:
        return "technology"
    return "other"


def size_group(population):
    if population < 1:
        return "<1"
    if population < 5:
        return "1-5"
    return ">=5"


def stop_reason(good, planning):
    """What left a good's calibrated target unmade."""
    _gid, start, floor, reserve, ordered, remaining, made, labor, lpl, attempts, caps = good
    if attempts:
        fails = {k: v for k, v in caps.items() if k.startswith("fail:")}
        ok = {k: v for k, v in caps.items() if not k.startswith("fail:")}
        if made > 1e-6 and ok:
            return "made:" + max(ok, key=ok.get)
        return max(fails, key=fails.get) if fails else "made:?"
    if planning:
        return "plan:" + max(planning, key=planning.get)
    return "notTried"


def analyze(path, months):
    goods_names = {}
    rows = []
    with open(path) as f:
        for line in f:
            row = json.loads(line)
            if "goodNames" in row:
                goods_names = {int(k): v for k, v in row["goodNames"].items()}
            elif "month" in row and row["month"] in months:
                rows.append(row)
    population = 0.0
    totals = defaultdict(float)
    by_domain = defaultdict(lambda: defaultdict(float))
    stops = defaultdict(float)
    stops_by_domain = defaultdict(lambda: defaultdict(float))
    by_good = defaultdict(lambda: defaultdict(float))
    stops_by_good = defaultdict(lambda: defaultdict(float))
    groups = defaultdict(lambda: defaultdict(float))
    for row in rows:
        for town in row["towns"]:
            p = town["p"] or 0
            population += p
            group = groups[size_group(p)]
            group["population"] += p
            totals["workforce"] += town["wf"] or 0
            totals["used"] += town["u"] or 0
            group["used"] += town["u"] or 0
            for pool, points in town["ex"].items():
                domain = DOMAIN_OF_POOL.get(pool, "?")
                by_domain[domain]["expected"] += points
                totals["expected"] += points
                group["expected"] += points
            for domain, points in town["sv"].items():
                by_domain[domain]["service"] += points
                totals["service"] += points
                group["service"] += points
            planning = defaultdict(lambda: defaultdict(int))
            for stage, gid, constraints, count in town["d"]:
                if stage == "planning" and gid is not None and constraints and constraints != "ranking":
                    planning[gid][constraints] += count
                elif stage == "planning" and gid is not None and constraints == "ranking":
                    planning[gid]["ranking"] += count
            for good in town["g"]:
                gid, start, floor, reserve, ordered, remaining, made, labor, lpl, attempts, caps = good
                name = goods_names.get(gid, str(gid))
                domain = DOMAIN_OF_GOOD.get(name) or "none"
                d = by_domain[domain]
                d["made"] += labor
                totals["made"] += labor
                group["made"] += labor
                by_good[name]["made"] += labor
                if start is None:
                    d["madeUncalibrated"] += labor
                    totals["madeUncalibrated"] += labor
                    continue
                d["floor"] += floor * lpl
                d["target"] += start * lpl
                d["ordered"] += ordered * lpl
                totals["floor"] += floor * lpl
                totals["target"] += start * lpl
                totals["ordered"] += ordered * lpl
                group["target"] += start * lpl
                by_good[name]["floor"] += floor * lpl
                by_good[name]["target"] += start * lpl
                by_good[name]["ordered"] += ordered * lpl
                by_good[name]["reserveCut"] += floor * (1 - reserve) * lpl
                if remaining and remaining > 1e-3:
                    reason = stop_reason(good, planning.get(gid))
                    short = remaining * lpl
                    stops[reason] += short
                    stops_by_domain[domain][reason] += short
                    stops_by_good[name][reason] += short
                    by_good[name]["short"] += short
                    totals["short"] += short
    k = 1000 / population if population else 0
    effective = analyze_effective(rows, goods_names)

    def scale(values):
        return {key: round(value * k, 2) for key, value in sorted(values.items(), key=lambda item: -item[1])}

    return {
        "monthsTownPopulation": round(population, 1),
        "totals": scale(totals),
        "byDomain": {domain: scale(values) for domain, values in sorted(by_domain.items())},
        "shortByReason": scale(stops),
        "shortByDomainReason": {domain: scale(values) for domain, values in sorted(stops_by_domain.items())},
        "byGood": {
            name: {**scale(values), "stops": scale(stops_by_good[name])}
            for name, values in sorted(by_good.items(), key=lambda item: -max(item[1]["target"], item[1]["made"]))
            if max(values["target"], values["made"]) * k >= 0.2
        },
        "effective": {
            domain: {key: (round(v * k, 2) if not isinstance(v, dict) else {a: round(b * k, 2) for a, b in sorted(v.items(), key=lambda x: -x[1])}) for key, v in values.items()}
            for domain, values in sorted(effective.items())
        },
        "bySize": {
            name: {key: round(value * 1000 / values["population"], 2) for key, value in values.items() if key != "population"}
            | {"population": round(values["population"], 1)}
            for name, values in sorted(groups.items())
        },
    }


def analyze_effective(rows, goods_names):
    """Per domain: the floor with the four garments as one wardrobe ceiling, what was made towards it, and the
    floor left unmade by cause. Goods with orders on top (shared by every town of the market) are kept apart."""
    out = defaultdict(lambda: {"floor": 0.0, "made": 0.0, "service": 0.0, "expected": 0.0, "orderedGoodsShort": 0.0, "short": defaultdict(float)})
    for row in rows:
        for town in row["towns"]:
            for pool, points in town["ex"].items():
                out[DOMAIN_OF_POOL.get(pool, "?")]["expected"] += points
            for domain, points in town["sv"].items():
                out[domain]["service"] += points
            planning = defaultdict(lambda: defaultdict(int))
            for stage, gid, constraints, count in town["d"]:
                if stage == "planning" and gid is not None and constraints:
                    planning[gid][constraints] += count
            wardrobe = None
            for good in town["g"]:
                gid, start, floor, reserve, ordered, remaining, made, labor, lpl, attempts, caps = good
                name = goods_names.get(gid, str(gid))
                domain = DOMAIN_OF_GOOD.get(name) or "none"
                o = out[domain]
                o["made"] += labor
                if start is None:
                    continue
                if name in GARMENTS:
                    # One ceiling: the largest floor, the largest remainder (each make draws them all down).
                    floor_labor = floor * reserve * lpl
                    rem = (remaining or 0) * lpl
                    if wardrobe is None:
                        wardrobe = [floor_labor, rem, good, planning.get(gid)]
                    else:
                        wardrobe[0] = max(wardrobe[0], floor_labor)
                        if rem > wardrobe[1]:
                            wardrobe[1:] = [rem, good, planning.get(gid)]
                    continue
                o["floor"] += floor * reserve * lpl
                o["short"]["reserve"] += floor * (1 - reserve) * lpl
                if remaining and remaining > 1e-3:
                    if ordered and ordered > 0:
                        o["orderedGoodsShort"] += remaining * lpl
                    else:
                        o["short"][reason_group(stop_reason(good, planning.get(gid)))] += remaining * lpl
            if wardrobe:
                o = out["textiles"]
                o["floor"] += wardrobe[0]
                if wardrobe[1] > 1e-6:
                    o["short"][reason_group(stop_reason(wardrobe[2], wardrobe[3]))] += wardrobe[1]
    return out


def main():
    args = sys.argv[1:]
    months = set(range(7, 13))
    if "--months" in args:
        i = args.index("--months")
        a, b = args[i + 1].split("-")
        months = set(range(int(a), int(b) + 1))
        del args[i : i + 2]
    raw, prefix, out, *seeds = args
    result = {seed: analyze(os.path.join(raw, f"{prefix}-{seed}.jsonl"), months) for seed in seeds}
    with open(out, "w") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
    for seed, r in result.items():
        print(seed, json.dumps(r["totals"]))
        for domain, v in r["effective"].items():
            print("  %-12s ex%6.2f floor%6.2f made%6.2f sv%6.2f ordShort%6.2f" % (domain, v["expected"], v["floor"], v["made"], v["service"], v["orderedGoodsShort"]), json.dumps(v["short"]))


if __name__ == "__main__":
    main()
