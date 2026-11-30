"""GDP a head in staple-years, year 3: goods value added + staple + service income + farm house rent
(gdp_accounts.py, docs/plan/rent-and-services-1300.md), over people x 0.43 wain x the mean staple retail
price of the year. `old` is the former definition (wage-cost-20261116.md §5, state and noble pay only)."""
import json, sys
from gdp_accounts import gdp, rural_rent, service_income

for path in sys.argv[1:]:
    S = {s["month"]: s for s in json.load(open(path))["snaps"]}
    months = range(25, 37)
    pop = sum(S[m]["heads"] for m in months) / 12
    price = sum(S[m]["stapleMedianPrice"] for m in months) / 12
    years = lambda v: round(v / (pop * 0.43 * price), 2)
    total = sum(gdp(S[m]) for m in months)
    old = sum(S[m]["goodsVA"] + S[m]["staple"] + S[m]["services"] for m in months)
    parts = {"goodsVA": sum(S[m]["goodsVA"] for m in months), "staple": sum(S[m]["staple"] for m in months),
             "services": sum(service_income(S[m]) for m in months), "ruralRent": sum(rural_rent(S[m]) for m in months)}
    print(path.split("/")[-1], "staple-years", years(total), "old", years(old),
          "kg", round(total / pop / price * 465), "per head", round(total / pop, 3), "mean staple price", round(price, 3),
          {k: round(v / pop, 3) for k, v in parts.items()})
