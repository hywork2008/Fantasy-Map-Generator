"""Meat, salt, iron and firewood against England c.1300, as kg of wheat a kg (prices-1300-20261119/compare.py method).
   python3 compare.py <probe.json>   (months 30 and 36)
Wheat 0.265 d/kg (Clark, Agprice, Appendix Table 1, 1300-09)."""
import json, os, sys

here = os.path.dirname(__file__)
M = json.load(open(os.path.join(here, "..", "prices-1300-20261119", "measures.json")))
WHEAT = 0.265
LB = 0.4536
# good, source low and high in pence a kg, source
REF = [
    ("Meat", 0.25 / LB, 0.33 / LB, "mutton 1/4 d/lb, beef 'a little dearer' (Rogers vol. 1, 1259-1400)"),
    ("Salt", 3.5 / 47, 5.25 / 36, "3 1/2-5 1/4 d a bushel 1291-1310 (Rogers vol. 1 Table II); bushel 36-47 kg (36 L at 1.0-1.3 kg/L, model)"),
    ("Iron Ingot", 46.75 / (108 * LB), 50.5 / (108 * LB), "3 s 10 3/4 d - 4 s 2 1/2 d per 108 lb, 1291-1320 (Rogers vol. 1 Table II)"),
    ("Wood", 20 / 120 / 20, 11.0 * 12 / 120 / 10,
     "faggots 20-38 d a hundred, London region 1270s-1292 (Galloway et al. 1996) to 7-11 s, 1290-1320 (Clark Table 3); faggot 10-20 kg (model)"),
]
snaps = [s for s in json.load(open(sys.argv[1]))["snaps"] if s.get("prices") and s["month"] in (30, 36)]
grain = M["Grain"]["kg"]
for name, lo, hi, src in REF:
    kg = M[name]["kg"]
    sim = sum(s["prices"][name] / kg / (s["prices"]["Grain"] / grain) for s in snaps) / len(snaps)
    val = sum(s["values"][name] / kg / (s["prices"]["Grain"] / grain) for s in snaps if s.get("values")) / max(1, sum(1 for s in snaps if s.get("values")))
    a, b = lo / WHEAT, hi / WHEAT
    print(f"{name:11s} source {a:6.3f}-{b:6.3f}  sim value {val:7.4f} ({val/b:5.2f}-{val/a:5.2f})  sim price {sim:7.4f} ({sim/b:5.2f}-{sim/a:5.2f})  {src}")
