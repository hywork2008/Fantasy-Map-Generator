"""Summarise employmentProbe rows (docs/plan/town-employment-and-poor.md E0).

Per map, for the last month of each year: over all towns, per 1,000 town people (population points), the adults, the
household care, the market labour force, the craft workforce (adults and the children's work less the basic
industries) and the points the workshops used, and the display ledger's sectors, service demand and residual; the
share of the craft workforce used, overall and by town size; and the towns by that share.
Usage: python3 analyze.py <raw dir> <prefix> <map> [<map> ...]  → prints JSON
"""

import json
import sys

COLS = (
    "burgId population adults householdCare marketLaborForce administration mining smelting quarrying construction "
    "trade strategicIndustry craft serviceDemand residual craftWorkforce craftUsed householdWealth treasury"
).split()
C = {name: k for k, name in enumerate(COLS)}
SIZES = ((0, 1), (1, 5), (5, 20), (20, 1e9))


def month_summary(towns):
    pop = sum(t[C["population"]] for t in towns)
    per1000 = {
        name: round(sum(t[C[name]] for t in towns) / pop * 1000, 1)
        for name in COLS[2:17]
    }
    used = sum(t[C["craftUsed"]] for t in towns)
    workforce = sum(t[C["craftWorkforce"]] for t in towns)
    by_size = {}
    for lo, hi in SIZES:
        group = [t for t in towns if lo <= t[C["population"]] < hi]
        w = sum(t[C["craftWorkforce"]] for t in group)
        by_size[f"{lo}-{hi if hi < 1e9 else ''}"] = {
            "towns": len(group),
            "people": round(sum(t[C["population"]] for t in group)),
            "usedShare": round(sum(t[C["craftUsed"]] for t in group) / w, 3) if w else None,
            "wealthPerPerson": round(sum(t[C["householdWealth"]] for t in group) / max(1e-9, sum(t[C["population"]] for t in group)), 1),
        }
    shares = sorted(t[C["craftUsed"]] / t[C["craftWorkforce"]] for t in towns if t[C["craftWorkforce"]] > 0)
    q = lambda p: round(shares[min(len(shares) - 1, int(p * len(shares)))], 3) if shares else None  # noqa: E731
    return {
        "towns": len(towns),
        "people": round(pop),
        "per1000People": per1000,
        "craftUsedShare": round(used / workforce, 3) if workforce else None,
        "craftUsedShareQuantiles[10,25,50,75,90]": [q(p) for p in (0.1, 0.25, 0.5, 0.75, 0.9)],
        "bySize": by_size,
    }


def main():
    raw, prefix, *maps = sys.argv[1:]
    out = {}
    for name in maps:
        rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{name}.jsonl")]
        rows = [r for r in rows if not r.get("header")]
        out[name] = {f"month{r['month']}": month_summary(r["towns"]) for r in rows if r["month"] % 12 == 0}
    json.dump(out, sys.stdout, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
