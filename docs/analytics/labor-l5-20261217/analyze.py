"""labor-per-good.md §10 L5: the ledger's services per 1,000 town population points, months 7-12 (serviceProbe.mts).
The portage follows the fuel through the seasons, so it is also given over months 1-12 (`portageYear`).

Usage (repo root): python3 docs/analytics/labor-l5-20261217/analyze.py <raw dir> <out.json> 2101 2103 ...
Paris 1292 (Sussman table 16, per 1,000 taxpayers) is put per 1,000 townspeople by its shoemakers (15.5) against the
urban table's 15 (occupationalCalibration.ts `shoemaking`), as the table's F1 rows are.
"""

import json
import sys

COLUMNS = "burg population craft craftServices laundry barbering waterCarrying portage marketLaborForce residual".split()
PARIS = {"laundry": 3.0, "barbering": 10.4, "waterCarrying": 4.0, "portage": 7.9, "oldClothes": 8.3, "cobblers": 9.6}
TO_TOWN = 15 / 15.5

raw, out, *seeds = sys.argv[1:]
summary = {"parisPer1000": {k: round(v * TO_TOWN, 1) for k, v in PARIS.items()}}
for seed in seeds:
    sums = {c: 0.0 for c in COLUMNS[1:]}
    year_portage = year_population = 0.0
    with open(f"{raw}/l5-{seed}.jsonl") as f:
        for line in f:
            row = json.loads(line)
            if row.get("header"):
                continue
            year_portage += sum(town[7] for town in row["towns"])
            year_population += sum(town[1] for town in row["towns"])
            if not 7 <= row["month"] <= 12:
                continue
            for town in row["towns"]:
                for i, c in enumerate(COLUMNS[1:], 1):
                    sums[c] += town[i]
    pop = sums.pop("population")
    per = {c: round(v / pop * 1000, 2) for c, v in sums.items()}
    per["portageYear"] = round(year_portage / year_population * 1000, 2)
    per["townServices"] = round(sum(per[c] for c in ("laundry", "barbering", "waterCarrying", "portage")), 2)
    services = sum(sums[c] for c in ("laundry", "barbering", "waterCarrying", "portage"))
    per["unemployedShare"] = round(sums["residual"] / sums["marketLaborForce"], 3)
    # The ledger before L5 counted the craftsmen × the ratio in place of the services.
    per["unemployedShareByRatio"] = round(
        (sums["residual"] + services - sums["craftServices"]) / sums["marketLaborForce"], 3
    )
    summary[seed] = per
json.dump(summary, open(out, "w"), indent=1)
print(json.dumps(summary, indent=1))
