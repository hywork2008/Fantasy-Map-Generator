"""Simulated prices against England c.1300, as kg of wheat a physical unit.
   python3 compare.py basket.json   (a household-basket-20261116/basket.mts output; months 30 and 36)

Wheat: 0.265 d/kg (Clark, Agprice, Appendix Table 1: 1300-09 mean about 0.60 s a bushel of about 27.2 kg).
"""
import json, os, sys

here = os.path.dirname(__file__)
M = json.load(open(os.path.join(here, "measures.json")))
WHEAT_D_PER_KG = 0.265
# (good, per, physical amount per sim unit or None to take it from the measures, pence per that amount, source)
REF = [
    ("Cheese", "kg", None, 1.21, "Clark 1300-09 about 0.55 d/lb"),
    ("Wool", "kg", None, 8.3, "Lloyd mean about £5.4/sack of 364 lb (3.6 d/lb)"),
    ("Wool", "kg", None, 14.6, "Clark 1300-09 about 6.6 d/lb"),
    ("Fodder", "kg", None, 0.059, "hay, Clark 1300-09 about 5 s/ton"),
    ("Beer", "L", None, 0.25, "ale 0.75-1.25 d/gallon (Dyer, 1320-1420, 1338)"),
    ("Wine", "L", None, 0.9, "cheapest wine 3-4 d/gallon (Dyer, late 13th c.)"),
    ("Tallow Candles", "kg", None, 4.0, "candles 1.5-2.5 d/lb (Dyer, 1338)"),
    ("Cattle", "head", 1, 126, "ox 10-12 s, cow 9-10 s (Berkeley 1281-1307, Rogers via Curtler)"),
    ("Sheep", "head", 1, 21, "fat sheep 1 s 6 d - 2 s (same)"),
    ("Pig", "head", 1, 60, "bacon hog 5 s (same)"),
    ("Horses", "head", 25, 202, "cart-horse about 16 s 10 d (Langdon, 1276-1300)"),
    ("Boots", "pair", 20, 6, "peasant shoes 6 d (Dyer 1313)"),
    ("Wool Garments", "wardrobe", 1000, 36, "woollen garment 3 s (Dyer 1313)"),
    ("Linen Garments", "wardrobe", 1000, 8, "linen chemise 8 d (Dyer 1313)"),
    ("Wool Cloth", "kg", None, 7.0, "blanket cloth 8-12 s / 17.2 kg (Childs; Oldland)"),
]


def per_unit(name, per, count):
    m = M[name]
    if per == "kg":
        return m["kg"]
    if per == "L":
        return m["liters"]
    return count


snaps = [s for s in json.load(open(sys.argv[1]))["snaps"] if s.get("prices") and s["month"] in (30, 36)]
print("good | per | c.1300 kg wheat | sim kg grain (m30, m36) | sim / c.1300 | source")
for name, per, count, pence, note in REF:
    hist = pence / WHEAT_D_PER_KG
    sim = [s["prices"][name] / per_unit(name, per, count) / (s["prices"]["Grain"] / M["Grain"]["kg"]) for s in snaps]
    print(f"{name} | {per} | {hist:.2f} | {' '.join(f'{v:.2f}' for v in sim)} | {sim[-1] / hist:.2f} | {note}")
print("Grain / Wheat price:", [(s["prices"]["Grain"], s["prices"]["Wheat"]) for s in snaps])
