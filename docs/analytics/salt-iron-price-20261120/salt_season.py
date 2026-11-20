"""Compare salt month by month between two probe runs (docs/analytics/salt-iron-price-20261120.md §7)."""
import json
import statistics
import sys

import os
RAW = os.environ.get("RAW", "docs/analytics/raw/salt-iron-price-20261120/")
WHEAT_D_PER_KG = 0.265
GRAIN_KG = json.load(open("docs/analytics/prices-1300-20261119/measures.json"))["Grain"]["kg"]
SOURCE = (0.28, 0.55)  # wheat kg per kg of salt, Rogers Table II (meat-salt-iron-wood-1300-20261120.md)


def load(name):
    return json.load(open(RAW + name))["snaps"]


def year3(snaps):
    rows = []
    for s in snaps[24:36]:
        salt = s["salt"]
        unmet = salt.get("monthlyUnmetHouseholdBags", 0) + salt.get("monthlyUnmetLivestockBags", 0)
        markets = [m for m in s.get("markets", []) if "Salt" in m]
        ratios = [m["Salt"]["price"] / s["values"]["Salt"] for m in markets] if markets else []
        stock = sum(m["Salt"]["stock"] for m in markets) if markets else None
        rows.append(
            dict(
                month=s["month"],
                output=salt["monthlyOutputBags"],
                capacity=s["saltworks"]["monthlyCapacityBags"],
                unmet=unmet,
                imported=salt["monthlyImportedBags"],
                need=salt["monthlyProvisionBags"],
                stock=stock,
                price=statistics.median(ratios) if ratios else None,
            )
        )
    return rows


def main():
    staples = {30: 0.89, 36: 1.23}  # Grain price, home-wool-2103.json (salt-iron-price-20261120.md §5)
    for name in sys.argv[1:]:
        rows = year3(load(name))
        print(f"## {name}")
        print("| month | output | capacity | unmet | imported | stock | price/value |")
        for r in rows:
            fmt = lambda v: "" if v is None else f"{v / 1000:.0f}"
            print(
                f"| {r['month']} | {fmt(r['output'])} | {fmt(r['capacity'])} | {fmt(r['unmet'])} | {fmt(r['imported'])} | {fmt(r['stock'])} | {'' if r['price'] is None else round(r['price'], 2)} |"
            )
        tot = {k: sum(r[k] for r in rows) for k in ("output", "capacity", "unmet", "imported", "need")}
        print("year 3 totals (thousand bags):", {k: round(v / 1000, 1) for k, v in tot.items()})
        snaps = load(name)
        wheat = []
        for month, grain in staples.items():
            s = snaps[month - 1]
            prices = [m["Salt"]["price"] for m in s["markets"] if "Salt" in m]
            wheat.append(statistics.median(prices) / 60 / (grain / GRAIN_KG))
        w = statistics.mean(wheat)
        print(f"salt wheat kg/kg (months 30, 36): {w:.3f}; / source {w / SOURCE[1]:.2f}-{w / SOURCE[0]:.2f}")


main()
