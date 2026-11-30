"""Compare wool-export-2103.json with livestock-values-20261120/horse-cap-2103.json (before wool export)."""
import json, statistics
RA = "docs/analytics/raw/livestock-values-20261120/horse-cap-2103.json"
import sys
RB = sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/wool-export-20261120/farmgate-2103.json"
def load(p): return {s["month"]: s for s in json.load(open(p))["snaps"]}
A, B = load(RA), load(RB)
HIST = (21, 24)  # cheap-grade wool, wheat kg per kg (wool-chain-prices-1300.md §2)
KG_PER_LOT, GRAIN_KG = 1500, 465
def wool_ratio(S, m):
    return S[m]["prices"]["Wool"] / S[m]["prices"]["Grain"] * GRAIN_KG / KG_PER_LOT
for name, S in (("before", A), ("export", B)):
    r = sum(wool_ratio(S, m) for m in (30, 36)) / 2
    print(f"{name}: wool price {S[36]['prices']['Wool']} value {S[36]['values']['Wool']}; grain kg/kg {r:.1f}; / history {r/HIST[1]:.2f}-{r/HIST[0]:.2f}")
    wm = S[36].get("woolMarkets") or S[24].get("woolMarkets") or []
    pr = sorted(m["priceRatio"] for m in wm if m.get("priceRatio"))
    if pr: print("   market price/value p10 p50 p90", round(pr[len(pr)//10],2), round(statistics.median(pr),2), round(pr[9*len(pr)//10],2), "n", len(pr))
y3 = lambda S, f: sum(f(S[m]) for m in range(25, 37))
for label, f in [
    ("unsold wool lots", lambda s: s["ruralGoods"]["unsold"].get("Wool", 0)),
    ("wool rural in lots", lambda s: s["ruralIn"].get("Wool", [0, 0])[0]),
    ("wool rural in value", lambda s: s["ruralIn"].get("Wool", [0, 0])[1]),
    ("wool staple export lots", lambda s: s["sinks"].get("stapleExport:Wool", [0, 0])[0]),
    ("wool trade departures lots", lambda s: s["sinks"].get("exportDeparture:Wool", [0, 0])[0]),
    ("wool recipe input lots", lambda s: s["sinks"].get("recipeInput:Wool", [0, 0])[0]),
    ("goodsVA", lambda s: s["goodsVA"]), ("staple", lambda s: s["staple"]),
]:
    print(label, round(y3(A, f)), round(y3(B, f)))
print("population m36", round(A[36]["heads"]), round(B[36]["heads"]))
for k in ("ruralHouseholds", "urbanHouseholds", "marketBalance", "burgTreasury", "stateTreasury", "tradeCapital"):
    print(k, round(A[36]["totals"][k]), round(B[36]["totals"][k]))
tot = lambda s: sum(v for v in s["totals"].values() if isinstance(v, (int, float)))
print("money total m12 m36", [round(tot(A[m])) for m in (12, 36)], [round(tot(B[m])) for m in (12, 36)])
print("sheep m36", round(A[36]["herds"]["Sheep"]), round(B[36]["herds"]["Sheep"]))
print("textile gaps m36", A[36].get("textileGaps"), "\n           ", B[36].get("textileGaps"))
for g in ("Wool Cloth", "Wool Garments", "Wool Blankets", "Linen Garments", "Garments"):
    print(g, (A[36]["prices"].get(g), B[36]["prices"].get(g)), "craft", (round(A[36]["craft"].get(g, 0)), round(B[36]["craft"].get(g, 0))))
print("food gap", A[36]["urbanFood"]["budgetGap"], B[36]["urbanFood"]["budgetGap"])
