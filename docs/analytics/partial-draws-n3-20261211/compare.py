"""N3 of docs/plan/shipyard-nails-supply.md §11: I12's s-* runs (partial material draws off) against p-* (on: a
hull under way draws what its market holds of its next materials), both scripts/auditShipEarnings.mts output. The
summary is I12's (arms-stockpile-i12-20261211/compare.py).

Monthly means leave out the first 3 months; stocks (hulls, purses) are taken at months 1 and 36.
Usage: python3 compare.py <I12 raw dir> <N3 raw dir> > compare.json
"""

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

before_root = Path(sys.argv[1])
after_root = Path(sys.argv[2])
MAPS = ["2101", "2103", "2104", "2113"]
SKIP = 3


def load(path):
    lines = [json.loads(line) for line in path.open()]
    return lines[0], lines[1:]


def mean(values):
    values = list(values)
    return sum(values) / len(values) if values else 0


def summarize(path):
    header, months = load(path)
    body = [m for m in months if m["month"] > SKIP]
    first, last = months[0], months[-1]

    def hull_classes(month):
        return dict(Counter(h["cls"] for h in month["hulls"]))

    keels = Counter()
    keel_cost = defaultdict(list)
    for m in months:
        for k in m["keels"]:
            keels[f"{k['source']}|{'pass' if k['fastestViable'] else 'fail'}"] += 1
            for c in k["classes"]:
                keel_cost[c["id"]].append(c["cost"])

    yard_funds = Counter()
    yard_unsold = 0
    yard_materials = Counter()
    yard_materials_market = Counter()
    for m in months:
        yd = m["yardDays"]
        yard_funds.update(yd["funds"])
        yard_unsold += yd["unsold"]
        yard_materials.update(yd["materials"])
        yard_materials_market.update(yd["materialsByMarket"])

    def money(channel_suffix):
        return mean(
            sum(v for k, v in m["economy"]["money"].items() if k.endswith(channel_suffix)) for m in body
        )

    def money_by_kind(channel):
        out = defaultdict(list)
        for m in body:
            row = Counter()
            for k, v in m["economy"]["money"].items():
                kind, _, ch = k.partition("|")
                if ch == channel:
                    row[kind] += v
            for kind in set(row) | set(out):
                out[kind].append(row.get(kind, 0))
        return {kind: round(sum(v) / len(body), 2) for kind, v in out.items()}

    def waits(key):
        return mean(sum(p[key] for p in m["portHullWaits"]) for m in body)

    prices = {}
    for name in ["Linen", "Hemp", "Flax", "Cloth", "Nails", "Sails", "Ropes", "Tar", "Wood", "Charcoal", "Iron Ingot", "Tools", "Horseshoes", "Cauldrons"]:
        rows = [m["prices"]["goods"].get(name) for m in body]
        rows = [r for r in rows if r]
        if rows:
            prices[name] = {
                "mean": round(mean(r["mean"] for r in rows), 3),
                "last": last["prices"]["goods"].get(name, {}).get("mean"),
                "value": rows[-1]["value"],
            }
    prices["stapleCropPriceOverValue"] = round(mean(m["prices"]["stapleCropPriceOverValue"] for m in body), 4)

    yard_nails = Counter()
    for m in months:
        for y in m["yardCost"]:
            if "Nails" in y["prices"]:
                yard_nails["n"] += 1
                yard_nails["sum"] += y["prices"]["Nails"]
    sloop_cost = mean(y["cost"]["sloop"]["wood"] for m in body for y in m["yardCost"] if "sloop" in y["cost"])


    refusals = Counter()
    for m in months:
        refusals.update(m.get("materialRefusals", {}))
    refusals_by_kind = Counter()
    for key, count in refusals.items():
        source, market, materials, *waiting = key.split(":")
        refusals_by_kind[f"{source}{':waiting' if waiting else ''}|{materials}"] += count

    iron = defaultdict(list)
    mine_gates, smelter_gates, stopped_mines, stopped_smelters = Counter(), Counter(), Counter(), Counter()
    factor_rows = defaultdict(list)
    for m in body:
        ex = m.get("extraction")
        if not ex:
            continue
        iron["oreSupplied"].append(ex["mines"].get("iron", {}).get("units", 0))
        iron["ingots"].append(ex["smelters"].get("iron", {}).get("units", 0))
        mine_gates.update(ex["mines"].get("iron", {}).get("gates", {}))
        smelter_gates.update(ex["smelters"].get("iron", {}).get("gates", {}))
        stopped_mines.update(ex["stoppedMines"])
        stopped_smelters.update(ex["stoppedSmelters"])
        iron["ironMines"].append(len(ex["ironMines"]))
        for row in ex["ironMines"]:
            if row["factor"] is not None:
                factor_rows["factor"].append(row["factor"])
                for k, v in (row["factors"] or {}).items():
                    factor_rows[k].append(v)
            if row["priceRatio"] is not None:
                factor_rows["priceRatio"].append(row["priceRatio"])
        for row in ex["ironSmelters"]:
            if row["capacity"] > 0:
                factor_rows["smelterUse"].append(row["ore"] / row["capacity"])
                factor_rows["charcoalBoundShare"].append(min(1, row["charcoalBound"] / row["capacity"]))
                factor_rows["oreStockShare"].append(min(1, row["oreStock"] / row["capacity"]))

    metal = Counter()
    for m in body:
        metal.update(m.get("metalTrade", {}))

    iron_markets = {}
    for good in ["Iron Ingot", "Nails", "Tools"]:
        for side in ["iron", "noIron"]:
            rows = [m["ironMarkets"][good][side] for m in body if m.get("ironMarkets", {}).get(good)]
            if rows:
                iron_markets[f"{good}|{side}"] = {
                    "markets": round(mean(r["markets"] for r in rows), 1),
                    "stock": round(mean(r["stock"] for r in rows), 1),
                    "priceOverValue": round(mean(r["priceOverValue"] for r in rows), 3),
                    "emptyMarkets": round(mean(r["empty"] for r in rows), 1),
                }
    return {
        "months": len(months),
        "materialRefusals": dict(refusals_by_kind),
        "materialRefusalsByMarket": dict(Counter({k.rsplit(":", 1)[0] if k.endswith(":waiting") else k: v for k, v in refusals.items()}).most_common(12)),
        "iron": {
            "oreSuppliedPerMonth": round(mean(iron["oreSupplied"]), 2),
            "ingotsPerMonth": round(mean(iron["ingots"]), 2),
            "ironMines": round(mean(iron["ironMines"]), 1),
            "mineGates": dict(mine_gates),
            "smelterGates": dict(smelter_gates),
            "stoppedMines": dict(stopped_mines),
            "stoppedSmelters": dict(stopped_smelters),
            "means": {k: round(mean(v), 3) for k, v in factor_rows.items()},
        },
        "metalTrade": dict(metal),
        "ironMarkets": iron_markets,
        "hulls": {"start": len(first["hulls"]), "end": len(last["hulls"]), "classesEnd": hull_classes(last)},
        "hullsMean": round(mean(len(m["hulls"]) for m in body), 1),
        "keels": dict(keels),
        "keelCost": {k: round(mean(v), 1) for k, v in keel_cost.items()},
        "yardDays": {
            "funds": dict(yard_funds),
            "unsold": yard_unsold,
            "materials": dict(yard_materials),
            "materialsByMarket": dict(yard_materials_market.most_common(12)),
        },
        "hullWait": {
            "tradeSlots": round(waits("tradeSlots"), 1),
            "tradeSeaFreight": round(waits("tradeSeaFreight"), 2),
            "townSlots": round(waits("townSlots"), 1),
            "townSeaFreight": round(waits("townSeaFreight"), 2),
        },
        "shortfallSlots": round(mean(sum(r["slots"] for r in m["shortfall"]) for m in body), 1),
        "loadedSlots": round(mean(sum(h["usedSlots"] for h in m["hulls"]) for m in body), 1),
        "money": {
            "shipbuilding.materials": money_by_kind("shipbuilding.materials"),
            "shipbuilding.wages": money_by_kind("shipbuilding.wages"),
            "shipbuilding.surplusSale": money_by_kind("shipbuilding.surplusSale"),
        },
        "moneyChannels": {
            ch: round(mean(m["economy"]["money"].get(ch, 0) for m in body), 1)
            for ch in ["state|ironware.statePurchase", "state|metallurg.purchase", "burg|ironware.townPurchase"]
        },
        "prices": prices,
        "yardNailsPrice": round(yard_nails["sum"] / yard_nails["n"], 3) if yard_nails["n"] else None,
        "sloopMaterialCost": round(sloop_cost, 1),
        "deals": round(mean(m["economy"]["deals"]["value"] for m in body), 1),
        "population": last["economy"]["population"],
        "purses": {"start": first["purses"], "end": last["purses"]},
    }



result = {}
for tag, root, prefix in [("before", before_root, "s"), ("after", after_root, "p")]:
    for name in MAPS:
        path = root / f"{prefix}-{name}.jsonl"
        if path.exists():
            result[f"{tag}-{name}"] = summarize(path)
json.dump(result, sys.stdout, ensure_ascii=False, indent=1)
