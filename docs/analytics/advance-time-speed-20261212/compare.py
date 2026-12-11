"""base-* against after-* (scripts/auditShipEarnings.mts output) for advance-time-speed-20261212.md §6.

Monthly means leave out the first 3 months; population and purses are taken at month 36.
Usage: python3 compare.py <raw dir> > compare.json
"""

import json
import sys
from collections import defaultdict
from pathlib import Path

root = Path(sys.argv[1])
MAPS = ["2101", "2103", "2104", "2113"]
SKIP = 3
TEXTILE_CHANNELS = ["household.textiles", "textile.householdBuy", "textile.ruralInputs", "ruralTextile.sale"]


def mean(values):
    values = list(values)
    return sum(values) / len(values) if values else 0


def summarize(path):
    months = [json.loads(line) for line in path.open()][1:]
    body = [m for m in months if m["month"] > SKIP]
    last = months[-1]

    def channel(name):
        by_kind = defaultdict(float)
        for m in body:
            for key, value in m["economy"]["money"].items():
                kind, _, ch = key.partition("|")
                if ch == name:
                    by_kind[kind] += value / len(body)
        return {kind: round(v, 1) for kind, v in sorted(by_kind.items())}

    channels = defaultdict(float)
    for m in body:
        for key, value in m["economy"]["money"].items():
            channels[key] += abs(value) / len(body)

    prices = {}
    for name in ["Flax", "Linen", "Cloth", "Hemp", "Wood", "Nails"]:
        rows = [m["prices"]["goods"].get(name) for m in body]
        rows = [r for r in rows if r]
        if rows:
            prices[name] = round(mean(r["mean"] for r in rows), 3)
    return {
        "months": len(months),
        "population": round(last["economy"]["population"], 1),
        "urbanPopulation": round(last["economy"]["urbanPopulation"], 1),
        "dealsValue": round(mean(m["economy"]["deals"]["value"] for m in body), 1),
        "dealsCount": round(mean(m["economy"]["deals"]["count"] for m in body), 1),
        "departureSlots": {
            way: round(mean(m["economy"]["departures"].get(way, {}).get("slots", 0) for m in body), 1)
            for way in ["land", "river", "sea"]
        },
        "priceSpreadMeanSd": round(mean(m["economy"]["priceSpread"]["meanSd"] for m in body), 4),
        "stapleCropPriceOverValue": round(mean(m["prices"]["stapleCropPriceOverValue"] for m in body), 4),
        "prices": prices,
        "purses": {k: round(v, 1) for k, v in last["purses"].items()},
        "textileMoney": {name: channel(name) for name in TEXTILE_CHANNELS},
        "channels": dict(channels),
    }


def change(before, after):
    return round((after / before - 1) * 100, 1) if before else None


result = {"maps": {}, "biggestChannelChanges": {}}
for name in MAPS:
    base_path, after_path = root / f"base-{name}.jsonl", root / f"after-{name}.jsonl"
    if not (base_path.exists() and after_path.exists()):
        continue
    base, after = summarize(base_path), summarize(after_path)
    # Channels moving the most money whose monthly mean changed by over 5%.
    moved = []
    for key, value in base["channels"].items():
        other = after["channels"].get(key, 0)
        if max(value, other) >= 100 and value and abs(other / value - 1) > 0.05:
            moved.append((key, round(value, 1), round(other, 1), change(value, other)))
    moved.sort(key=lambda row: -max(row[1], row[2]))
    result["biggestChannelChanges"][name] = moved[:15]
    for summary in (base, after):
        del summary["channels"]
    result["maps"][name] = {"base": base, "after": after}
json.dump(result, sys.stdout, ensure_ascii=False, indent=1)
