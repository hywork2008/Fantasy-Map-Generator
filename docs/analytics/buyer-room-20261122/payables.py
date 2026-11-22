# -*- coding: utf-8 -*-
"""World total of markets' cash and trade payables at the start of each month's global trade pass (probe.mts output).

    python3 docs/analytics/buyer-room-20261122/payables.py room-2103.json [...]
"""
import json
import sys

for path in sys.argv[1:]:
    d = json.load(open(path))
    print(path)
    for r in d["rows"]:
        for p in r["passes"]:
            bal = sum(v[0] for v in p["start"].values())
            pay = sum(v[1] for v in p["start"].values())
            room = sum(v[6] for v in p["start"].values())
            print(f"  {r['month']:2d} cash {bal:7.0f} payables {pay:6.0f} room {room:7.0f}")
