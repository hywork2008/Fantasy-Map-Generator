"""Summarise labourProbe.mts output (docs/analytics/smith-labour-20261220.md).

Usage: python3 summarize.py <raw dir> <prefix> <seed>...
Per map, a month's mean over the recorded months, in labour points (1 point = 1,000 person-months at rate 1,000):
- smithing row (Tools, Horseshoes, Arms): the local stage's cap (expected smiths x 1.5), the labour the own floors take,
  the labour spent; per 1,000 town people, the expected smiths and the smiths the floors would take;
- the same for the metalwares row (Nails, Cauldrons);
- the towns whose smithing floors take more than the cap, and their share of the Horseshoes and Tools left;
- the Horseshoes and Tools floors split by the town's market's rural to town people.
"""

import json
import sys
from collections import defaultdict

CAP = 1.5
ROWS = {"smithing": ("Tools", "Horseshoes", "Arms"), "metalwares": ("Nails", "Cauldrons")}
raw, prefix = sys.argv[1], sys.argv[2]
out = {}
for seed in sys.argv[3:]:
    lines = [json.loads(line) for line in open(f"{raw}/{prefix}-{seed}.jsonl")]
    head, months = lines[0], lines[1:]
    n = len(months)
    towns_meta = head["towns"]
    town_pop_by_market = defaultdict(float)
    for meta in towns_meta.values():
        town_pop_by_market[meta["m"]] += meta["pop"]
    agg = defaultdict(float)
    by_ratio = defaultdict(lambda: defaultdict(float))
    for month in months:
        for burg, t in month["towns"].items():
            pop = towns_meta.get(burg, {}).get("pop", 0)
            agg["townPop"] += pop / n
            for row, names in ROWS.items():
                expected = t["smith" if row == "smithing" else "metal"]
                need = sum(t["g"].get(g, [0, 0, 0, 0])[3] for g in names)
                spent = sum((t["g"].get(g) or [0] * 5)[4] if len(t["g"].get(g) or []) > 4 else 0 for g in names)
                agg[f"{row}:expected"] += expected / n
                agg[f"{row}:cap"] += expected * CAP / n
                agg[f"{row}:need"] += need / n
                agg[f"{row}:spent"] += spent / n
                if row == "smithing":
                    over = need > expected * CAP
                    agg["towns"] += 1 / n
                    agg["townsOver"] += (1 if over else 0) / n
                    for g in ("Horseshoes", "Tools"):
                        lots, ordered, left = (t["g"].get(g) or [0, 0, 0])[:3]
                        agg[f"{g}:start"] += lots / n
                        agg[f"{g}:left"] += left / n
                        if over:
                            agg[f"{g}:leftOver"] += left / n
                    market = towns_meta.get(burg, {}).get("m")
                    town_pop = town_pop_by_market.get(market, 0) or 1
                    ratio = head["rural"].get(str(market), 0) / town_pop
                    band = "<5" if ratio < 5 else ("5-15" if ratio < 15 else ">=15")
                    b = by_ratio[band]
                    b["pop"] += pop / n
                    b["cap"] += expected * CAP / n
                    b["need"] += need / n
                    b["shoesNeed"] += (t["g"].get("Horseshoes") or [0, 0, 0, 0])[3] / n
                    b["toolsNeed"] += (t["g"].get("Tools") or [0, 0, 0, 0])[3] / n
                    b["shoesLeft"] += (t["g"].get("Horseshoes") or [0, 0, 0])[2] / n
                    b["shoesStart"] += (t["g"].get("Horseshoes") or [0, 0, 0])[0] / n
    rate = head["populationRate"]
    per_thousand = 1000 * 1000 / (agg["townPop"] * rate) if agg["townPop"] else 0
    summary = {k: round(v, 4) for k, v in agg.items()}
    for row in ROWS:
        # Points are 1,000 person-months a month at rate 1,000: people = points x 1,000.
        summary[f"{row}:expectedPerThousand"] = round(agg[f"{row}:expected"] * per_thousand, 2)
        summary[f"{row}:needPerThousand"] = round(agg[f"{row}:need"] * per_thousand, 2)
        summary[f"{row}:spentPerThousand"] = round(agg[f"{row}:spent"] * per_thousand, 2)
    summary["byRuralRatio"] = {
        band: {
            **{k: round(v, 4) for k, v in b.items()},
            "needOverCap": round(b["need"] / b["cap"], 2) if b["cap"] else None,
        }
        for band, b in sorted(by_ratio.items())
    }
    out[seed] = summary
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
