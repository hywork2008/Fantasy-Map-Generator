"""Summarise tradeProbe.mts output (docs/analytics/ingot-trade-20261220.md).

Usage: python3 summarize.py <raw dir> <prefix> <seed>...
Per map, over the recorded months, the Iron Ingot gates of pairs from markets with iron works into markets without,
a month: by stage. For the unprofitable ones, split by whether the importer's stock at that moment was under 1 t:
the mean known and current prices and the costs a unit, and how many would pay at the current prices, and how many
would pay with no tax and duty at the known prices.
"""

import json
import sys
from collections import Counter, defaultdict

raw, prefix = sys.argv[1], sys.argv[2]
for seed in sys.argv[3:]:
    lines = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")]
    head, months = lines[0], lines[1:]
    n = len(months)
    iron = set(head["iron"])
    stages = Counter()
    unprof = defaultdict(lambda: defaultdict(float))
    for m in months:
        for e in m["events"]:
            if e["e"] not in iron or e["i"] in iron:
                continue
            key = e["s"] + (f":{e['why']}" if "why" in e else "")
            stages[key] += 1 / n
            if e["s"] == "deal":
                stages["deal units"] += e.get("u", 0) / n
            if e["s"] != "unprofitable":
                continue
            cls = "importer empty" if e["stock"][1] < 1 else "importer stocked"
            u = unprof[cls]
            cost = sum(e["cost"])
            u["n"] += 1
            u["knownExp"] += e["known"][0]
            u["knownImp"] += e["known"][1]
            u["nowExp"] += e["now"][0]
            u["nowImp"] += e["now"][1]
            u["transport"] += e["cost"][0]
            u["port"] += e["cost"][1]
            u["tax"] += e["cost"][2]
            u["days"] += e["d"]
            u["payNow"] += 1 if e["now"][1] - e["now"][0] > cost else 0
            u["payNoTax"] += 1 if e["known"][1] - e["known"][0] > cost - e["cost"][2] else 0
    print(f"== {seed} (months {months[0]['month']}-{months[-1]['month']}, pairs iron -> no iron, a month)")
    for key, v in sorted(stages.items(), key=lambda x: -x[1]):
        print(f"  {key}: {v:.1f}")
    for cls, u in unprof.items():
        k = u["n"]
        print(
            f"  unprofitable, {cls}: {k / n:.1f} a month; known {u['knownExp'] / k:.2f} -> {u['knownImp'] / k:.2f},"
            f" now {u['nowExp'] / k:.2f} -> {u['nowImp'] / k:.2f}; transport {u['transport'] / k:.2f} port"
            f" {u['port'] / k:.2f} tax {u['tax'] / k:.2f}; days {u['days'] / k:.0f};"
            f" would pay at current prices {u['payNow'] / k:.0%}, at known prices without tax {u['payNoTax'] / k:.0%}"
        )
