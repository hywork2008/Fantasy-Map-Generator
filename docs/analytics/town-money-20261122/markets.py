# -*- coding: utf-8 -*-
"""Year-3 town household flows per 1,000 town people by market, and empty wallets / zero treasuries (bands.mts output).

    python3 docs/analytics/town-money-20261122/markets.py [bands-2103.json]
"""
import json
import sys
from collections import defaultdict

path = sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/town-money-20261122/bands-2103.json"
snaps = json.load(open(path))["snaps"]
y3 = snaps[24:36]
last = snaps[35]
people = defaultdict(float)
for b in last["burgs"]:
    people[b["market"]] += b["people"]
STEPS = ["production:ruralSpending", "food:consumption", "production:householdHeating", "production:slaughter", "production:householdSpending", "production:burgLoop", "taxes:characterLivingCosts"]
flows = defaultdict(lambda: defaultdict(float))
tflows = defaultdict(lambda: defaultdict(float))
for s in y3:
    for step, row in s["steps"].items():
        for k, v in row.items():
            if k.startswith("w:m"):
                flows[int(k[3:])][step] += v
            elif k.startswith("t:m"):
                tflows[int(k[3:])][step] += v
empty = defaultdict(int)
zero = defaultdict(int)
for s in snaps[29:36]:
    for b in s["burgs"]:
        empty[b["market"]] += b["wallet"] <= 1
        zero[b["market"]] += b["treasury"] <= 1
mk = {m["i"]: m for m in last["markets"]}
print(f"{'m':>3s} {'towns':>5s} {'people':>7s}" + "".join(f"{s.split(':')[1][:10]:>11s}" for s in STEPS) + f"{'net':>8s}{'tNet':>8s}{'empty':>6s}{'t0':>5s}{'mktBal':>9s}")
for m in sorted(people, key=lambda m: sum(flows[m].values()) / people[m]):
    f = flows[m]
    n = sum(1 for b in last["burgs"] if b["market"] == m)
    print(f"{m:3d} {n:5d} {people[m]:7.0f}" + "".join(f"{f.get(s, 0) / people[m] * 1000:11.1f}" for s in STEPS)
          + f"{sum(f.values()) / people[m] * 1000:8.1f}{sum(tflows[m].values()) / people[m] * 1000:8.1f}{empty[m]:6d}{zero[m]:5d}{mk.get(m, {}).get('balance', 0):9.0f}")
