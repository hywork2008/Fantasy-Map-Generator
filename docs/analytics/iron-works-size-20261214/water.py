"""Upper bound of the ore the iron smelters would smelt without the water-power cut (iron-distribution.md §5 J-1.6
step 2): per smelter and month, min(deposit iron x processing factor / water power, half the market's ore stock,
which is the most a month's draw takes, MARKET_SMELTING_STOCK_SHARE), against the ore smelted. Charcoal is left out:
a bigger furnace also coals more wood (ensureCharcoalReserve), so this is an upper bound.
Usage (repo root): python3 water.py <raw dir> <prefix> <seed>...
"""
import json
import sys

raw, prefix, seeds = sys.argv[1], sys.argv[2], sys.argv[3:]
for seed in seeds:
    rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")][1:]
    late = [r for r in rows if r["month"] >= 25]
    now = bound = 0.0
    for r in late:
        static = {s["dep"]: s for s in r["smelters"]}
        for o in r["smelterObs"]:
            s = static.get(o["dep"])
            if not s or "gate" not in o or o.get("stop"):
                continue
            now += o["ore"] / len(late)
            if s["wp"] >= 1:
                bound += o["ore"] / len(late)
                continue
            cap = o["capT"] / s["wp"] if s["wp"] else 0
            bound += min(cap, 0.5 * o["oreStock"]) / len(late)
    print(seed, "smelted", round(now, 1), "water 1, ore-bounded", round(bound, 1), "t ore/month")
