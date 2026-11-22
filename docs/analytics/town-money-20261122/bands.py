# -*- coding: utf-8 -*-
"""Year-3 town money flows by town size band (bands.mts output).

    python3 docs/analytics/town-money-20261122/bands.py [bands-2103.json]
"""
import json
import sys
from collections import defaultdict

path = sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/town-money-20261122/bands-2103.json"
d = json.load(open(path))
snaps = d["snaps"]
y3 = snaps[24:36]
last = snaps[35]
NAMES = ["<1k", "1-3k", "3-10k", "10k+"]
BANDS = [1000, 3000, 10000, float("inf")]
band = lambda n: next(i for i, e in enumerate(BANDS) if n < e)
people = defaultdict(float)
count = defaultdict(int)
for b in last["burgs"]:
    people[band(b["people"])] += b["people"]
    count[band(b["people"])] += 1
print("towns", {NAMES[k]: count[k] for k in range(4)}, "people", {NAMES[k]: round(people[k]) for k in range(4)})
for kind, label in (("w", "town households"), ("t", "town treasuries")):
    flows = defaultdict(lambda: defaultdict(float))
    for s in y3:
        for step, row in s["steps"].items():
            for k, v in row.items():
                if k.startswith(kind + ":b"):
                    flows[step][int(k[3:])] += v
    print(f"== {label}, year 3, per 1,000 people")
    rows = sorted(flows.items(), key=lambda kv: -sum(abs(x) for x in kv[1].values()))
    print(f"  {'step':42s}" + "".join(f"{n:>9s}" for n in NAMES))
    for step, row in rows:
        if sum(abs(x) for x in row.values()) < 3000:
            continue
        print(f"  {step:42s}" + "".join(f"{row.get(k, 0) / people[k] * 1000:9.1f}" for k in range(4)))
    tot = {k: sum(r.get(k, 0) for r in flows.values()) for k in range(4)}
    print(f"  {'net':42s}" + "".join(f"{tot[k] / people[k] * 1000:9.1f}" for k in range(4)))
for kind in ("wallet", "treasury"):
    print(kind, "month 36 per 1,000 people", {NAMES[k]: round(sum(b[kind] for b in last["burgs"] if band(b["people"]) == k) / people[k] * 1000, 1) for k in range(4)},
          "at 0", {NAMES[k]: sum(1 for b in last["burgs"] if band(b["people"]) == k and b[kind] <= 1) for k in range(4)})
