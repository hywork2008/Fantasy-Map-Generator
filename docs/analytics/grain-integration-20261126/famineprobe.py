"""Famine deaths by path and Market, merchant grain on vs off (grain-integration-20261126.md §16).

  python3 famineprobe.py <on.json> <off.json> [market id...]
Town deaths are estimated per month from the previous snapshot as demography-simulator.ts does:
ledger famine pop * min(.99, ((0.85 - fs) / 0.85)^2 / 12 * 0.08) below foodSecurity 0.85, and
overcrowding pop * |max(-0.5, 1 - pop / effectiveCapacity)| / 12 * 0.02, times populationRate.
The rest of the recorded famine (per State) is rural overcrowding.
"""
import json, sys
from collections import defaultdict

def load(p):
    d = json.load(open(p)); rate = d["populationRate"]; S = d["snapshots"]
    rec = defaultdict(float); led = defaultdict(float); crowd = defaultdict(float)
    led_m = defaultdict(float); crowd_m = defaultdict(float); rec_year = defaultdict(float)
    for prev, cur in zip(S, S[1:]):
        y = (cur["month"] - 1) // 12 + 1
        for s, v in cur["famineByState"].items(): rec[(y, int(s))] += v; rec_year[y] += v
        for b, mk, st, pop, fs, cap, eff, *_ in prev["burgs"]:
            if fs < 0.85:
                x = pop * rate * min(0.99, ((0.85 - fs) / 0.85) ** 2 / 12 * 0.08)
                led[(y, st)] += x; led_m[(y, mk)] += x
            if eff > 0 and pop > eff:
                x = pop * rate * min(0.5, pop / eff - 1) / 12 * 0.02
                crowd[(y, st)] += x; crowd_m[(y, mk)] += x
    return d, rec, led, crowd, led_m, crowd_m, rec_year

A, B = load(sys.argv[1]), load(sys.argv[2])
for name, (d, rec, led, crowd, led_m, crowd_m, ry) in (("on", A), ("off", B)):
    for y in (1, 2, 3):
        L = sum(v for k, v in led.items() if k[0] == y); C = sum(v for k, v in crowd.items() if k[0] == y)
        print(f"{name} year {y}: recorded {ry[y]:.0f}  town ledger famine {L:.0f}  town overcrowding {C:.0f}  rest (rural) {ry[y]-L-C:.0f}")
print("\nyear 3 by market: ledger famine on/off, overcrowding on/off")
mk = sorted({k[1] for k in list(A[4]) + list(A[5]) + list(B[4]) + list(B[5]) if k[0] == 3})
rows = []
for m in mk:
    a = (A[4].get((3, m), 0), B[4].get((3, m), 0), A[5].get((3, m), 0), B[5].get((3, m), 0))
    rows.append((a[0] + a[2] - a[1] - a[3], m, a))
for diff, m, a in sorted(rows, key=lambda r: -abs(r[0]))[:12]:
    print(f"  market {m:>3}: ledger {a[0]:6.0f}/{a[1]:<6.0f} crowd {a[2]:6.0f}/{a[3]:<6.0f} diff {diff:6.0f}")
for m in map(int, sys.argv[3:]):
    print(f"\nmarket {m}: month | on: need supplied budgetGap stockGap relief granary price farms fs pop/eff | off: same")
    for sa, sb in zip(A[0]["snapshots"], B[0]["snapshots"]):
        if sa["month"] % 3: continue
        def row(s):
            v = s["markets"].get(str(m)); bs = [b for b in s["burgs"] if b[1] == m]
            pop = sum(b[3] for b in bs); eff = sum(b[6] for b in bs); fs = min((b[4] for b in bs), default=1)
            return f"{v[0]:6.0f} {v[1]:6.0f} {v[2]:5.0f} {v[3]:5.0f} {v[4]:5.0f} {v[5]:6.0f} {v[6]:4.2f} {v[7]:6.0f} {fs:4.2f} {pop/eff if eff else 0:4.2f}"
        print(f"  {sa['month']:>2} | {row(sa)} | {row(sb)}")
