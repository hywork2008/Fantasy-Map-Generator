"""Summarize needProbe.mts runs (docs/analytics/price-signal-20261221.md §9.1 and §9.3).

Usage:
  python3 needSummary.py goods <raw need dir> <raw econ dir> <run,...> <seed>... [--goods "Tools,Wool Blankets,..."]
  python3 needSummary.py ingot <raw need dir> <run,...> <seed> [--from 25] [--to 36]

goods (H16), over months 25-36 and per seed and run, for each good named (default: the goods whose trade deals fell
most between the first and the last run in econProbe.mts output):
  - deals per month (econProbe.mts);
  - short market-months: the share of the market-months with a priced demand in which the stock the pricing saw was
    under one month of that demand;
  - met: the world's uses of the year to month 36 over its priced demand (getGoodsAnnualBalance);
  and the iron shortfall's priced loss per month (observeIronShortfall).
ingot (H18), per market without ingot works: the mean stock at pricing, demand, short share, the cheapest landed cost
and its source (where recorded), and the Iron Ingot trade stages per month (deal = units).
"""

import json
import sys
from collections import defaultdict


def load(path):
    with open(path) as f:
        lines = [json.loads(line) for line in f if line.strip()]
    return lines[0], lines[1:]


def opt(args, key, default):
    if key in args:
        i = args.index(key)
        value = args[i + 1]
        del args[i : i + 2]
        return value
    return default


def deals_per_good(path, first, last):
    header, months = load(path)
    out = defaultdict(float)
    n = 0
    for rec in months:
        if first <= rec["month"] <= last:
            n += 1
            for gid, (count, _u, _v) in rec["deals"].items():
                out[int(gid)] += count
    return {g: v / n for g, v in out.items()}


def goods_mode(args):
    names_arg = opt(args, "--goods", None)
    need_dir, econ_dir, runs, seeds = args[0], args[1], args[2].split(","), args[3:]
    out = {}
    for seed in seeds:
        header, _ = load(f"{need_dir}/{runs[0]}-{seed}.jsonl")
        names = {g[0]: g[1] for g in header["goods"]}
        ids = {g[1]: g[0] for g in header["goods"]}
        deals = {run: deals_per_good(f"{econ_dir}/{run}-{seed}.jsonl", 25, 36) for run in runs}
        if names_arg:
            focus = [ids[n] for n in names_arg.split(",") if n in ids]
        else:
            fall = sorted(deals[runs[0]], key=lambda g: deals[runs[-1]].get(g, 0) - deals[runs[0]][g])
            focus = [g for g in fall if deals[runs[0]][g] - deals[runs[-1]].get(g, 0) >= 1][:15]
        rows = {}
        iron = {}
        for run in runs:
            _, months = load(f"{need_dir}/{run}-{seed}.jsonl")
            short = defaultdict(lambda: [0, 0])
            balance = {}
            loss = []
            for rec in months:
                if rec["month"] == 36:
                    balance = rec.get("balance", {})
                if not 25 <= rec["month"] <= 36:
                    continue
                loss.append(rec["iron"]["total"]["lossValue"])
                for _mid, byGood in rec["pricing"].items():
                    for gid, (demand, stock) in byGood.items():
                        row = short[int(gid)]
                        row[1] += 1
                        if stock < demand:
                            row[0] += 1
            iron[run] = round(sum(loss) / len(loss), 1) if loss else None
            for g in focus:
                b = balance.get(str(g)) or {}
                demand = b.get("demand")
                rows.setdefault(names[g], {})[run] = {
                    "deals": round(deals[run].get(g, 0), 1),
                    "shortShare": round(short[g][0] / short[g][1], 3) if short[g][1] else None,
                    "met": round(b["uses"][0] / demand, 3) if demand else None,
                    "demand": demand,
                    "uses": b.get("uses", [None])[0],
                }
        out[seed] = {"goods": rows, "ironLossPerMonth": iron}
    json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
    print()


def ingot_mode(args):
    first = int(opt(args, "--from", 25))
    last = int(opt(args, "--to", 36))
    need_dir, runs, seed = args[0], args[1].split(","), args[2]
    out = {}
    for run in runs:
        header, months = load(f"{need_dir}/{run}-{seed}.jsonl")
        ingot = next(g[0] for g in header["goods"] if g[1] == "Iron Ingot")
        works = set(header["ingotWorks"])
        acc = defaultdict(lambda: defaultdict(float))
        n = 0
        for rec in months:
            if not first <= rec["month"] <= last:
                continue
            n += 1
            for mid, byGood in rec["pricing"].items():
                if int(mid) in works:
                    continue
                d = byGood.get(str(ingot))
                if d:
                    a = acc[int(mid)]
                    a["demand"] += d[0]
                    a["stock"] += d[1]
                    a["short"] += 1 if d[1] < d[0] else 0
            for mid, stages in rec["ingotStages"].items():
                if int(mid) in works:
                    continue
                for stage, v in stages.items():
                    acc[int(mid)][stage] += v
            for mid, sources in (rec.get("landed") or {}).items():
                if int(mid) in works or not sources:
                    continue
                src, cost = min(sources.items(), key=lambda kv: kv[1])
                acc[int(mid)]["landed"] += cost
                acc[int(mid)][f"source:{src}"] += 1
        out[run] = {
            mid: {k: round(v / n, 2) for k, v in sorted(a.items())} for mid, a in sorted(acc.items())
        }
    json.dump(out, sys.stdout, indent=1, ensure_ascii=False)
    print()


if __name__ == "__main__":
    mode, rest = sys.argv[1], sys.argv[2:]
    goods_mode(rest) if mode == "goods" else ingot_mode(rest)
