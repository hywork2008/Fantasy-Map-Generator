# -*- coding: utf-8 -*-
"""Buyer purchase room (probe.mts output): stage totals, noBuyerCash stops by good and importer, and each market's
cash, payables, commitments and room as the global trade passes start and end.

    python3 docs/analytics/buyer-room-20261122/analyze.py [room-2103.json] [fromMonth]
"""
import json
import sys
from collections import Counter, defaultdict

path = sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/buyer-room-20261122/room-2103.json"
start = int(sys.argv[2]) if len(sys.argv) > 2 else 25
d = json.load(open(path))
rows = [r for r in d["rows"] if r["month"] >= start]
print("months", rows[0]["month"], "-", rows[-1]["month"], "passes/month", [len(r["passes"]) for r in rows])

stage = Counter()
stageUnits = Counter()
byGood = defaultdict(Counter)
for r in rows:
    for k, v in r["stages"].items():
        g, s = k.rsplit("|", 1)
        stage[s] += v[0]
        stageUnits[s] += v[1]
        byGood[g][s] += v[0]
print("stage totals", dict(stage.most_common()))
print("deal value", round(sum(v[2] for r in rows for v in r["deals"].values())))
top = sorted(byGood.items(), key=lambda kv: -kv[1]["noBuyerCash"])[:15]
print("noBuyerCash by good (noBuyerCash / deal / speculative)")
for g, c in top:
    print(f"  {g:24s} {c['noBuyerCash']:5d} {c['deal']:5d} {c['speculative']:5d}")

blockImp = Counter()
for r in rows:
    for k, v in r["blocked"].items():
        g, imp, exp = k.split("|")
        blockImp[int(imp)] += v[0]
dealImp = defaultdict(float)
dealN = Counter()
for r in rows:
    for k, v in r["deals"].items():
        g, imp = k.split("|")
        dealImp[int(imp)] += v[2]
        dealN[int(imp)] += v[0]

# means over passes: balance, tradePayables, committed, escrow, grainPayable, goodsPayable, room (start) and room (end)
acc = defaultdict(lambda: [0.0] * 8)
n = 0
for r in rows:
    for p in r["passes"]:
        n += 1
        for m, v in p["start"].items():
            a = acc[int(m)]
            for i in range(7):
                a[i] += v[i]
            a[7] += (p.get("end") or p["start"])[m][6]
print("market  blocked deals dealValue | mean balance payables committed escrow grainPay goodsPay room0 roomEnd")
for m in sorted(acc, key=lambda m: -blockImp[m]):
    a = [x / n for x in acc[m]]
    print(f"{m:4d} {blockImp[m]:7d} {dealN[m]:5d} {dealImp[m]:9.0f} | " + " ".join(f"{x:8.0f}" for x in a))
