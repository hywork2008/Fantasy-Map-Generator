"""I15 of docs/plan/iron-supply.md §24: great houses carrying metal up to `metalMaxTradeDays` 90 (`m-*`) against I14 (`n-*`, 50 days),
both scripts/auditShipEarnings.mts output, summarized as I14 (nails-country-i14-20261211/compare.py) plus the Iron Ingot trade gates.
Usage: python3 compare.py <I14 raw dir> <I15 raw dir> > compare.json
"""

import importlib.util
import json
import sys
from pathlib import Path

i13 = Path(__file__).resolve().parent.parent / "mine-haulage-i13-20261211" / "compare.py"
source = i13.read_text().split("\nresult = {}")[0]
module = {"__file__": str(i13)}
sys_argv, sys.argv = sys.argv, ["compare.py", sys.argv[1], sys.argv[1]]
exec(compile(source, str(i13), "exec"), module)
sys.argv = sys_argv
summarize, mean, SKIP = module["summarize"], module["mean"], module["SKIP"]


def nails(path):
    months = [json.loads(line) for line in path.open()][1:]
    body = [m for m in months if m["month"] > SKIP]
    out = {}
    for group in ["iron", "noIron"]:
        rows = [m["ironMarkets"]["Nails"][group] for m in body]
        out[f"nails:{group}"] = {
            "stock": round(mean(r["stock"] for r in rows), 1),
            "priceOverValue": round(mean(r["priceOverValue"] for r in rows), 3),
            "empty": round(mean(r["empty"] for r in rows), 1),
        }
    for channel in ["burg|ironware.townPurchase", "ruralHousehold|foodProcessing.householdBuy"]:
        out[channel] = round(
            mean(sum(v for k, v in m["economy"]["money"].items() if k.endswith(channel)) for m in body), 2
        )
    gates = {}
    for m in body:
        for key, value in m["metalTrade"].items():
            if key.startswith("Iron Ingot:"):
                gates[key[11:]] = gates.get(key[11:], 0) + value / len(body)
    out["ingotTrade"] = {k: round(v, 1) for k, v in sorted(gates.items())}
    return out


before, after = Path(sys.argv[1]), Path(sys.argv[2])
result = {}
for seed in ["2101", "2103", "2104", "2113"]:
    result[seed] = {}
    for key, path in (("before", before / f"n-{seed}.jsonl"), ("after", after / f"m-{seed}.jsonl")):
        result[seed][key] = {**summarize(path), **nails(path)}
print(json.dumps(result, indent=1, ensure_ascii=False))
