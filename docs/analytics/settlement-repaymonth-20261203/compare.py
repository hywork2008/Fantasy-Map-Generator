#!/usr/bin/env python3
"""Quarter-day repayment in the settled month, against feedmonth-$N (docs/analytics/settlement-repaymonth-20261203.md).

  python3 docs/analytics/settlement-repaymonth-20261203/compare.py
"""
import json

R = "docs/analytics/raw/settlement-baseline-20261202/"
K = ("feedmonth", "repaymonth")
for n in (2201, 2203):
    runs = {k: json.load(open(f"{R}{k}-{n}.json"))["months"] for k in K}
    reps = {k: [json.loads(x) for x in open(f"{R}{k}-reports-{n}.ndjson")] for k in K}
    new = reps[K[1]]
    print(f"\n== {n}: residual money {max(r['conservation']['money'] for r in new):.1e} goods {max(r['conservation']['goods'] for r in new):.1e}"
          f" undeclared {sum(len(r.get('undeclaredMoves', [])) for r in new)}; settled months start at {reps[K[0]][0]['start']['month']}")
    for k in K:
        flow = lambda r, ch, kind: sum(f["amount"] for f in r["money"]["flows"] if f["channel"] == ch and f["kind"] == kind)
        rep = [round(flow(r, "rural.grainRepay", "ruralHousehold") / 1000, 1) for r in reps[k]]
        print(f"  {k:10} repaid k", rep, "sum", round(sum(rep)))
        print(f"  {k:10} owed k  ", [round(r["claims"]["closing"]["ruralGrain"] / 1000, 1) for r in reps[k]])
        for s in ("marketBalance", "burgTreasury", "ruralHouseholds"):
            print(f"  {k:10} {s[:8]}", [round(m["stocks"][s] / 1000) for m in runs[k]])
    b, c = runs[K[0]], runs[K[1]]
    print("  % of base at m1 m6 m12 m18 m25; mean over months 13-24")
    for s in b[0]["stocks"]:
        if s == "stateCreditPool" or not b[24]["stocks"][s]:
            continue
        mean = sum(m["stocks"][s] for m in c[12:24]) / sum(m["stocks"][s] for m in b[12:24]) - 1
        print(f"  {s:18}" + "".join(f"{100 * (c[i - 1]['stocks'][s] / b[i - 1]['stocks'][s] - 1) if b[i-1]['stocks'][s] else 0:>9.2f}" for i in (1, 6, 12, 18, 25)) + f"{100 * mean:>10.2f}")
    tot = lambda m: sum(v for k, v in m["stocks"].items() if k != "stateCreditPool")
    print(f"  total m25 {100 * (tot(c[24]) / tot(b[24]) - 1):.2f}%  sum|diff| m25 {sum(abs(c[24]['stocks'][a] - b[24]['stocks'][a]) for a in b[24]['stocks'] if a != 'stateCreditPool'):,.0f}")
    for g in ("Soap", "Bread", "Cloth", "Meat", "Leather", "Boots"):
        f = lambda ms, key: sum(x[key] for m in ms[12:24] for x in m["goods"] if x["good"] == g)
        if f(b, "sinks"):
            print(f"  {g} sinks m13-24 {f(b, 'sinks'):,.0f} -> {f(c, 'sinks'):,.0f} ({100 * (f(c, 'sinks') / f(b, 'sinks') - 1):+.2f}%)")
