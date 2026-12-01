#!/usr/bin/env python3
"""Compare a run of settlement-baseline-20261202/probe.mts against the baseline (docs/analytics/settlement-baseline-20261202.md).

  python3 docs/analytics/settlement-baseline-20261202/compare.py <baseline.json> <candidate.json>

Prints the first month whose world digest differs, the hash sections that differ there, and the accounts that
moved. Exit 0 when every month's digest matches (a "same numbers" refactor), 1 otherwise.
"""
import json
import sys


def main(base_path: str, cand_path: str) -> int:
    base = json.load(open(base_path))
    cand = json.load(open(cand_path))
    if base["inputSha256"] != cand["inputSha256"] or base["settings"] != cand["settings"]:
        print("different map or settings: not comparable")
        return 2
    pairs = [("start", base["start"], cand["start"])] + [
        (f"month {b['month']}", b, c) for b, c in zip(base["months"], cand["months"])
    ]
    for label, b, c in pairs:
        if b["hash"]["digest"] == c["hash"]["digest"]:
            continue
        print(f"first difference: {label} {b.get('point')}")
        sections = [k for k in b["hash"]["sections"] if b["hash"]["sections"][k] != c["hash"]["sections"].get(k)]
        print("  hash sections:", ", ".join(sections))
        for key in sorted(set(b["stocks"]) | set(c["stocks"])):
            d = c["stocks"].get(key, 0) - b["stocks"].get(key, 0)
            if abs(d) > 1e-6:
                print(f"  money {key}: {b['stocks'].get(key, 0):,.2f} -> {c['stocks'].get(key, 0):,.2f} ({d:+,.4f})")
        for key in sorted(set(b["claims"]) | set(c["claims"])):
            d = c["claims"].get(key, 0) - b["claims"].get(key, 0)
            if abs(d) > 1e-6:
                print(f"  claim {key}: {d:+,.4f}")
        bg = {g["good"]: g for g in b.get("goods", [])}
        for g in c.get("goods", []):
            o = bg.get(g["good"])
            if o and abs(o["closing"] - g["closing"]) > 1e-6:
                print(f"  stock {g['good']}: {o['closing']:,.3f} -> {g['closing']:,.3f}")
        return 1
    months = min(len(base["months"]), len(cand["months"]))
    print(f"identical: start and {months} months")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
