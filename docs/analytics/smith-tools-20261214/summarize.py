"""What holds back the smiths' Tools (iron-distribution.md §5「J-1.11 の次に決めること」1), from smithToolsProbe.mts.
By map and year: the smiths' Tools floor (a month's floor summed over the months), the Tools made, the target left
unmade at the towns' month end, and how the Tools runs lost lots: the planned lots (labour and target), the lots the
purse cut, the lots the inputs cut; the towns that left target unmade, their unused labour and empty treasuries.
Usage (repo root): python3 summarize.py <raw dir> <prefix> <out.json> <seed>...
"""
import collections
import json
import sys

raw, prefix, out_path, seeds = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
result = {}
for seed in seeds:
    rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")][1:]
    years = {}
    for r in rows:
        y = (r["month"] - 1) // 12 + 1
        a = years.setdefault(y, collections.defaultdict(float))
        a["months"] += 1
        for m in r["markets"]:
            a["floor"] += m["floor"]
            a["townPart"] += m["townPart"]
            a["farmPaid"] += m["farmPaid"]
            a["toolsStock"] += m["toolsStock"]
            a["ingotStock"] += m["ingotStock"]
            if m["ingotStock"] <= 0.05:
                a["ingotEmptyMarketMonths"] += 1
            a["marketMonths"] += 1
            c = m.get("caps") or [0, 0, 0, 0, 0]
            for i, k in enumerate(["runs", "planned", "madeRuns", "cutByPurse", "cutByInputs"]):
                a[k] += c[i]
            e = m.get("ends") or [0, 0, 0, 0]
            for i, k in enumerate(["targetLeft", "townsLeaving", "unusedPointsLeaving", "emptyTreasuryLeaving"]):
                a[k] += e[i]
        for k, v in r["flows"].items():
            _, good, direction, category = k.split("|")
            if good == "Tools" and direction == "source" and category == "burgCraft":
                a["made"] += v
    for a in years.values():
        n = a.pop("months")
        for k in ["toolsStock", "ingotStock"]:
            a[k] /= n
    result[seed] = {y: {k: round(v, 1) for k, v in sorted(a.items())} for y, a in years.items()}
json.dump(result, open(out_path, "w"), indent=1)
for seed, years in result.items():
    print(f"== {seed}")
    for y, a in years.items():
        print(
            f"  y{y}: floor {a['floor']:.0f}, made {a['made']:.0f} ({a['made'] / max(1, a['floor']):.0%}), target left {a['targetLeft']:.0f}; "
            f"runs {a['runs']:.0f} planned {a['planned']:.0f} made {a['madeRuns']:.0f} cut purse {a['cutByPurse']:.0f} inputs {a['cutByInputs']:.0f}; "
            f"towns leaving target {a['townsLeaving']:.0f} (empty treasury {a['emptyTreasuryLeaving']:.0f}, unused points {a['unusedPointsLeaving']:.1f}); "
            f"ingot empty {a.get('ingotEmptyMarketMonths', 0):.0f}/{a['marketMonths']:.0f}"
        )
