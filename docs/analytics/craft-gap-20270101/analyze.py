#!/usr/bin/env python3
"""analyze.py <out.json>... : a year of craftProbe.mts: workers by guild and by good per 1,000 townspeople, the output
multipliers the workshops feel, and the days of work a person of the whole map takes from each trade."""
import json, sys
for f in sys.argv[1:]:
    d = json.load(open(f)); y = d["months"]; n = len(y); m = lambda k: sum(x[k] for x in y) / n
    T, R = m("town"), m("rural"); P = T + R
    print(f"## {f}: {n} months, townspeople {T:.0f}k, country {R:.0f}k ({100*T/P:.1f}% in towns); tool stock {m('felt'):.3f}, its output multiplier {m('tool'):.3f}; market people per townsperson {m('buyers'):.1f}")
    dom = {k: 1000 * sum(x["domains"].get(k, 0) for x in y) / n / T for k in y[-1]["domains"]}
    print("  guild workers /1000:", {k: round(v, 1) for k, v in sorted(dom.items(), key=lambda a: -a[1])}, f"sum {sum(dom.values()):.1f}; workshops {1000*m('workshops')/T:.1f}; village shoemakers {1000*m('village')/T:.2f}")
    print("  technique bonus:", {k: round(v, 2) for k, v in y[-1]["guild"].items()})
    g = {}
    for x in y:
        for k, v in x["goods"].items():
            r = g.setdefault(k, [0, 0]); r[0] += v[0]; r[1] += v[1]
    for k, v in sorted(g.items(), key=lambda a: -a[1][1])[:24]:
        L = d["lots"][k]; eff = v[1] / v[0] * d["rate"] * 250 / 12
        print(f"   {k:20} {1000*v[1]/n/T:6.2f}/1000 town | {v[0]*(L.get('kg') or 0)/(P*1000):7.3f} kg a person of the map | days a lot: authored {L['days']:.3g}, spent {eff:.3g} (x{L['days']/eff:.2f}) | days a person of the map {v[1]*1000*250/12/(P*1000):.3f}")
    if f == sys.argv[1]: print("  settings", d["settings"])
