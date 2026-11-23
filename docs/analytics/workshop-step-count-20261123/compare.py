"""Workshop step count (workshop-step-count.md): 36 months of map 2103 with the step rules against the
merchant orders run without them (merchant-production-orders-20261123's orders-2103.json).

    python3 docs/analytics/workshop-step-count-20261123/compare.py
"""
import json

RAW = "docs/analytics/raw"
RUNS = {
    "orders": f"{RAW}/merchant-production-orders-20261123/orders-2103.json",
    "steps": f"{RAW}/workshop-step-count-20261123/steps-2103.json",
}
GOODS = ["Wool Blankets", "Wool Garments", "Garments", "Linen Garments", "Wool Cloth", "Cloth", "Boots", "Tapestries", "Sculptures", "Candles"]

for name, path in RUNS.items():
    snaps = {s["month"]: s for s in json.load(open(path))["snaps"]}
    year = [snaps[m] for m in range(25, 37)]
    last = snaps[36]
    print(f"== {name}")
    for good in GOODS:
        town = sum(s["byGood"].get(f"burgCraft:{good}", 0) for s in year)
        rural = sum(s["byGood"].get(f"ruralCraft:{good}", 0) for s in year)
        print(f"  made {good}: town {town:,.0f} rural {rural:,.0f}")
    for key in ("Wool Blankets:urban", "Garments:urban", "Wool Blankets:rural", "Garments:rural"):
        g = last["textileGaps"][key]
        print(f"  36 {key}: supplied {g['supplied']:.1f} / need {g['need']:.1f}")
    print(f"  goodsVA year 3: {sum(s['goodsVA'] for s in year):,.0f}")
    gap = sum(s["urbanFood"]["budgetGap"] for s in year)
    need = sum(s["urbanFood"]["need"] for s in year)
    print(f"  urban food budget gap / need year 3: {gap:,.0f} / {need:,.0f}")
    print(f"  empty-treasury towns 36: {last['emptyTownShare']:.1%}")
    t = last["totals"]
    print(f"  36 town hh {t['urbanHouseholds']:,.0f} rural hh {t['ruralHouseholds']:,.0f} town treasury {t['burgTreasury']:,.0f} state {t['stateTreasury']:,.0f}")
    print(f"  36 prices: Wool Garments {last['prices'].get('Wool Garments')} Wool Blankets {last['prices'].get('Wool Blankets')} Wool {last['prices'].get('Wool')}")
    tl = last["tailoring"]
    print(f"  36 tailoring: textilePoints {tl.get('textilePoints')} unused {tl.get('unusedPoints')} workforce {tl.get('workforcePoints')}")
