# Sums shoe-trace-<seed>.json into what stopped the Horseshoes target (docs/analytics/horseshoe-shortfall-a2-20261211.md).
# Usage: python3 summarize.py <shoe-trace.json> [charcoal-flow.json]
import json, sys, collections
d = json.load(open(sys.argv[1]))
B = d["burgs"]
out = collections.Counter()
for b in B:
    plans = [e for e in b["events"] if e["kind"] == "plan"]
    makes = [e for e in b["events"] if e["kind"] == "make" and e["good"] == "Horseshoes"]
    t = b["target0"]
    if not plans:
        out["no workforce left"] += t
        continue
    p = plans[0]
    if not p["ok"]:
        need_i, need_c = p["units"] * 0.1, p["units"] * 0.2
        if p["ingot"] <= 0.0005 or p["ingot"] < need_i - 0.001:
            out["no Iron Ingot"] += t
        elif p["charcoal"] <= 0.0005 or p["charcoal"] < need_c - 0.001:
            out["no Charcoal (Iron Ingot on the shelf)"] += t
        else:
            out["plan failed, other"] += t
        continue
    made = sum(e["made"] for e in makes)
    out["made"] += made
    short = t - made
    if short <= 0.01:
        continue
    last = makes[-1] if makes else None
    if last and last["made"] == 0 and last["treasury"] <= 0.01:
        out["cut: town purse empty"] += short
    elif last and last["made"] >= last["maxYield"] * 0.98:
        out["cut: shelves ran out"] += short
    else:
        out["cut: other"] += short
print("target", round(sum(b["target0"] for b in B), 1), "towns", len(B))
for k, v in out.most_common():
    print(f"  {k}: {v:.1f}")
if len(sys.argv) > 2:
    c = json.load(open(sys.argv[2]))
    print("charcoal floor", round(sum(m["floor"] for m in c["markets"].values()), 1), "flows", c["total"])
