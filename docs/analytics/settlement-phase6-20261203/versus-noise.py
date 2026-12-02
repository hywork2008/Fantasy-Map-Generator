#!/usr/bin/env python3
"""Is the Phase 6 change larger than what a one-off change in one purse does? (docs/analytics/settlement-phase6-20261203.md)

  python3 docs/analytics/settlement-phase6-20261203/versus-noise.py [months=12,25]

Per map and account: the difference from the old code's run, in % of it, for the new code and for the old code with
one town's households starting 30 or 0.05 coin richer / poorer (noise-control.diff).
Then the sum of absolute differences over the accounts, month by month.
"""
import json
import sys

R = "docs/analytics/raw/settlement-baseline-20261202/"
months = [int(m) for m in (sys.argv[1] if len(sys.argv) > 1 else "12,25").split(",")]


def values(month):
    out = {k: v for k, v in month["stocks"].items() if k in (
        "stateTreasury", "burgTreasury", "guilds", "urbanHouseholds", "ruralHouseholds", "marketBalance",
        "tradeCapital", "characters", "lordPurses")}
    out["money TOTAL"] = sum(v for k, v in month["stocks"].items() if k != "stateCreditPool")
    out["claims TOTAL"] = sum(month["claims"].values())
    goods = {g["good"]: g["closing"] for g in month["goods"]}
    # A Good with no flow in the month has no row.
    for name in ("Wheat", "Rye", "Barley", "Oats", "Salt", "Wood"):
        if name in goods:
            out[f"stock {name}"] = goods[name]
    cereals = [n for n in ("Wheat", "Rye", "Barley", "Oats") if n in goods]
    if len(cereals) == 4:
        out["stock 4 cereals"] = sum(goods[n] for n in cereals)
    return out


for n in (2201, 2203):
    runs = {k: json.load(open(f"{R}{f}-{n}.json"))["months"] for k, f in (
        ("base", "guildhall"), ("phase6", "phase6"), ("+30", "phase6-noise-plus30"), ("-30", "phase6-noise-minus30"),
        ("+0.05", "phase6-noise-plus"), ("-0.05", "phase6-noise-minus"))}
    for m in months:
        v = {k: values(r[m - 1]) for k, r in runs.items()}
        print(f"\n{n} month {m}\n{'':18}{'base':>14}" + "".join(f"{k + ' %':>11}" for k in list(runs)[1:]))
        for key, b in v["base"].items():
            if not all(key in x for x in v.values()):
                continue
            print(f"{key:18}{b:>14,.0f}" + "".join(f"{100 * (v[k][key] - b) / b:>11.2f}" for k in list(runs)[1:]))
    print()
    for k in list(runs)[1:]:
        total = []
        for b, c in zip(runs["base"], runs[k]):
            total.append(round(sum(abs(c["stocks"][a] - b["stocks"][a]) for a in b["stocks"] if a != "stateCreditPool")))
        print(f"{n} sum|diff| {k:>7}", total)
