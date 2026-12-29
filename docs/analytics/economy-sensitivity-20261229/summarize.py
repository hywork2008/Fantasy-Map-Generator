#!/usr/bin/env python3
"""Compares each lever's run with the base run (docs/analytics/economy-sensitivity-20261229.md).

  summarize.py <run dir> [--json summary.json] [--good NAME]

Window: months 13-24. Per good:
  price = mean over the months of the markets' median price / value, times the value, in coins
  made  = every source flow but trade between markets and returned containers, units
  used  = every sink flow but trade between markets, units
  stock = mean of the months' end stocks over the markets, units
A change counts when it is at least 5%, over twice the largest change the three noise runs made, and over twice the
median change of all the levers: some goods (Wine, Smoked Cheese) move about as far whatever is changed, more than the
noise runs show.
"""
import argparse
import json
from collections import defaultdict
from pathlib import Path
from statistics import median

LEVERS = {
    "nails_x2": "釘の必要量 2倍",
    "tools_up": "町の道具の必要量 +50%",
    "shoes_up": "靴の必要量 +25%",
    "candles_up": "蝋燭の必要量 +50%",
    "masonry_up": "町の石とれんがの必要量 +60%",
    "woolwear_up": "毛の衣服の必要量 +20%",
    "linenwear_up": "亜麻の衣服の必要量 +20%",
    "salt_up": "家の塩の必要量 +50%",
    "fuel_up": "家の燃料の必要量 +20%",
    "sheep_down": "農村1人の羊 -20%",
    "iron_ore_down": "鉄鉱床の能力 -30%",
    "iron_value_up": "鉄の延べ棒の値 +25%",
    "wood_value_up": "木材の値 +50%",
    "wage_up": "賃金 +20%",
    "freight_x2": "陸の運賃 2倍",
    "townpay_up": "農家が町へ払う割合 0.3→0.5",
    "money_up": "始まりのお金 +25%",
    "rain_down": "雨 -20%",
    "cold": "気温 -2°C",
}
NOISE = ["noise_a", "noise_b", "noise_c"]
WINDOW = range(13, 25)
NOT_MADE = {"+importArrival", "+containerReturn"}
NOT_USED = {"-exportDeparture"}
METRICS = ["price", "made", "used", "stock"]


def measure(run):
    goods = defaultdict(lambda: dict.fromkeys(METRICS, 0.0))
    totals, stops, uses, targets = (defaultdict(float) for _ in range(4))
    months = [m for m in run["months"] if m["month"] in WINDOW]
    for m in months:
        for name, row in m["goods"].items():
            goods[name]["price"] += row["price"] * run["values"][name] / len(months)
            goods[name]["stock"] += row["stock"] / len(months)
        for key, units in m["flows"].items():
            name, flow = key.split("|")
            category = flow.split(">")[0]
            if flow[0] == "+" and category not in NOT_MADE:
                goods[name]["made"] += units
            if flow[0] == "-" and category not in NOT_USED:
                goods[name]["used"] += units
                uses[key] += units
        for key, value in m["totals"].items():
            totals[key] += value / len(months)
        for key, value in m["craft"].items():
            totals[f"craft:{key}"] += value / len(months)
        for key, value in m["stops"].items():
            stops[key] += value
        for key, (lots, left) in m["targets"].items():
            targets[key + "|target"] += lots
            targets[key + "|left"] += left
    for need in [k for k in totals if k.endswith("Need")]:
        supplied = totals.get(need[:-4] + "Supplied", totals.get("feedEaten") if need == "feedNeed" else None)
        if supplied is not None and totals[need]:
            totals[need[:-4] + "Share"] = supplied / totals[need]
    return {"goods": goods, "totals": totals, "stops": stops, "uses": uses, "targets": targets}


def change(after, before):
    return (after / before - 1) * 100 if before else (0.0 if not after else 999.0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("dir", type=Path)
    parser.add_argument("--json", type=Path)
    parser.add_argument("--good")
    args = parser.parse_args()
    runs = {p.stem.rsplit("-", 1)[0]: json.loads(p.read_text()) for p in args.dir.glob("*.json")}
    seen = {lever: measure(run) for lever, run in runs.items()}
    base, values = seen["base"], runs["base"]["values"]

    # Goods with next to no money in them swing by large percentages and tell nothing.
    size = {n: max(g["made"], g["used"]) * values[n] for n, g in base["goods"].items()}
    kept = [n for n, s in size.items() if s >= 300]
    moves = {
        (x, n, k): abs(change(seen[x]["goods"][n][k], base["goods"][n][k])) for x in seen for n in kept for k in METRICS
    }
    levers = [x for x in LEVERS if x in seen]
    chance = {
        (n, k): max(5.0, 2 * max(moves[x, n, k] for x in NOISE), 2 * median(moves[x, n, k] for x in levers))
        for n in kept
        for k in METRICS
    }
    goods = {}
    for name in kept:
        for lever in LEVERS:
            if lever not in seen:
                continue
            row = {}
            for key in METRICS:
                delta = change(seen[lever]["goods"][name][key], base["goods"][name][key])
                if abs(delta) >= chance[name, key]:
                    row[key] = round(delta)
            if row:
                goods.setdefault(name, {})[lever] = row
    if args.json:
        lines = [f"    {json.dumps(n, ensure_ascii=False)}: {json.dumps(r, ensure_ascii=False)}" for n, r in sorted(goods.items())]
        labels = json.dumps(LEVERS, ensure_ascii=False, indent=4).replace("\n}", "\n  }")
        args.json.write_text('{\n  "levers": ' + labels + ',\n  "goods": {\n' + ",\n".join(lines) + "\n  }\n}\n")

    if args.good:
        n = args.good
        total = sum(v for k, v in base["uses"].items() if k.split("|")[0] == n) or 1
        print("base", {k: round(v, 2) for k, v in base["goods"][n].items()})
        for k, v in sorted(base["uses"].items(), key=lambda kv: -kv[1]):
            if k.split("|")[0] == n and v / total > 0.005:
                print(f"  {v / total:6.1%} {k.split('|')[1]}")
        print("stops", {k.split("|")[1]: v for k, v in base["stops"].items() if k.split("|")[0] == n})
        print("levers", json.dumps(goods.get(n, {}), ensure_ascii=False))
        return

    noisy = sorted(chance.values())
    print(f"{len(kept)} goods; threshold median {noisy[len(noisy) // 2]:.0f}%, 90th {noisy[int(len(noisy) * 0.9)]:.0f}%")
    for lever, label in LEVERS.items():
        if lever not in seen:
            continue
        rows = [(n, r[lever]) for n, r in goods.items() if lever in r]
        rows.sort(key=lambda x: -max(min(abs(v), 200) for v in x[1].values()) * min(size[x[0]], 20000) ** 0.3)
        print(f"\n### {lever} {label}: {len(rows)} goods")
        print("; ".join(f"{n} " + "/".join(f"{k[0]}{v:+d}" for k, v in r.items()) for n, r in rows[:32]))
        moved = []
        for key, before in base["totals"].items():
            limit = max([1.0] + [2 * abs(change(seen[x]["totals"][key], before)) for x in NOISE if x in seen])
            delta = change(seen[lever]["totals"][key], before)
            if abs(delta) >= limit and not key.endswith(("Supplied", "feedEaten")):
                moved.append(f"{key} {delta:+.1f}")
        print("  totals:", ", ".join(moved))


main()
