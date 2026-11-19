"""Year-3 wool figures of two basket.mts runs: python3 compare.py before.json after.json"""
import json, sys

def year3(path):
    snaps = [s for s in json.load(open(path))["snaps"] if 25 <= s["month"] <= 36]
    last = snaps[-1]
    out = {}
    def add(k, v): out[k] = out.get(k, 0) + v
    for s in snaps:
        for m in s["woolMarkets"]:
            for k, v in m["flows"].items(): add(k, v)
            add("unsold", m["unsold"]); add("homeShort", m["homeShort"])
        for k, g in s["textileGaps"].items():
            add(k + ":need", g["need"]); add(k + ":supplied", g["supplied"])
    out["stock36"] = sum(m["stock"] for m in last["woolMarkets"])
    out["clothStock36"] = sum(m["clothStock"] for m in last["woolMarkets"])
    out["woolPrice"] = last["prices"]["Wool"] / last["values"]["Wool"]
    out["clothPrice"] = last["prices"]["Wool Cloth"] / last["values"]["Wool Cloth"]
    out["rural36"] = last["totals"]["ruralHouseholds"]; out["urban36"] = last["totals"]["urbanHouseholds"]
    out["va"] = sum(s["goodsVA"] for s in snaps); out["heads36"] = last["heads"]
    out["urbanFood36"] = last["urbanFood"]["need"]
    return out

a, b = year3(sys.argv[1]), year3(sys.argv[2])
for k in sorted(set(a) | set(b)):
    print(f"{k:45s} {a.get(k, 0):14.2f} {b.get(k, 0):14.2f}")
