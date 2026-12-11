"""SV3 of docs/plan/ship-value.md: before-* against after-* (scripts/auditShipEarnings.mts output).

Monthly means leave out the first 3 months; stocks (hulls, purses) are taken at months 1 and 36.
Usage: python3 compare.py <dir> > compare.json
"""

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

root = Path(sys.argv[1])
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
    for name in ["Linen", "Hemp", "Flax", "Cloth", "Nails", "Sails", "Ropes", "Tar", "Wood"]:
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

    return {
        "months": len(months),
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
        "prices": prices,
        "yardNailsPrice": round(yard_nails["sum"] / yard_nails["n"], 3) if yard_nails["n"] else None,
        "sloopMaterialCost": round(sloop_cost, 1),
        "deals": round(mean(m["economy"]["deals"]["value"] for m in body), 1),
        "population": last["economy"]["population"],
        "purses": {"start": first["purses"], "end": last["purses"]},
    }


result = {}
for tag in ["before", "after"]:
    for name in MAPS:
        path = root / f"{tag}-{name}.jsonl"
        if path.exists():
            result[f"{tag}-{name}"] = summarize(path)
json.dump(result, sys.stdout, ensure_ascii=False, indent=1)
