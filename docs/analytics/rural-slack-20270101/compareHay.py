#!/usr/bin/env python3
"""rural-slack-20270101.md §11: hayProbe.mts of several variants side by side, thousand tonnes and thousand days.

Usage: compareHay.py <variant.jsonl>...
"""
import json
import sys

runs = [[r for r in map(json.loads, open(p)) if "step" in r] for p in sys.argv[1:]]
KEYS = ("hayPlannedDays", "hayGivenDays", "careShortDays", "harvested", "hay", "purchased", "unmet")
print("step/month | " + " | ".join(KEYS))
for rows in zip(*runs):
    cells = [" / ".join(f"{r[k] / 1000:.0f}" if k != "unmet" else f"{100 * r[k] / r['required']:.3f}%" for r in rows) for k in KEYS]
    print(f"{rows[0]['step']}/{rows[0]['month']} | " + " | ".join(cells) + " | short cells " + "/".join(str(r["shortCells"]) for r in rows))
for key in ("harvested", "purchased", "sold", "hayGivenDays", "careShortDays"):
    totals = [sum(r[key] for r in run) for run in runs]
    print(key, [f"{t / 1000:.0f} ({100 * (t / totals[0] - 1):+.1f}%)" if totals[0] else t for t in totals])
for key in ("Sheep", "Cattle"):
    print(key, [f"{100 * (run[-1][key] / runs[0][-1][key] - 1):+.2f}%" for run in runs])
