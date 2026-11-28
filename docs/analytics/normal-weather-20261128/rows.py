"""The rows of docs/plan/economy-calibration-standard.md §2 for several basket.mts runs, side by side.
   python3 rows.py <basket.json> [<basket.json> ...]
Meat, salt, iron and wood come from meat-salt-iron-wood-1300-20261120/compare.py.
Each row here uses the method of the record named in the table: prices-1300-20261119 (goods, the mean of months
30 and 36), livestock-values-20261120 (head prices), wool-export-20261120 (wool), linen-garments-1300-20261120 (linen
by weight), meat-salt-iron-wood-1300-20261120 (meat, salt, iron, wood), gdp (wool-export-20261120/gdp.py)
and money-1300-20261121 (coin a head in staple-years, year 3)."""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, "..", "wool-export-20261120"))
from gdp_accounts import gdp  # noqa: E402

M = json.load(open(os.path.join(here, "..", "prices-1300-20261119", "measures.json")))
GRAIN_KG = M["Grain"]["kg"]
YEAR3 = range(25, 37)


def load(path):
    return {s["month"]: s for s in json.load(open(path))["snaps"]}


def per_grain_kg(S, good, months=(30, 36)):
    """Mean of months 30 and 36: price of one lot over the grain price, in grain kg."""
    return sum(S[m]["prices"][good] / S[m]["prices"]["Grain"] * GRAIN_KG for m in months) / len(months)


# the price references of prices-1300-20261119/compare.py (the part above its run)
_src = open(os.path.join(here, "..", "prices-1300-20261119", "compare.py")).read()
_ns = {"M": M}
exec(_src[_src.index("WHEAT_D_PER_KG"):_src.index("snaps =")], _ns)
REF, per_unit, WHEAT_D_PER_KG = _ns["REF"], _ns["per_unit"], _ns["WHEAT_D_PER_KG"]
GOODS = ("Cheese", "Beer", "Wine", "Tallow Candles", "Fodder", "Boots", "Wool Garments", "Wool Cloth")


def rows(S):
    out = {}
    # goods, mean of months 30 and 36 (compare.py prints month 36 alone)
    for name, per, count, pence, _ in REF:
        if name in GOODS:
            hist = pence / WHEAT_D_PER_KG
            out[name] = sum(S[m]["prices"][name] / per_unit(name, per, count) / (S[m]["prices"]["Grain"] / GRAIN_KG) for m in (30, 36)) / 2 / hist
    # livestock (livestock-values-20261120/compare.py)
    for g, hist, per in (("Cattle", 475, 1), ("Sheep", 79, 1), ("Pig", 226, 1), ("Horses", 762, 25)):
        out[g] = per_grain_kg(S, g) / per / hist
    # wool, cheap grade 21-24 wheat kg a kg (wool-export-20261120/compare.py)
    w = per_grain_kg(S, "Wool") / 1500
    out["Wool"] = (w / 24, w / 21)
    # linen garments by weight: a wardrobe 2.16 kg against 50-101 staple kg a kg
    lk = per_grain_kg(S, "Linen Garments") / M["Linen Garments"]["kg"]
    out["Linen Garments"] = (lk / 101, lk / 50)
    # GDP a head in staple-years and grain kg (gdp.py)
    pop = sum(S[m]["heads"] for m in YEAR3) / 12
    price = sum(S[m]["stapleMedianPrice"] for m in YEAR3) / 12
    total = sum(gdp(S[m]) for m in YEAR3)
    out["GDP staple-years"] = total / (pop * 0.43 * price)
    out["GDP kg"] = total / pop / price * 465
    # money: every holder's coin, the market's payable left out (money-1300-20261121 §1)
    coin = lambda s: sum(v for k, v in s["totals"].items() if k != "marketPayable" and isinstance(v, (int, float)))
    out["money (millions, m36)"] = coin(S[36]) / 1e6
    out["money staple-years"] = sum(coin(S[m]) / S[m]["heads"] / (0.43 * S[m]["stapleMedianPrice"]) for m in YEAR3) / 12
    out["money / GDP (months)"] = sum(coin(S[m]) for m in YEAR3) / 12 / (total / 12)
    out["heads m36 (millions)"] = S[36]["heads"] / 1e6
    out["staple price y3"] = price
    return out


runs = [(os.path.basename(p), rows(load(p))) for p in sys.argv[1:]]
print("row | " + " | ".join(n for n, _ in runs))
for key in runs[0][1]:
    cells = []
    for _, r in runs:
        v = r[key]
        cells.append("—" if v is None else (f"{v[0]:.2f}-{v[1]:.2f}" if isinstance(v, tuple) else f"{v:.2f}"))
    print(f"{key} | " + " | ".join(cells))
