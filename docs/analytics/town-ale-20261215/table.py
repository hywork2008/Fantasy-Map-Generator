"""Markdown table of a compare.py summary (docs/plan/town-purse-intra-month.md P5): base → cut and the change, per map.
Usage: python3 table.py <summary.json> <base prefix> <cut prefix> <year>
"""

import json
import sys


def pct(a, b):
    return f"{(b - a) / a * 100:+.0f}%" if a else "—"


def main():
    path, base, cut, year = sys.argv[1:]
    data = json.load(open(path))
    rows = [
        ("Beer の需要", lambda s: s["beer[made,drunk,unmet,demand]"][3]),
        ("Beer を造った量", lambda s: s["beer[made,drunk,unmet,demand]"][0]),
        (
            "飲まれた割合",
            lambda s: s["beer[made,drunk,unmet,demand]"][1]
            / max(1, s["beer[made,drunk,unmet,demand]"][1] + s["beer[made,drunk,unmet,demand]"][2]),
        ),
        ("Barrels を作った量", lambda s: s["barrelsMade"]),
        ("Beer の賃金", lambda s: s["beerCost[materials,wages,reuse]"][1]),
        ("職人の賃金の計", lambda s: s["craftWagesAll"]),
        ("使った人手", lambda s: s["towns[workforce,used,emptyLeaving,leftAll]"][1]),
        ("空になった町・月", lambda s: s["towns[workforce,used,emptyLeaving,leftAll]"][2]),
        ("作り残した目標", lambda s: s["towns[workforce,used,emptyLeaving,leftAll]"][3]),
        ("市場が村から買った穀物", lambda s: s["grain[bought,imported,unsoldHarvest,spoiled]"][0]),
        ("売れ残った収穫", lambda s: s["grain[bought,imported,unsoldHarvest,spoiled]"][2]),
        ("穀物の輸入", lambda s: s["grain[bought,imported,unsoldHarvest,spoiled]"][1]),
        ("市場の穀物庫（月平均）", lambda s: s["grainMeanMonthly[granary,overflow,brewingDemand]"][0]),
        ("Barley の値段", lambda s: s["meanPrices"].get("Barley", 0)),
        ("農家の入り", lambda s: s["money[in,out]"]["ruralHousehold"][0]),
        ("町の入り", lambda s: s["money[in,out]"]["burg"][0]),
        ("町の金庫（年末）", lambda s: s["townTreasuryYearEnd"]),
        ("町の人（年末）", lambda s: s["people[towns,country]"][0]),
    ]
    maps = list(data)
    print("| | " + " | ".join(maps) + " |")
    print("| --- |" + " --- |" * len(maps))
    for label, get in rows:
        cells = []
        for name in maps:
            s = data[name][f"y{year}"]
            a, b = get(s[base]), get(s[cut])
            if label == "飲まれた割合":
                cells.append(f"{a:.0%} → {b:.0%}")
            elif isinstance(a, float) and a < 10:
                cells.append(f"{a:.3f} → {b:.3f}")
            else:
                cells.append(pct(a, b))
        print(f"| {label} | " + " | ".join(cells) + " |")


if __name__ == "__main__":
    main()
