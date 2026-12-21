"""Split the iron goods' unmade town floors by the market's Iron Ingot after production (docs/analytics/ingot-gap-20261220.md).

Usage: python3 split.py <raw dir> <prefix> <first month> <last month> <seed>...
A (market, month) is "out" when its Iron Ingot stock after the month's production is under 1 t, else "ample".
The month's `markets` row is read after the month's settlement, so it is the stock after production.
Prints, per map and good (Tools, Horseshoes, Nails): the floor, the lots left, the left by out/ample, and, where the
probe recorded them (gap2), the smallest cap of each manufacture and the planning diagnostics. Then, for the markets
without iron works that were out in at least 3 of the months, the Iron Ingot gates their pairs reached a month, by
whether the exporter has iron works, and the mean unit prices and costs of the unprofitable pairs.
"""

import json
import sys
from collections import defaultdict

raw, prefix, first, last = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
GOODS = ("Tools", "Horseshoes", "Nails")

for seed in sys.argv[5:]:
    lines = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")]
    info = {m["i"]: m for m in lines[0]["markets"]}
    months = [m for m in lines[1:] if first <= m["month"] <= last]
    n = len(months)
    print(f"== {seed} (months {first}-{last})")
    for good in GOODS:
        agg = defaultdict(lambda: defaultdict(float))
        for m in months:
            for key, row in m["smith"].items():
                market, name = key.split("|")
                if name != good:
                    continue
                cls = "out" if m["markets"][market][0] < 1 else "ample"
                a = agg[cls]
                a["start"] += row["start"] / n
                a["left"] += row["left"] / n
                a["made"] += row["made"] / n
                for cap, count in row.get("binding", {}).items():
                    a[f"cap:{cap}"] += count / n
                for plan, count in row.get("planning", {}).items():
                    a[f"plan:{plan}"] += count / n
        start = sum(a["start"] for a in agg.values())
        left = sum(a["left"] for a in agg.values())
        print(f"  {good}: floor {start:.1f} left {left:.1f} ({left / start:.0%})")
        for cls, a in agg.items():
            extra = {k: round(v, 1) for k, v in sorted(a.items(), key=lambda x: -x[1]) if ":" in k}
            print(f"    {cls}: left {a['left']:.1f} ({a['left'] / left:.0%}) made {a['made']:.1f} {extra}")
    out_months = defaultdict(int)
    for m in months:
        for market, (stock, _) in m["markets"].items():
            if stock < 1 and not info[int(market)]["iron"]:
                out_months[int(market)] += 1
    targets = {k for k, v in out_months.items() if v >= 3}
    gates = defaultdict(float)
    costs = defaultdict(lambda: [0.0] * 6)
    for m in months:
        for key, row in m["gates"].items():
            pair, stage = key.split("|")
            exporter, importer = (int(x) for x in pair.split(">"))
            if importer not in targets:
                continue
            src = "iron" if info[exporter]["iron"] else "other"
            gates[(src, stage)] += row["n"] / n
            if stage == "deal":
                gates[(src, "dealUnits")] += row["units"] / n
            if row.get("costs"):
                c = costs[src]
                for i in range(5):
                    c[i] += row["costs"][i]
                c[5] += row["n"]
    print(f"  out markets (>=3 months): {len(targets)}")
    for (src, stage), v in sorted(gates.items()):
        print(f"    from {src}: {stage} {v:.1f}")
    for src, c in costs.items():
        mean = [round(x / c[5], 2) for x in c[:5]]
        print(f"    unprofitable from {src}: exporter, importer price, transport, port, tax = {mean}")
