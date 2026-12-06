"""Rope demand floor, R2: Ropes and Tar annual balances (annualBalance, [units, value]) at months 12, 24 and 36.

    python3 balance.py <run.json> [<run.json> ...]

supply = harvested + made; uses = used as is + processed; stock = all markets at the month's end.
"""
import json
import sys

for path in sys.argv[1:]:
    S = {s["month"]: s for s in json.load(open(path))["snaps"]}
    print(path.split("/")[-1])
    for good in ("Ropes", "Tar"):
        for m in (12, 24, 36):
            a = (S.get(m, {}).get("annualBalance") or {}).get(good)
            if a:
                print(f"  {good} m{m}: supply {a['supply'][0]:.0f} uses {a['uses'][0]:.0f} stock {a['stock']:.0f}")
