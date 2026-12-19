"""The towns' and the village shoemakers' Boots (docs/plan/labor-per-good.md §10 L2).

Reads laborProbe.mts rows and, per map, averages over the months given (default 7-12):
the towns' population points, the workshops' labour (`u`), the village shoemakers' labour (`vu`),
and Boots: the calibrated lots the month began with, the lots made, the lots left unmade, the labour.
Labour is in points per 1,000 town population points, a month (people per 1,000 townsfolk).
Usage: python3 boots.py <raw dir> <prefix> <out.json> <seed>... [--months 7-12]
"""

import json
import sys


def main():
    args = sys.argv[1:]
    months = (7, 12)
    if "--months" in args:
        i = args.index("--months")
        a, b = args[i + 1].split("-")
        months = (int(a), int(b))
        del args[i : i + 2]
    raw, prefix, out, *seeds = args
    result = {}
    for seed in seeds:
        rows = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")]
        names = rows[-1]["goodNames"]
        boots = next(int(gid) for gid, name in names.items() if name == "Boots")
        sums = {"people": 0.0, "used": 0.0, "village": 0.0, "start": 0.0, "made": 0.0, "left": 0.0, "labor": 0.0}
        count = 0
        for row in rows:
            if "month" not in row or not (months[0] <= row["month"] <= months[1]):
                continue
            count += 1
            for town in row["towns"]:
                sums["people"] += town["p"]
                sums["used"] += town["u"]
                sums["village"] += town.get("vu", 0)
                for good in town["g"]:
                    if good[0] != boots:
                        continue
                    sums["start"] += good[1] or 0
                    sums["left"] += good[5] or 0
                    sums["made"] += good[6]
                    sums["labor"] += good[7]
        people = sums["people"] / count
        per_k = lambda value: round(value / count / people * 1000, 2)
        result[seed] = {
            "townPeoplePoints": round(people, 1),
            "workshopLabourPerK": per_k(sums["used"]),
            "villageShoemakersPerK": per_k(sums["village"]),
            "bootsLabourPerK": per_k(sums["labor"]),
            "townBootsLabourPerK": per_k(sums["labor"] - sums["village"]),
            "bootsLotsStart": round(sums["start"] / count, 1),
            "bootsLotsMade": round(sums["made"] / count, 1),
            "bootsLotsLeft": round(sums["left"] / count, 1),
        }
    json.dump(result, open(out, "w"), indent=2)
    print(json.dumps(result, indent=2))


main()
