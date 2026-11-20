"""Compare livestock-2103.json (c.1300 livestock values) with legacy-2103.json (former values), year 3."""
import json, sys
R = sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/livestock-values-20261120"
HIST = {"Cattle": 475, "Sheep": 79, "Pig": 226, "Horses": 762}
PER = {"Cattle": 1, "Sheep": 1, "Pig": 1, "Horses": 25}
def load(name):
    return {s["month"]: s for s in json.load(open(f"{R}/{name}"))["snaps"]}
runs = {"legacy": load("legacy-2103.json"), "1300": load("livestock-2103.json")}
def year3(S, key):
    return sum(S[m].get(key, 0) or 0 for m in range(25, 37))
print("== prices / history (grain kg), mean of months 30 and 36; price/value p50 and share at floor, month 36")
for g in HIST:
    row = []
    for n, S in runs.items():
        r = sum(S[m]["prices"][g] / S[m]["prices"]["Grain"] * 465 / PER[g] / HIST[g] for m in (30, 36)) / 2
        lr = S[36]["livestockRatios"][g]
        row.append(f"{n}: {r:.2f} (p/v {lr['p50']:.2f}, floor {lr['atFloor']:.2f})")
    print(g, " | ".join(row))
print("== herds, month 36 (and 30)")
for g in ["Cattle", "Sheep", "Pig", "Goats", "Horses"]:
    print(g, {n: (round(S[36]["herds"].get(g, 0)), round(S[30]["herds"].get(g, 0))) for n, S in runs.items()})
print("== year 3 sums")
for k in ["goodsVA", "produced", "used", "staple", "services"]:
    print(k, {n: round(year3(S, k)) for n, S in runs.items()})
print("population m36", {n: round(S[36]["heads"]) for n, S in runs.items()})
print("== prices month 36 (median) and value")
for g in ["Grain", "Meat", "Hides", "Leather", "Tallow", "Tallow Candles", "Soap", "Cheese", "Butter", "Wool", "Fodder", "Carts", "Wagons", "Boots"]:
    print(g, {n: (S[36]["prices"].get(g), S[36].get("values", {}).get(g)) for n, S in runs.items()})
print("== craft output, months 31-36 (lots)")
for g in ["Meat", "Leather", "Hides", "Tallow", "Tallow Candles", "Soap", "Salted Meat", "Sausages", "Carts", "Wagons", "Boots", "Harnesses"]:
    print(g, {n: round(S[36]["craft"].get(g, 0), 1) for n, S in runs.items()})
print("== household money (totals) month 36")
for n, S in runs.items():
    t = S[36]["totals"]
    print(n, {k: round(v) for k, v in t.items() if isinstance(v, (int, float))})
print("== urban food stress month 36", {n: S[36]["urbanFood"] for n, S in runs.items()})
