#!/usr/bin/env python3
"""rural-slack-20270101.md §10: careProbe.mts before and after the herds' care was recounted, month by month.

Usage: compare.py <before.jsonl> <after.jsonl>
"""
import json
import sys

KEYS = ("milk", "wool", "Sheep", "Cattle", "Horses", "people", "livestockDays", "free")
before, after = ([r for r in map(json.loads, open(p)) if "month" in r] for p in sys.argv[1:3])
print("month | care | heads short of care |", " | ".join(KEYS))
for x, y in zip(before, after):
    change = " | ".join(f"{100 * (y[k] / x[k] - 1):+.1f}%" if x[k] else "-" for k in KEYS)
    print(f"{x['month']} | {x['care']:.3f} -> {y['care']:.3f} | {x['shortShare']:.3f} -> {y['shortShare']:.3f} | {change}")
total = {k: 100 * (sum(r[k] for r in after) / sum(r[k] for r in before) - 1) for k in ("milk", "wool")}
print("year", {k: f"{v:+.1f}%" for k, v in total.items()})
