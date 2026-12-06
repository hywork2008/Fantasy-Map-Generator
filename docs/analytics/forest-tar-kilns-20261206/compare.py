"""Forest tar kilns, T3 (docs/plan/forest-tar-kilns.md §4): year-3 Tar, Ropes, Charcoal and Resin flows, the Tar
market and the farm households' tar sales, kilns off against on, from basket.mts runs.

    python3 compare.py <off.json> <on.json> [<off.json> <on.json> ...]

Flows are snap.tarFlows summed over months 25-36 ("+" source, "-" sink, "~" transfer). Tar market: stock summed over
the markets and price over value (mean of the markets), at months 24, 30 and 36; kiln markets: markets whose kilns
burned at month 36, and those whose kilns did not burn (town workshops). Rural tar sales: the rural purse inflow of the
production:forestTarKilns step (householdFlows), year 3.
"""
import json
import sys
from collections import defaultdict

YEAR3 = range(25, 37)


def load(path):
    return {s["month"]: s for s in json.load(open(path))["snaps"]}


def flows(S):
    out = defaultdict(float)
    for m in YEAR3:
        for key, units in (S.get(m, {}).get("tarFlows") or {}).items():
            out[key] += units
    return out


def market(S, m):
    rows = S.get(m, {}).get("tarMarkets") or []
    value = (S.get(36, {}).get("values") or {}).get("Tar") or 5
    stock = sum(r["stock"] for r in rows)
    ratio = sum(r["price"] for r in rows) / max(1, len(rows)) / value
    return stock, ratio, rows


def rural_sales(S):
    return sum(((S.get(m, {}).get("householdFlows") or {}).get("production:forestTarKilns") or {}).get("rural", 0) for m in YEAR3)


args = sys.argv[1:]
for off, on in zip(args[::2], args[1::2]):
    A, B = load(off), load(on)
    fa, fb = flows(A), flows(B)
    print(f"## {off.split('/')[-1]} -> {on.split('/')[-1]}")
    print("| flow (year 3) | off | on |")
    print("| --- | ---: | ---: |")
    for key in sorted(set(fa) | set(fb), key=lambda k: (k.split(":")[1], k)):
        if max(fa.get(key, 0), fb.get(key, 0)) < 0.05:
            continue
        print(f"| {key} | {fa.get(key, 0):.1f} | {fb.get(key, 0):.1f} |")
    print()
    print("| month | off stock | off price/value | on stock | on price/value | on kiln markets | on markets without kilns |")
    print("| ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for m in (12, 24, 30, 36):
        sa, ra, _ = market(A, m)
        sb, rb, rows = market(B, m)
        burning = sum(1 for r in rows if r["kilnCapacity"] > 0)
        print(f"| {m} | {sa:.1f} | {ra:.2f} | {sb:.1f} | {rb:.2f} | {burning} | {len(rows) - burning} |")
    print()
    print(f"rural tar sales, year 3: off {rural_sales(A):.0f}, on {rural_sales(B):.0f}")
    print()
