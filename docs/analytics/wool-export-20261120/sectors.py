"""Sim GDP a head by sector, year 3, in grain kilograms (docs/analytics/gdp-sectors-20261120.md).
Agriculture: staple + rural harvests less livestock feed. Industry: town and rural crafts, mines and
smelters less recipe inputs. Services: service income and farm house rent (gdp_accounts.py,
docs/plan/rent-and-services-1300.md)."""
import json, sys
from gdp_accounts import rural_rent, service_income
path = sys.argv[1] if len(sys.argv) > 1 else "docs/analytics/raw/wool-export-20261120/home-wool-2103.json"
S = {s["month"]: s for s in json.load(open(path))["snaps"]}
months = range(25, 37)
pop = sum(S[m]["heads"] for m in months) / 12
price = sum(S[m]["stapleMedianPrice"] for m in months) / 12
src = {}
for m in months:
    for k, v in S[m]["byGood"].items():
        c = k.split(":")[0]
        src[c] = src.get(c, 0) + v
staple = sum(S[m]["staple"] for m in months)
services = sum(service_income(S[m]) + rural_rent(S[m]) for m in months)
agri = staple + src.get("ruralHarvest", 0) + src.get("clearanceSupply", 0) + src.get("livestockFeed", 0)
industry = sum(src.get(c, 0) for c in ("burgCraft", "ruralCraft", "mineSupply", "smelterSupply", "forestGlass", "smelting", "recipeInput"))
kg = lambda v: v / pop / price * 465
total = agri + industry + services
for name, v in (("agriculture", agri), ("industry", industry), ("services", services), ("total", total)):
    print(f"{name}: {kg(v):.0f} kg a head, {v / total:.0%}")
