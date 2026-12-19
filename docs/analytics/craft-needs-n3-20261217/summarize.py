"""N3 (docs/plan/labor-per-good.md §7, town-employment-and-poor.md §7.3): workers a town needs, from needs x labour.

Reads needsProbe.mts output and counts, per town and per thousand town people, the craft and service workers the
per-person needs ask for, in these cases:

  now        today's needs (the code's floors, getAnnualLotsPerTownPerson) and today's labour per lot
  n1         the per-person-needs.md §7.2 baseline for garments and boots and §7.4 for meat, today's labour
  n1Forge    n1, the smiths' iron (Tools, Horseshoes, Nails, Cauldrons, Pewter) at forging only, 0.16 person-days/kg
  n1Smith    n1, the smiths' iron at the smith's work, 0.325 person-days/kg (labor-per-good.md §3.1)
  n1Spin     n1Smith plus wool preparation and spinning, 1.2 person-days a kg of fibre (labor-per-good.md §6.2)
  n1Source   n1Spin with the tailoring and shoemaking labour the sources give (labor-per-good.md §4)
  decided    labor-per-good.md §8 (2026-12-17): n1Source with the adults' wardrobes at the range's top (0.75), the
             town's shoemakers making the town's boots only and the village shoemakers the countryside's
  decidedMid decided with the wardrobes at the range's middle (0.625)
  Neither decided case counts the old clothes and mending, which have no labour yet.

Then compares with the urban table (`expectedByPool`) and Paris 1292 (per-person-needs.md §5.2, §5.4).
Usage: python3 summarize.py <raw dir> <prefix> <out.json> <seed>...
"""

import json
import statistics
import sys

WORK_DAYS = 250
DAYS_PER_MONTH = WORK_DAYS / 12

# per-person-needs.md §7.2: adults' baseline, children 0.4-0.5 of an adult, poor households 0.3-0.5 of the new.
ADULT_SHARE = 0.65
CHILD_FACTOR = 0.45
POOR_GARMENT_FACTOR = 0.4
ADULT_WARDROBES = 0.625  # 0.5-0.75 a year; a wardrobe (4 kg) is counted as one coat-equivalent
DECIDED_ADULT_WARDROBES = 0.75
ADULT_PAIRS = 2
POOR_PAIRS = 1
N1_MEAT_KG = 16.5  # c1300, 15-18 kg (§7.4)

# labor-per-good.md
SMITH_FORGE_DAYS_PER_KG = 0.16  # 0.14-0.18
SMITH_WORK_DAYS_PER_KG = 0.325  # 0.28-0.37
SPIN_DAYS_PER_KG = 1.2
SOURCE_TAILOR_DAYS_PER_WARDROBE = 2.3  # London 1350, a man's coat 14-18d at 6d a day (1.7-3.0)
SOURCE_BOOT_DAYS_PER_PAIR = 0.25  # Bristol 1364 piece rates, the master's cutting and selling not included

WOOL_WARDROBE_KG = 4
LINEN_WARDROBE_KG = 2.16
CLOTH_DAYS_PER_KG = 1.35
BLANKET_CLOTH_KG = 2.5
IRON_KG_PER_LOT = {"Tools": 500, "Horseshoes": 100, "Nails": 100, "Cauldrons": 100, "Pewter": 100}
BOOTS_HIDES_PER_LOT = 2
BREAD_KG_PER_LOT = 20  # 20 loaves of about 1 kg; a kg of bread grain is counted as a kg of bread

POOL_OF_GOOD = {
    "Wool Blankets": "weaving",
    "Boots": "shoemaking",
    "Leather Goods": "leatherGoods",
    "Tools": "smithing",
    "Arms": "smithing",
    "Harnesses": "smithing",
    "Horseshoes": "smithing",
    "Nails": "metalwares",
    "Cauldrons": "metalwares",
    "Pewter": "metalwares",
    "Barrels": "cooperage",
    "Arrows": "bowyery",
    "Ceramics": "pottery",
    "Liquor": "instrumentMaking",
    "Preserved food": "butchery",
    "Tallow Candles": "chandlery",
    "Candles": "chandlery",
    "Soap": "chandlery",
    "Castile Soap": "chandlery",
    "Potash": "chandlery",
}
GARMENTS = {"Garments", "Wool Garments", "Undyed Wool Garments", "Linen Garments", "Fine Wool Garments"}
CASES = ["now", "n1", "n1Forge", "n1Smith", "n1Spin", "n1Source", "decided", "decidedMid"]
SOURCE_LABOUR_CASES = ("n1Source", "decided", "decidedMid")

# Paris 1292 taxpayers (14,566; per-person-needs.md §5.2, §5.4): the craft or service and its names' count.
PARIS_TAXPAYERS = 14566
PARIS = {
    "tailoring": 124 + 103,
    "oldClothes": 121,
    "shoemaking": 226,
    "cobbling": 140,
    "laundry": 37 + 6,
    "water": 58,
    "carrying": 68 + 47,
    "retail": 120,
    "barbers": 151,
    "physicians": 37,
    "taverns": 86 + 18,
    "servants": 199 + 47 + 53,
}

# Services (labor-per-good.md §6.3, per-person-needs.md §7.3). The values marked provisional have no source.
WOMAN_DAY_WAGE_D = 1.5  # provisional: half the London 1350 labourer's 3-3.5d
LAUNDRY_PIECES_A_YEAR = 72  # Percy 1512, a squire's 2s at 3 pieces a penny
LAUNDRY_OUT_SHARE = 1.0  # provisional: the non-poor send all their washing out
QUARTER_KG = 218  # 8 bushels of wheat, about 27 kg each
CARRY_DAYS_PER_QUARTER = 1.0 / 3.25  # London 1300-01 3/4-1 1/4d a quarter; London 1350 labourer 3-3.5d
BARBER_SERVICES_PER_ADULT = 6.5 + 17 / 2  # bleeding 4-9 a year; men shaved about every 3 weeks
BARBER_DAYS_PER_SERVICE = 1 / 12  # provisional
PARISH_PEOPLE = 490
PARISH_CLERGY = 3.0
RELIGIOUS_PER_THOUSAND = 5.3
HOUSEHOLD_PEOPLE = 4.5  # provisional
SERVANTS_PER_HOUSEHOLD = 0.34  # New Romney 1381, 135 / 401


def read(path):
    with open(path) as handle:
        rows = [json.loads(line) for line in handle if line.strip()]
    return rows[0], rows[1:]


def per_thousand_from_lots(lots, person_months_per_lot):
    return lots * person_months_per_lot / 12 * 1000


def per_thousand_from_days(days_a_person_year):
    return days_a_person_year / WORK_DAYS * 1000


def town_needs(header, town):
    """Workers per thousand town people by case and pool."""
    pm = header["laborPersonMonthsPerLot"]
    lots = town["lots"]
    taxed = header["townAle"]["taxedShare"]
    person_mean = ADULT_SHARE + (1 - ADULT_SHARE) * CHILD_FACTOR
    wardrobes = header["wardrobesPerPersonYear"]
    garment_mean = person_mean * (taxed + (1 - taxed) * POOR_GARMENT_FACTOR) / wardrobes["wool"]
    n1_wardrobe_factor = ADULT_WARDROBES * garment_mean
    n1_pairs = ADULT_PAIRS * person_mean * (taxed + (1 - taxed) * POOR_PAIRS / ADULT_PAIRS)
    boots_factor = n1_pairs / header["footwearPairsPerPerson"]
    out = {}
    for case in CASES:
        n1 = case != "now"
        pools = {}

        def add(pool, value):
            pools[pool] = pools.get(pool, 0) + value

        # Garments and cloth: the town's people only; the countryside spins, weaves and sews its own.
        scale = (DECIDED_ADULT_WARDROBES * garment_mean if case == "decided" else n1_wardrobe_factor) if n1 else 1
        wool = wardrobes["wool"] * town["climate"] * scale
        linen = wardrobes["linen"] * town["climate"] * scale
        tailor_days = pm["Wool Garments"] / 1000 * DAYS_PER_MONTH
        if case in SOURCE_LABOUR_CASES:
            add("tailoring", per_thousand_from_days(
                wool * SOURCE_TAILOR_DAYS_PER_WARDROBE
                + linen * SOURCE_TAILOR_DAYS_PER_WARDROBE * LINEN_WARDROBE_KG / WOOL_WARDROBE_KG))
        else:
            add("tailoring", per_thousand_from_days((wool + linen) * tailor_days))
        fibre_kg = wool * WOOL_WARDROBE_KG + linen * LINEN_WARDROBE_KG
        blankets = lots.get("Wool Blankets", 0) * 100 * town["blanketsPerHousehold"] / 2
        add("weaving", per_thousand_from_days(fibre_kg * CLOTH_DAYS_PER_KG))
        add("weaving", per_thousand_from_days(blankets * (pm["Wool Blankets"] / 100 / 1000 * DAYS_PER_MONTH
                                                          + BLANKET_CLOTH_KG * CLOTH_DAYS_PER_KG)))
        if case in ("n1Spin",) + SOURCE_LABOUR_CASES:
            add("spinning", per_thousand_from_days((fibre_kg + blankets * BLANKET_CLOTH_KG) * SPIN_DAYS_PER_KG))

        for good, value in lots.items():
            pool = POOL_OF_GOOD.get(good)
            if not pool or good in GARMENTS or good == "Wool Blankets":
                continue
            if n1 and good in ("Boots", "Leather Goods"):
                value *= boots_factor
            if good == "Boots" and case == "n1Source":
                add(pool, per_thousand_from_days(value * 20 * SOURCE_BOOT_DAYS_PER_PAIR))
            elif good == "Boots" and case in ("decided", "decidedMid"):
                town_share = 1 / max(1, town["buyerFactor"])
                add(pool, per_thousand_from_days(value * town_share * 20 * SOURCE_BOOT_DAYS_PER_PAIR))
                add("ruralShoemaking", per_thousand_from_days(value * (1 - town_share) * 20 * SOURCE_BOOT_DAYS_PER_PAIR))
            elif good in IRON_KG_PER_LOT and case in ("n1Forge", "n1Smith", "n1Spin") + SOURCE_LABOUR_CASES:
                days = SMITH_FORGE_DAYS_PER_KG if case == "n1Forge" else SMITH_WORK_DAYS_PER_KG
                add(pool, per_thousand_from_days(value * IRON_KG_PER_LOT[good] * days))
            else:
                add(pool, per_thousand_from_lots(value, pm[good]))
        hides = (lots.get("Boots", 0) * BOOTS_HIDES_PER_LOT + lots.get("Leather Goods", 0)) * (boots_factor if n1 else 1)
        add("tanning", per_thousand_from_lots(hides, pm["Leather"]))

        # Food and drink: the town's people.
        add("baking", per_thousand_from_lots(header["townBreadGrainKgPerPersonYear"] / BREAD_KG_PER_LOT, pm["Bread"]))
        add("milling", town["millersPerThousand"])
        ale = header["townAle"]
        liters = ADULT_SHARE * (taxed * ale["litersPerAdult"] + (1 - taxed) * ale["poorLiters"])
        add("brewing", per_thousand_from_lots(liters / 1000, pm["Beer"]))
        meat = N1_MEAT_KG if n1 else header["urbanMeatKgPerPersonYear"]
        add("butchery", per_thousand_from_lots(meat / 465, pm["Meat"]))
        out[case] = pools
    out["ruralShoemakers"] = town["ruralShoemakersPerThousand"]
    return out


def services(header):
    """Services per thousand town people (the same for every town until wealth and flows are counted per town)."""
    taxed = header["townAle"]["taxedShare"]
    adults = ADULT_SHARE * 1000
    laundry_days = 1000 * taxed * LAUNDRY_OUT_SHARE * LAUNDRY_PIECES_A_YEAR * (1 / 3) / WOMAN_DAY_WAGE_D
    grain_kg = header["townGrainKgPerPersonYear"]
    return {
        "laundry": laundry_days / WORK_DAYS,
        "carrying (grain only)": 1000 * grain_kg / QUARTER_KG * CARRY_DAYS_PER_QUARTER / WORK_DAYS,
        "barbers": adults * BARBER_SERVICES_PER_ADULT * BARBER_DAYS_PER_SERVICE / WORK_DAYS,
        "clergy": 1000 / PARISH_PEOPLE * PARISH_CLERGY + RELIGIOUS_PER_THOUSAND,
        "servants": 1000 / HOUSEHOLD_PEOPLE * SERVANTS_PER_HOUSEHOLD,
    }


def weighted(towns, key):
    total = sum(t["people"] for t in towns)
    return sum(key(t) * t["people"] for t in towns) / total if total else 0


def quantiles(values):
    values = sorted(values)
    if not values:
        return None
    pick = lambda q: values[min(len(values) - 1, int(q * (len(values) - 1) + 0.5))]
    return [round(pick(0.1), 2), round(pick(0.5), 2), round(pick(0.9), 2)]


def summarize_map(header, towns):
    for town in towns:
        town["needs"] = town_needs(header, town)
    pools = sorted({pool for t in towns for case in CASES for pool in t["needs"][case]} | {
        pool for t in towns for pool in t["table"]})
    by_pool = {}
    for pool in pools:
        row = {case: round(weighted(towns, lambda t: t["needs"][case].get(pool, 0)), 2) for case in CASES}
        row["table"] = round(weighted(towns, lambda t: t["table"].get(pool, 0)), 2)
        by_pool[pool] = row
    totals = {case: round(weighted(towns, lambda t: sum(t["needs"][case].values())), 1) for case in CASES}
    crafts_in_table = [p for p in pools if p in POOLS_WITH_NEEDS]
    totals["table (pools with a need)"] = round(weighted(towns, lambda t: sum(t["table"].get(p, 0) for p in crafts_in_table)), 1)
    totals["table (all crafts)"] = round(weighted(towns, lambda t: sum(
        v for p, v in t["table"].items() if p not in NON_CRAFT_POOLS)), 1)
    spread = {case: quantiles([sum(t["needs"][case].values()) for t in towns]) for case in ("now", "n1Spin")}
    spread["buyerFactor"] = quantiles([t["buyerFactor"] for t in towns])
    spread["climate"] = quantiles([t["climate"] for t in towns])
    spread["horsesPerTownPerson"] = quantiles([t["horsesPerTownPerson"] for t in towns])
    by_size = {}
    for name, low, high in (("<1", 0, 1), ("1-5", 1, 5), (">=5", 5, 1e9)):
        group = [t for t in towns if low <= t["p"] < high]
        if group:
            by_size[name] = {
                "towns": len(group),
                **{case: round(weighted(group, lambda t: sum(t["needs"][case].values())), 1) for case in ("now", "n1Spin")},
                "buyerFactor": round(weighted(group, lambda t: t["buyerFactor"]), 2),
            }
    by_buyer = {}
    for name, low, high in (("<2", 0, 2), ("2-4", 2, 4), ("4-8", 4, 8), (">=8", 8, 1e9)):
        group = [t for t in towns if low <= t["buyerFactor"] < high]
        if group:
            by_buyer[name] = {
                "towns": len(group),
                "people": round(sum(t["people"] for t in group)),
                **{f"{case}:{pool}": round(weighted(group, lambda t: t["needs"][case].get(pool, 0)), 2)
                   for case in ("now", "n1Spin") for pool in ("shoemaking", "leatherGoods", "smithing", "metalwares", "chandlery")},
            }
    return {"towns": len(towns), "townPeople": round(sum(t["people"] for t in towns)), "totals": totals,
            "byPool": by_pool, "spread": spread, "bySize": by_size, "byBuyerFactor": by_buyer}


POOLS_WITH_NEEDS = {"tailoring", "weaving", "shoemaking", "tanning", "leatherGoods", "smithing", "metalwares",
                    "cooperage", "bowyery", "pottery", "instrumentMaking", "butchery", "chandlery", "baking",
                    "milling", "brewing"}
NON_CRAFT_POOLS = {"constructionCarpenter", "constructionMason", "administration", "mining", "smelting", "trade"}


def paris(model, tailoring_n1):
    """Paris 1292 and the model as ratios to the tailors, who in both serve the town's own people."""
    out = {}
    for name, count in PARIS.items():
        out[name] = {"perThousandTaxpayers": round(count / PARIS_TAXPAYERS * 1000, 2),
                     "perTailor": round(count / PARIS["tailoring"], 3)}
    for name, value in model.items():
        out.setdefault(name, {})["modelPerThousand"] = round(value, 2)
        out[name]["modelPerTailor"] = round(value / tailoring_n1, 3) if tailoring_n1 else None
    return out


def main():
    raw, prefix, output, *seeds = sys.argv[1:]
    maps = {}
    header = None
    for seed in seeds:
        header, towns = read(f"{raw}/{prefix}-{seed}.jsonl")
        maps[seed] = summarize_map(header, towns)
    model_services = services(header)
    tailoring = statistics.mean(m["byPool"]["tailoring"]["n1"] for m in maps.values())
    # The town's own boots only, as the Paris shoemakers served Paris: the n1 pairs at today's labour.
    person_mean = ADULT_SHARE + (1 - ADULT_SHARE) * CHILD_FACTOR
    taxed = header["townAle"]["taxedShare"]
    pairs = ADULT_PAIRS * person_mean * (taxed + (1 - taxed) * POOR_PAIRS / ADULT_PAIRS)
    boot_days = header["laborPersonMonthsPerLot"]["Boots"] / 20 * DAYS_PER_MONTH
    shoemaking = per_thousand_from_days(pairs * boot_days)
    result = {
        "parameters": {k: v for k, v in globals().items() if k.isupper() and isinstance(v, (int, float))},
        "inputs": {k: v for k, v in header.items() if k not in ("header", "file", "laborPersonMonthsPerLot")},
        "maps": maps,
        "services": {k: round(v, 2) for k, v in model_services.items()},
        "paris": paris(model_services | {"tailoring": tailoring, "shoemaking": shoemaking}, tailoring),
    }
    with open(output, "w") as handle:
        json.dump(result, handle, indent=1, ensure_ascii=False)
        handle.write("\n")


if __name__ == "__main__":
    main()
