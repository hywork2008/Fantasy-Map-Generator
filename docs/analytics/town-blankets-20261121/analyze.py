"""Town blankets and town food budget gap by market and town (probe.mts output).

python3 docs/analytics/town-blankets-20261121/analyze.py docs/analytics/raw/town-blankets-20261121/base-2103.json
"""
import json
import sys
from collections import defaultdict

d = json.load(open(sys.argv[1]))
snaps = d["snaps"]
last = snaps[-1]
print("month", last["month"])

# 1. Food budget gap by town over the recorded months: need = population * daily need * days / 12.
# The probe records wallets before/after the food step; a town is budget-bound when its wallet is
# (near) empty after the step.
gap_towns = defaultdict(lambda: {"months": 0, "pop": 0, "w0": 0, "treasury": 0, "market": None, "port": False})
for s in snaps:
    for b in s["burgs"]:
        f = b["food"]
        if not f:
            continue
        if f["w1"] < 0.01 and f["w0"] - f["w1"] >= 0:
            t = gap_towns[b["i"]]
            t["months"] += 1
            t["pop"] = b["population"]
            t["w0"] += f["w0"]
            t["treasury"] = b["treasury"]
            t["market"] = b["market"]
            t["port"] = b["port"]
burgs = {b["i"]: b for b in last["burgs"]}
n = len(burgs)
print(f"towns {n}; towns with an empty wallet after the food step in any of {len(snaps)} months: {len(gap_towns)}")
pops = sorted(b["population"] for b in burgs.values())
print("town population p25/p50/p75:", [round(pops[int(q * (len(pops) - 1))]) for q in (0.25, 0.5, 0.75)])
gp = sorted(t["pop"] for t in gap_towns.values())
if gp:
    print("gap-town population p25/p50/p75:", [round(gp[int(q * (len(gp) - 1))]) for q in (0.25, 0.5, 0.75)])
    print("gap towns with treasury < 1:", sum(1 for t in gap_towns.values() if t["treasury"] < 1))
    print("gap towns that are ports:", sum(1 for t in gap_towns.values() if t["port"]))
tot = defaultdict(float)
for m in last["markets"]:
    if m["urbanFood"]:
        for k, v in m["urbanFood"].items():
            tot[k] += v
print("urban food month", last["month"], {k: round(v) for k, v in tot.items()})
by_market = sorted(
    (m for m in last["markets"] if m["urbanFood"] and m["urbanFood"]["budgetGap"] > 0),
    key=lambda m: -m["urbanFood"]["budgetGap"],
)
print("markets with a food budget gap:", [(m["i"], round(m["urbanFood"]["budgetGap"]), round(m["urbanFood"]["need"])) for m in by_market[:10]])

# 2. Blankets by market (town buyers): need, supplied, budget left and the prices behind the workshops.
print("\nmarket | town need | supplied | budget left | blanket price/stock | wool cloth price/stock | wool price/stock | cloth cost per blanket")
cloth_per_blanket = 250 / 0.95 / 4000
rows = []
for m in last["markets"]:
    town = [b for b in m["blanketBuyers"] if not b["rural"]]
    need = sum(b["need"] for b in town)
    sup = sum(b["supplied"] for b in town)
    left = sum(b["remainingBudget"] for b in town)
    g = m["goods"]
    rows.append((need - sup, m["i"], need, sup, left, g["Wool Blankets"], g["Wool Cloth"], g["Wool"]))
for gap, i, need, sup, left, bl, wc, w in sorted(rows, reverse=True)[:15]:
    print(
        f"{i} | {need:.2f} | {sup:.2f} | {left:.0f} | {bl['price']:.1f}/{bl['stock']:.2f} | "
        f"{wc['price']:.0f}/{wc['stock']:.2f} | {w['price']:.1f}/{w['stock']:.1f} | {wc['price'] * cloth_per_blanket:.1f}"
    )

# 3. Workshop stops for blankets and wool cloth, summed over towns (last month).
# base-2103.json was written before the probe named goods by id: its labels are the next good in the
# list (Leather Goods for Wool Blankets, Wool Garments for Wool Cloth).
RENAME = {"Leather Goods": "Wool Blankets", "Wool Garments": "Wool Cloth"} if "--shifted" in sys.argv else {}
stops = defaultdict(float)
for b in last["burgs"]:
    for k, v in b["stops"].items():
        name, rest = k.split("|", 1)
        stops[f"{RENAME.get(name, name)}|{rest}"] += v
print("\nstops (output lots for execution rows, counts otherwise):")
for k, v in sorted(stops.items()):
    print(" ", k, round(v, 2))
