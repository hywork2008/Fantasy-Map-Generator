# -*- coding: utf-8 -*-
"""Year-3 workshop money of the town treasuries per 1,000 town people by market (sales in, materials and wages out), the
wages to the households, and the households' wallets in months of their food bill (after-bands-2103.json)."""
import json
from collections import defaultdict
import sys
s=json.load(open(sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/town-money-20261122/after-bands-2103.json"))["snaps"]
# treasury flows by market for workshop steps, year3
t=defaultdict(lambda: defaultdict(float)); w=defaultdict(lambda: defaultdict(float))
for x in s[24:36]:
    for st,row in x["steps"].items():
        for k,v in row.items():
            if k.startswith("t:m"): t[int(k[3:])][st]+=v
            if k.startswith("w:m"): w[int(k[3:])][st]+=v
ppl=defaultdict(float); wal=defaultdict(float); wal24=defaultdict(float)
for b in s[35]["burgs"]: ppl[b["market"]]+=b["people"]; wal[b["market"]]+=b["wallet"]
for b in s[23]["burgs"]: wal24[b["market"]]+=b["wallet"]
food=defaultdict(float)
for m in w: food[m]=-w[m]["food:consumption"]/12
print(" m  cons  burgLoopT  wagesW  ws-net  wal24/food wal36/food")
for m in sorted(ppl):
    c=t[m]["production:craftConsignments"]; bl=t[m]["production:burgLoop"]; wg=w[m]["production:burgLoop"]
    k=1000/ppl[m]
    print(f"{m:2} {c*k:6.0f} {bl*k:8.0f} {wg*k:6.0f} {(c+bl)*k:7.0f} {wal24[m]/food[m]:6.1f} {wal[m]/food[m]:6.1f}")
