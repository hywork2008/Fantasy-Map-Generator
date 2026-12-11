"""Where the iron is lost between the deposits and the smiths (docs/plan/iron-supply.md §20): the iron mines'
capacity against what they gave, split by the extraction factors (workers, drainage, accessibility) and the gates
(ore price too low, nothing supplied); the iron smelters' capacity against the ore they smelted, split by what bound
them (their capacity, the market's Charcoal, the market's ore); and the ingots against the iron the people's floors call
for (0.285 kg a person a year, docs/plan/shipyard-nails-supply.md §10.5).
Reads scripts/auditShipEarnings.mts output (I12 `s-*`). Months 1-3 are left out.
Usage: python3 decompose.py <raw dir> <prefix> > decompose.json
"""

import json
import math
import statistics
import sys
from collections import defaultdict
from pathlib import Path

MAPS = ["2101", "2103", "2104", "2113"]
SKIP = 3
SMELTING_STOCK_SHARE = 0.5
# The economy counts people in thousands (populationRate 1000).
PEOPLE_PER_UNIT = 1000
KG_PER_PERSON_YEAR = 0.285


def summarize(path):
    months = [json.loads(line) for line in path.open()][1 + SKIP :]
    n = len(months)
    # A mine's capacity: its supply over its extraction factor in the months it ran; its median otherwise.
    capacity_seen = defaultdict(list)
    for m in months:
        for mine in m["extraction"]["ironMines"]:
            if mine["factor"] > 0 and mine["supplied"] > 0:
                capacity_seen[mine["mine"]].append(mine["supplied"] / mine["factor"])
    capacity_of = {k: statistics.median(v) for k, v in capacity_seen.items()}

    mine = defaultdict(float)
    for m in months:
        for row in m["extraction"]["ironMines"]:
            cap = capacity_of.get(row["mine"])
            if cap is None:
                mine["neverRanMines"] += 1 / n
                continue
            mine["capacity"] += cap
            mine["supplied"] += row["supplied"]
            if row["gate"] != "ok" or row["supplied"] <= 0:
                mine[f"lostGate:{row['gate']}"] += cap
                continue
            # The factor's shortfall, shared by each factor's log (bonuses above 1 count against).
            lost = cap - row["supplied"]
            logs = {k: -math.log(max(1e-6, v)) for k, v in row["factors"].items() if k != "fuelAccess"}
            total = sum(logs.values())
            for k, v in logs.items():
                if total > 1e-9:
                    mine[f"lostFactor:{k}"] += lost * v / total
            workers = row["factors"]["workers"]
            if workers < 0.999:
                mine["understaffedMonths"] += 1 / n
                # A mine hires in proportion to the ore's price over value when it is under 1 (getMineHiringShare):
                # a crew at that share is short of a price; one below it, of the market's adults.
                price_share = min(1.0, row.get("priceRatio", 1.0))
                kind = "price" if workers >= price_share - 0.05 else "adults"
                mine[f"lostWorkers:{kind}"] += lost * logs["workers"] / total if total > 1e-9 else 0

    smelter = defaultdict(float)
    for m in months:
        for row in m["extraction"]["ironSmelters"]:
            cap = row.get("capacity", 0)
            smelter["capacity"] += cap
            ore = row.get("ore", 0)
            smelter["ore"] += ore
            smelter["ingots"] += row.get("ingots", 0)
            if row["gate"] != "ok":
                smelter[f"lostGate:{row['gate']}"] += cap - ore
                continue
            limits = {
                "capacity": cap,
                "charcoal": row.get("charcoalBound", cap),
                "oreStock": row.get("oreStock", 0) * SMELTING_STOCK_SHARE,
            }
            # The furnace coals cordwood up to the charcoal its ore needs (ensureCharcoalReserve), so the charcoal
            # often equals the ore's limit exactly. Charcoal binds only when it falls short of the other two, i.e.
            # when the market had too little wood; a tie (within 1%, the stocks are read at different moments) goes to
            # capacity, then to the ore.
            least = min(limits.values())
            bound = next(k for k in ("capacity", "oreStock", "charcoal") if limits[k] <= least * 1.01 + 1e-9)
            smelter[f"boundMonths:{bound}"] += 1 / n
            smelter[f"lostBound:{bound}"] += max(0, cap - ore)

    population = statistics.mean(m["economy"]["population"] for m in months) * PEOPLE_PER_UNIT
    out = {
        "months": n,
        "mines": {k: round(v / n, 2) for k, v in sorted(mine.items())},
        "smelters": {k: round(v / n, 2) for k, v in sorted(smelter.items())},
        "population": round(population),
    }
    out["ingotsPerPersonYearKg"] = round(out["smelters"]["ingots"] * 12 * 1000 / population, 3) if population else None
    # Ingots (t) a month the people's floors call for, and what the mines and smelters could give at full work.
    out["floorTonsPerMonth"] = round(population * KG_PER_PERSON_YEAR / 1000 / 12, 1)
    yield_ = out["smelters"]["ingots"] / out["smelters"]["ore"] if out["smelters"]["ore"] else 0
    out["ingotsAtMineCapacity"] = round(out["mines"]["capacity"] * yield_, 1)
    out["ingotsAtSmelterCapacity"] = round(out["smelters"]["capacity"] * yield_, 1)
    return out


if __name__ == "__main__":
    root = Path(sys.argv[1])
    prefix = sys.argv[2]
    print(json.dumps({s: summarize(root / f"{prefix}-{s}.jsonl") for s in MAPS}, indent=1, ensure_ascii=False))
