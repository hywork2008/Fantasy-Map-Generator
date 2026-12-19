"""Why the towns' treasuries run dry (iron-distribution.md §5「J-1.11 の次に決めること（2）」1), from townPurseProbe.mts.
By map and year: the town treasury's in and out by channel (the largest), the towns' treasury at the year's end, the
town-months with an empty treasury after production and target left, the goods they left, the craft credit owed and
the markets' lendable cash.
Usage (repo root): python3 summarizePurse.py <raw dir> <prefix> <out.json> <seed>...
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
        a = years.setdefault(y, {"channels": collections.defaultdict(lambda: [0.0, 0.0]), "left": collections.Counter(), "n": collections.Counter()})
        for k, (i, o) in r["channels"].items():
            a["channels"][k][0] += i
            a["channels"][k][1] += o
        for k, v in r["leftByGood"].items():
            a["left"][k] += v
        n = a["n"]
        n["townMonths"] += r["end"]["towns"]
        n["emptyLeaving"] += r["end"]["emptyLeaving"]
        n["emptyAfter"] += r["end"]["emptyAfter"]
        n["unusedEmptyLeaving"] += r["end"]["unusedEmptyLeaving"]
        n["workforce"] += r["end"]["workforce"]
        n["used"] += r["end"]["used"]
        n["owedEnd"] = r["credit"]["owed"]
        n["monthlySpendEnd"] = r["credit"]["monthlySpend"]
        n["lendableAvg"] += r["markets"]["lendable"] / 12
        n["marketCashAvg"] += r["markets"]["cash"] / 12
        n["treasuryEnd"] = r["treasury"]
        n["emptyTownsEnd"] = r["emptyTowns"]
    out = {}
    for y, a in years.items():
        ch = sorted(a["channels"].items(), key=lambda kv: -(kv[1][0] + kv[1][1]))
        out[y] = {
            "counts": {k: round(v, 1) for k, v in a["n"].items()},
            "channels": {k: [round(i), round(o)] for k, (i, o) in ch},
            "leftByGood": {k: round(v, 1) for k, v in a["left"].most_common()},
        }
    result[seed] = out
json.dump(result, open(out_path, "w"), indent=1)
for seed, years in result.items():
    print(f"== {seed}")
    for y, a in years.items():
        n = a["counts"]
        print(
            f"  y{y}: empty after production & target left {n['emptyLeaving']:.0f}/{n['townMonths']:.0f} town-months; "
            f"treasury end {n['treasuryEnd']:.0f}, empty towns end {n['emptyTownsEnd']:.0f}; owed end {n['owedEnd']:.0f}, "
            f"monthly spend {n['monthlySpendEnd']:.0f}; lendable avg {n['lendableAvg']:.0f} of market cash {n['marketCashAvg']:.0f}"
        )
        print("     channels:", ", ".join(f"{k} +{i}/-{o}" for k, (i, o) in list(a["channels"].items())[:14]))
        print("     left (empty towns):", ", ".join(f"{k} {v:.0f}" for k, v in list(a["leftByGood"].items())[:10]))
