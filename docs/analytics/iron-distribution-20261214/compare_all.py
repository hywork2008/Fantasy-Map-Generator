"""Every good before (ab, the commit before options R1 and R2) and after (aa), months 25-36, by map
(iron-distribution.md §5 J-1.6 step 3). By good: the share of market-days its stock was empty, the deals and their
units, the stock and mean price over value, the units used (every sink but the departures to other markets) and made
(every source but the arrivals). Writes all goods per map, and prints the totals and the goods whose empty share or use
moved most.
Usage (repo root): python3 compare_all.py <raw dir> <out.json> [--before ab] [--after aa] <seed>...
"""
import collections
import json
import sys

raw, out_path, rest = sys.argv[1], sys.argv[2], sys.argv[3:]
prefixes = {"--before": "ab", "--after": "aa"}
seeds = []
while rest:
    if rest[0] in prefixes:
        prefixes[rest[0]] = rest[1]
        rest = rest[2:]
    else:
        seeds.append(rest.pop(0))
TRADE = {"exportDeparture", "importArrival"}


def summary(path):
    rows = [json.loads(line) for line in open(path)][1:]
    late = [r for r in rows if r["month"] >= 25]
    n = len(late)
    goods = collections.defaultdict(lambda: collections.defaultdict(float))
    for r in late:
        for g, rows_ in r["rows"].items():
            goods[g]["marketDays"] += rows_ * r["days"]
        for g, v in r["empty"].items():
            goods[g]["emptyDays"] += v
        for g, (count, units) in r["deals"].items():
            goods[g]["deals"] += count / n
            goods[g]["dealUnits"] += units / n
        for k, v in r["flows"].items():
            g, d, c = k.split("|")
            if c in TRADE:
                continue
            goods[g]["used" if d == "sink" else "made"] += v / n
        for g, v in r["stock"].items():
            goods[g]["stock"] += v / n
        for g, v in r["price"].items():
            goods[g]["price"] += v / n
    out = {}
    for g, v in goods.items():
        row = {k: round(x, 3) for k, x in v.items() if k not in ("marketDays", "emptyDays")}
        row["emptyShare"] = round(v["emptyDays"] / v["marketDays"], 4) if v["marketDays"] else 0
        out[g] = row
    return {"goods": out, "townPeople36": rows[-1]["townPeople"]}


result = {}
for seed in seeds:
    before = summary(f"{raw}/{prefixes['--before']}-{seed}.jsonl")
    after = summary(f"{raw}/{prefixes['--after']}-{seed}.jsonl")
    result[seed] = {"before": before, "after": after}
    b, a = before["goods"], after["goods"]
    names = sorted(set(b) | set(a))
    tot = lambda side, key: sum(side.get(g, {}).get(key, 0) for g in names)
    mean_empty = lambda side: sum(side.get(g, {}).get("emptyShare", 0) for g in names) / len(names)
    print(f"== {seed}: town people at month 36 {before['townPeople36']} -> {after['townPeople36']}")
    print(f"   mean empty share {mean_empty(b):.4f} -> {mean_empty(a):.4f}; deals {tot(b, 'deals'):.0f} -> {tot(a, 'deals'):.0f}")
    moved = sorted(names, key=lambda g: -abs(a.get(g, {}).get("emptyShare", 0) - b.get(g, {}).get("emptyShare", 0)))
    print("   empty share moved most:")
    for g in moved[:12]:
        x, y = b.get(g, {}), a.get(g, {})
        print(f"     {g:28} empty {x.get('emptyShare', 0):.3f} -> {y.get('emptyShare', 0):.3f}  used {x.get('used', 0):9.1f} -> {y.get('used', 0):9.1f}  stock {x.get('stock', 0):9.1f} -> {y.get('stock', 0):9.1f}")
    rel = [g for g in names if b.get(g, {}).get("used", 0) > 5]
    used_moved = sorted(rel, key=lambda g: abs(a.get(g, {}).get("used", 0) / b[g]["used"] - 1), reverse=True)
    print("   use moved most (goods used over 5 a month):")
    for g in used_moved[:12]:
        x, y = b[g], a.get(g, {})
        print(f"     {g:28} used {x.get('used', 0):9.1f} -> {y.get('used', 0):9.1f}  empty {x.get('emptyShare', 0):.3f} -> {y.get('emptyShare', 0):.3f}  deals {x.get('deals', 0):5.1f} -> {y.get('deals', 0):5.1f}")
json.dump(result, open(out_path, "w"), indent=1)
