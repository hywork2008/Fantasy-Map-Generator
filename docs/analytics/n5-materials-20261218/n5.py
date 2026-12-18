"""Materials and the towns' treasuries after L1-L5 (docs/plan/labor-per-good.md §11 N5).

Reads n5Probe.mts rows and, per map and run, writes:
- home: the farm families' monthly wool need and shortfall (raw wool lots), wardrobes and blankets needed and left
  unmet after home work, made at home, averaged over the months given (default 2-13, the balance's year);
- homeRoutes: how often each home route stopped, and on what, over the same months;
- balance: the world's annual balance (last 12 months) of the wool, linen and leather goods;
- goods: for Boots, Leather Goods and the four garments, the calibrated lots the month began with, made and left,
  and the labour left unmade by cause (analyze.py's stop_reason), averaged over months 7-12, per 1,000 town points.
Usage: python3 n5.py <raw dir> <out.json> <prefix>,<prefix> <seed>... [--months 2-13]
"""

import json
import os
import sys
from collections import defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "town-craft-gap-20261215"))
from analyze import stop_reason  # noqa: E402

HOME_KEYS = {"wn": "woolNeedLots", "ws": "woolShortLots", "gn": "garmentNeed", "gu": "garmentUnmet", "g": "garments",
             "lg": "linenGarments", "bn": "blanketNeed", "bu": "blanketUnmet", "bl": "blankets", "lu": "laborUsed",
             "lc": "laborCapacity", "hk": "homeWoolStock", "wst": "marketWoolStock"}
TOWN_GOODS = {"Boots", "Leather Goods", "Garments", "Wool Garments", "Undyed Wool Garments", "Linen Garments",
              "Wool Cloth", "Undyed Wool Cloth", "Linen"}


def read(path, months):
    rows = [json.loads(line) for line in open(path)]
    names = {int(k): v for k, v in rows[-1]["goodNames"].items()}
    balance = next(row for row in rows if "balance" in row)
    home = defaultdict(float)
    routes = defaultdict(float)
    prices = []
    count = 0
    town_months = 0
    population = 0.0
    goods = defaultdict(lambda: defaultdict(float))
    stops = defaultdict(lambda: defaultdict(float))
    for row in rows:
        if "month" not in row:
            continue
        if row["month"] in months:
            count += 1
            for market in row["markets"]:
                for key, name in HOME_KEYS.items():
                    home[name] += market.get(key) or 0
                for key, value in (market.get("rp") or {}).items():
                    routes[key] += value
                if market.get("wpr"):
                    prices.append(market["wpr"])
        if 7 <= row["month"] <= 12:
            town_months += 1
            for town in row["towns"]:
                population += town["p"] or 0
                planning = defaultdict(lambda: defaultdict(int))
                for stage, gid, constraints, n in town["d"]:
                    if stage == "planning" and gid is not None and constraints:
                        planning[gid][constraints] += n
                for good in town["g"]:
                    gid, start, floor, reserve, ordered, remaining, made, labor, lpl, attempts, caps = good
                    name = names.get(gid, str(gid))
                    if name not in TOWN_GOODS:
                        continue
                    g = goods[name]
                    g["madeLots"] += made
                    g["madeLabour"] += labor
                    if start is None:
                        continue
                    g["startLots"] += start
                    g["leftLots"] += remaining or 0
                    if remaining and remaining > 1e-3:
                        stops[name][stop_reason(good, planning.get(gid))] += remaining * lpl
    k = 1000 / population if population else 0
    prices.sort()
    return {
        "home": {name: round(value / max(1, count), 3) for name, value in home.items()},
        "homeWoolPriceMedian": prices[len(prices) // 2] if prices else None,
        "homeRoutes": {key: round(value / max(1, count), 2) for key, value in sorted(routes.items())},
        "balance": {row["good"]: {key: row[key] for key in ("supply", "uses", "unused", "stockChange", "groups")}
                    for row in balance["balance"]},
        "goods": {
            name: {
                **{key: round(value / town_months, 2) for key, value in values.items() if key.endswith("Lots")},
                "madeLabourPerK": round(values["madeLabour"] * k, 3),
                "leftLabourPerKByCause": {r: round(v * k, 3) for r, v in sorted(stops[name].items(), key=lambda x: -x[1])},
            }
            for name, values in sorted(goods.items())
        },
    }


def main():
    args = sys.argv[1:]
    months = set(range(2, 14))
    if "--months" in args:
        i = args.index("--months")
        a, b = args[i + 1].split("-")
        months = set(range(int(a), int(b) + 1))
        del args[i : i + 2]
    raw, out, prefixes, *seeds = args
    result = {seed: {p: read(os.path.join(raw, f"{p}-{seed}.jsonl"), months) for p in prefixes.split(",")}
              for seed in seeds}
    with open(out, "w") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()
