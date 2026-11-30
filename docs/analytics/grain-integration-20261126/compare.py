"""Compare merchant grain trade on and off (grain-price-integration.md §9.6) from run.mts outputs.

  python3 compare.py <raw dir> on2 on-noarb off2 off-noarb
"""
import json, math, sys, statistics as st

raw, *names = sys.argv[1:]
runs = {n: json.load(open(f"{raw}/{n}-2103.json")) for n in names}

def lnstd(prices):
    v = [math.log(p) for p in prices.values() if p > 0]
    return st.pstdev(v) if len(v) > 1 else 0

def regress(xs, ys):
    mx, my = st.mean(xs), st.mean(ys)
    sxx = sum((x - mx) ** 2 for x in xs); sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    syy = sum((y - my) ** 2 for y in ys)
    return sxy / sxx, sxy / math.sqrt(sxx * syy)

print("month | " + " | ".join(f"{n} lnSD / town price" for n in names))
for m in (6, 8, 12, 18, 20, 24, 30, 32, 36):
    print(m, " | ".join(f"{lnstd(runs[n]['prices'][m]):.3f} / {runs[n]['rows'][m]['grainPrice']:.2f}" for n in names))

print("\nyearly: flows count, loaded, delivered; famine; unsold; max urban stress")
for n in names:
    r = runs[n]
    for y in range(3):
        fl = [f for m in range(1 + 12 * y, 13 + 12 * y) for f in (r.get("flows") or [[]] * 37)[m]]
        rows = r["rows"][1 + 12 * y: 13 + 12 * y]
        print(n, y + 1, len(fl), round(sum(f[2] for f in fl)), round(sum(f[3] for f in fl)),
              sum(x["famineDeaths"] for x in rows), rows[-1]["unsoldHarvest"], max(x["urbanStressMarkets"] for x in rows))

# Price against own harvest: ln(on price / off price) on ln(market weather harvest), per year.
pairs = [("on8", "off8"), ("on7", "off7"), ("on7-noarb", "off7"), ("on6", "off6"), ("on5", "off5"), ("on4", "off4"), ("on3", "off3"), ("on2", "off2"), ("on-noarb", "off-noarb")]
print("\nregression ln(price on/off) ~ ln(own harvest index)")
for a, b in pairs:
    if a not in runs or b not in runs: continue
    for yr in runs[a]["years"]:
        m = yr["month"] + 9  # after that year's harvest (months 10, 22, 34 as in price-spread-20261126 §4.2)
        if m > 36: continue
        pa, pb = runs[a]["prices"][m], runs[b]["prices"][m]
        xs, ys = [], []
        for k, h in yr["marketHarvest"].items():
            if k in pa and k in pb and h > 0:
                xs.append(math.log(h)); ys.append(math.log(pa[k] / pb[k]))
        if len(xs) > 2:
            s, r = regress(xs, ys)
            print(a, yr["year"], m, f"slope {s:.2f} r {r:.2f} sd ln price {st.pstdev(ys):.3f} sd ln harvest {st.pstdev(xs):.3f}")

# Flows by freight: gap closed? importer price after - exporter price vs cost.
for n in names:
    fl = [f for ms in (runs[n].get("flows") or []) for f in ms]
    if not fl: continue
    gaps = [f[5] - f[4] - f[6] for f in fl]
    print(f"\n{n} shipments {len(fl)}: residual gap after (median) {st.median(gaps):.3f}, cost median {st.median(f[6] for f in fl):.3f}, loaded median {st.median(f[2] for f in fl):.0f}")
    pairsset = {(f[0], f[1]) for f in fl}
    print(" distinct pairs", len(pairsset))
