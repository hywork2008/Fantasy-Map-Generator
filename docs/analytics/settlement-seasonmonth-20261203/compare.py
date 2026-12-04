#!/usr/bin/env python3
"""Two probe.mts runs of both maps: accounts, and the Goods whose yearly sources moved most.

  python3 docs/analytics/settlement-seasonmonth-20261203/compare.py <base> <candidate> [good ...]

With Goods named, also their sources month by month (docs/analytics/settlement-seasonmonth-20261203.md).
"""
import json
import sys

R = "docs/analytics/raw/settlement-baseline-20261202/"
K = sys.argv[1:3]
for n in (2201, 2203):
    b, c = (json.load(open(f"{R}{k}-{n}.json"))["months"] for k in K)
    new = [json.loads(x) for x in open(f"{R}{K[1]}-reports-{n}.ndjson")]
    first = next((m["month"] for m, o in zip(c, b) if m["hash"]["digest"] != o["hash"]["digest"]), None)
    print(f"\n== {n}: first different month {first}; residual money {max(r['conservation']['money'] for r in new):.1e}"
          f" goods {max(r['conservation']['goods'] for r in new):.1e}; undeclared {sum(len(r.get('undeclaredMoves', [])) for r in new)}")
    print("  % of base at m1 m6 m12 m18 m25; mean over months 13-24")
    for s in b[0]["stocks"]:
        if s == "stateCreditPool" or not b[24]["stocks"][s]:
            continue
        mean = sum(m["stocks"][s] for m in c[12:24]) / (sum(m["stocks"][s] for m in b[12:24]) or 1) - 1
        print(f"  {s:18}" + "".join(f"{100 * (c[i - 1]['stocks'][s] / b[i - 1]['stocks'][s] - 1) if b[i - 1]['stocks'][s] else 0:>9.2f}" for i in (1, 6, 12, 18, 25)) + f"{100 * mean:>10.2f}")
    tot = lambda m: sum(v for k, v in m["stocks"].items() if k != "stateCreditPool")
    print(f"  total m25 {100 * (tot(c[24]) / tot(b[24]) - 1):.2f}%  sum|diff| m25 {sum(abs(c[24]['stocks'][a] - b[24]['stocks'][a]) for a in b[24]['stocks'] if a != 'stateCreditPool'):,.0f}")
    by = lambda ms, g, key="sources": [next((x[key] for x in m["goods"] if x["good"] == g), 0) for m in ms]
    rows = []
    for g in {x["good"] for m in b for x in m["goods"]}:
        o, w = by(b, g), by(c, g)
        if sum(o[12:24]) > 1000:
            rows.append((sum(w[12:24]) / sum(o[12:24]) - 1, sum(w[:12]) / max(1e-9, sum(o[:12])) - 1, sum(o[12:24]), g))
    print("  sources, months 13-24 / 1-12, most moved (>1,000 units a year)")
    for y2, y1, size, g in sorted(rows, key=lambda r: -abs(r[0]))[:14]:
        print(f"    {g:22}{size:>14,.0f}{100 * y2:>9.2f}{100 * y1:>9.2f}")
    for g in sys.argv[3:]:
        print(f"    {g} base", [round(v) for v in by(b, g)])
        print(f"    {g} new ", [round(v) for v in by(c, g)])
