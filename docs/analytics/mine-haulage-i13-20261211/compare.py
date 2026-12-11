"""I13 of docs/plan/iron-supply.md §21: mines charging their carting (`fmg-mine-haulage-freight` on, `h-*`) against
their accessibility cutting their output (off), both scripts/auditShipEarnings.mts output. Off is N4's `c-*` for
2103/2104 (checked to match the off tree) and this run's `o-*` for 2101/2113.

Monthly means leave out the first 3 months. The iron losses come from iron-shortage-recheck-20261211/decompose.py.
Usage: python3 compare.py <raw dir> <N4 raw dir> > compare.json
"""

import importlib.util
import json
import sys
from collections import Counter
from pathlib import Path

root = Path(sys.argv[1])
n4_root = Path(sys.argv[2])
SKIP = 3
OFF = {"2101": root / "o-2101.jsonl", "2103": n4_root / "c-2103.jsonl", "2104": n4_root / "c-2104.jsonl", "2113": root / "o-2113.jsonl"}

spec = importlib.util.spec_from_file_location(
    "decompose", Path(__file__).resolve().parent.parent / "iron-shortage-recheck-20261211" / "decompose.py"
)
decompose = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decompose)


def mean(values):
    values = list(values)
    return sum(values) / len(values) if values else 0


def summarize(path):
    months = [json.loads(line) for line in path.open()][1:]
    body = [m for m in months if m["month"] > SKIP]
    out = {"months": len(months)}
    mined = Counter()
    for m in body:
        for commodity, row in m["extraction"]["mines"].items():
            mined[commodity] += row.get("units", 0) / len(body)
    out["minedPerMonth"] = {k: round(v, 1) for k, v in sorted(mined.items()) if v >= 0.05}
    out["haulagePaid"] = round(
        mean(sum(v for k, v in m["economy"]["money"].items() if k.endswith("extraction.haulage")) for m in body), 2
    )
    out["mineHeadPaid"] = round(
        mean(-sum(v for k, v in m["economy"]["money"].items() if k.endswith("extraction.mineHead")) for m in body), 2
    )
    prices = {}
    for name in ["Nails", "Tools", "Charcoal", "Wood"]:
        rows = [m["prices"]["goods"].get(name) for m in body]
        rows = [r for r in rows if r]
        if rows:
            prices[name] = round(mean(r["mean"] / r["value"] for r in rows), 3)
    out["priceOverValue"] = prices
    # Iron ore at the pithead (net of the carting when on), weighted by the mines' months; ingots by market group.
    pr = [r["priceRatio"] for m in body for r in m["extraction"]["ironMines"] if r.get("priceRatio") is not None]
    out["ironOrePitheadOverValue"] = round(mean(pr), 3)
    for group in ["iron", "noIron"]:
        rows = [m["ironMarkets"]["Iron Ingot"][group] for m in body]
        out[f"ingot:{group}"] = {
            "stock": round(mean(r["stock"] for r in rows), 1),
            "priceOverValue": round(mean(r["priceOverValue"] for r in rows), 3),
            "empty": round(mean(r["empty"] for r in rows), 1),
        }
    hk = [r["haulageKm"] for m in body for r in m["extraction"]["ironMines"] if r.get("haulageKm") is not None]
    if hk:
        out["ironMineHaulageKmMean"] = round(mean(hk), 1)
    waits = Counter()
    for m in months:
        waits.update(m["yardDays"]["materials"])
    out["yardMaterialWaitDays"] = sum(waits.values())
    out["population"] = round(mean(m["economy"]["population"] for m in body), 1)
    out["iron"] = decompose.summarize(path)
    return out


result = {}
for seed, off_path in OFF.items():
    on_path = root / f"h-{seed}.jsonl"
    result[seed] = {"off": summarize(off_path), "on": summarize(on_path)}
print(json.dumps(result, indent=1, ensure_ascii=False))
