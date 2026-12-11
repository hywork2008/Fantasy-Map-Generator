"""§25.14 of docs/plan/iron-supply.md: per map and iron good, months 1-6 of smithCapProbe: lots made, labour the
calibrated lots asked for and the share the domain cap took off, failed decisions and the inputs the town had none of.
Usage: python3 summarize.py <smith-cap raw dir> > summary.json
"""
import json
import sys
from collections import Counter
from pathlib import Path

out = {}
for path in sorted(Path(sys.argv[1]).glob("cap-*.jsonl")):
    months = [json.loads(line) for line in open(path)][1:]
    goods = {}
    for m in months:
        for name, r in m["goods"].items():
            g = goods.setdefault(name, {"made": 0, "asked": 0, "capped": 0, "calls": 0, "cappedCalls": 0,
                                        "noDecision": 0, "lacking": Counter()})
            for k in ("made", "asked", "capped", "calls", "cappedCalls", "noDecision"):
                g[k] += r[k]
            g["lacking"].update(r["lacking"])
    out[path.stem[4:]] = {
        name: {
            "madePerMonth": round(g["made"] / len(months), 1),
            "laborCappedShare": round(g["capped"] / g["asked"], 2) if g["asked"] else 0,
            "cappedCallShare": round(g["cappedCalls"] / g["calls"], 2) if g["calls"] else 0,
            "failedPerMonth": round(g["noDecision"] / len(months), 1),
            "lacking": dict(g["lacking"].most_common()),
        }
        for name, g in goods.items()
    }
print(json.dumps(out, ensure_ascii=False, indent=1))
