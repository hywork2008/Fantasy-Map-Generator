"""Monthly Salt order, credit, stock cover and price from a salt credit probe (docs/analytics/salt-credit-20261120.md).
   python3 summary.py <probe.json>"""
import json
import statistics as st
import sys

snaps = json.load(open(sys.argv[1]))["snaps"]
print("| month | ordered | filled | cash stop | cash | credit | Salt payable | grain payable | cover | empty | unmet | imported | price/value |")
print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
for s in snaps:
    M = s["markets"]
    o = [m["order"] for m in M if m["order"]]
    f = lambda k: sum(x[k] for x in o) / 1e3
    g = lambda k: sum(m[k] for m in M) / 1e3
    cover = st.median(m["stock"] / max(m["order"]["needBags"], 1e-9) for m in M if m["order"] and "needBags" in m["order"]) if o and "needBags" in o[0] else float("nan")
    empty = sum(1 for m in M if m["stock"] < 1)
    L = s["ledgers"]
    unmet = sum((l["unmetHousehold"] or 0) + (l["unmetLivestock"] or 0) for l in L) / 1e3
    imp = sum(l["imported"] or 0 for l in L) / 1e3
    price = st.median(m["price"] / s["saltValue"] for m in M)
    print(f"| {s['month']} | {f('orderedBags'):.0f} | {f('filledBags'):.0f} | {f('buyerCashBags'):.0f} | {f('cash'):.0f} | {f('credit'):.0f} | {g('saltPayable'):.0f} | {g('ruralGrainPayable'):.0f} | {cover:.1f} | {empty} | {unmet:.0f} | {imp:.0f} | {price:.2f} |")
