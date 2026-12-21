"""Sum shoeTrace.mts output over the recorded months into what stopped the Horseshoes floor (smith-labour-20261220.md).

Usage: python3 summarizeTrace.py <shoe-trace.json>...
The reasons are those of horseshoe-shortfall-20261220/summarize.py, read on the town's first Horseshoes plan of the month
(the shelves of Iron Ingot and Charcoal at that plan), in lots a month. A failed plan with both shelves full enough is
split further by the constraints the plan added.
"""

import json
import sys
from collections import Counter

for path in sys.argv[1:]:
    data = json.load(open(path))
    burgs = data["burgs"]
    months = len({b.get("month", data["month"]) for b in burgs}) or 1
    out = Counter()
    for b in burgs:
        plans = [e for e in b["events"] if e["kind"] == "plan"]
        makes = [e for e in b["events"] if e["kind"] == "make" and e["good"] == "Horseshoes"]
        target = b["target0"]
        if not plans:
            out["no workforce left"] += target
            continue
        plan = plans[0]
        if not plan["ok"]:
            need_ingot, need_charcoal = plan["units"] * 0.1, plan["units"] * 0.2
            if plan["ingot"] <= 0.0005 or plan["ingot"] < need_ingot - 0.001:
                out["no Iron Ingot"] += target
            elif plan["charcoal"] <= 0.0005 or plan["charcoal"] < need_charcoal - 0.001:
                out["no Charcoal (Iron Ingot on the shelf)"] += target
            else:
                out[f"plan failed, other: {','.join(plan['added']) or '-'}"] += target
            continue
        made = sum(e["made"] for e in makes)
        out["made"] += made
        short = target - made
        if short <= 0.01:
            continue
        last = makes[-1] if makes else None
        if last and last["made"] == 0 and last["treasury"] <= 0.01:
            out["cut: town purse empty"] += short
        elif last and last["made"] >= last["maxYield"] * 0.98:
            out["cut: shelves ran out"] += short
        elif not makes:
            out["plan ok, no make"] += short
        else:
            out["cut: other"] += short
    total = sum(b["target0"] for b in burgs)
    print(f"{path}: months {months}, floor {total / months:.1f} lots a month")
    for key, value in out.most_common():
        print(f"  {key}: {value / months:.1f} ({value / total:.0%})")
