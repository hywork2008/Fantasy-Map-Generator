"""Year-3 comparison of basket.mts outputs: python3 compare.py base.json new.json"""
import json
import sys


def summary(path):
    d = json.load(open(path))
    y3 = [s for s in d["snaps"] if s["month"] > 24]
    last = d["snaps"][-1]
    out = {}
    for k in last["textileGaps"]:
        need = sum(s["textileGaps"][k]["need"] for s in y3)
        sup = sum(s["textileGaps"][k]["supplied"] for s in y3)
        out[k] = f"{sup:,.0f} / {need:,.0f} ({sup / need:.0%})"
        out[k + " stockGap"] = round(sum(s["textileGaps"][k]["stockGap"] for s in y3))
        out[k + " budgetGap"] = round(sum(s["textileGaps"][k]["budgetGap"] for s in y3))
    for g in ("Flax", "Wool", "Linen", "Wool Cloth", "Hemp"):
        out[f"price {g} / value"] = round(last["prices"][g] / last["values"][g], 2)
    out["rural households m36"] = round(last["totals"]["ruralHouseholds"])
    out["urban households m36"] = round(last["totals"]["urbanHouseholds"])
    out["goodsVA y3"] = round(sum(s["goodsVA"] for s in y3))
    out["heads m36"] = round(last["heads"])
    out["urban food need m36"] = round(last["urbanFood"]["need"])
    out["staple median m36"] = last["stapleMedianPrice"]
    return out


a, b = summary(sys.argv[1]), summary(sys.argv[2])
for k in a:
    print(f"{k:32} {a[k]!s:>26} {b.get(k)!s:>26}")
