"""docs/plan/iron-supply.md §26.25: the Iron Ore pricing demand (`rawGoodDemand`, third entry of `ore`) of the markets
without an iron smelter against the ore the trade took out of them that month and the month before, months 13-36,
from oreTradeProbe.mts (iron-ore-trade-20261213). Usage: python3 oreDemand.py <d-2103.jsonl>
"""
import json,sys
from collections import Counter
lines=[json.loads(l) for l in open(sys.argv[1])]
months=lines[1:]
w=[m for m in months if 13<=m["month"]<=36]; n=len(w)
smelters={s["market"] for m in months for s in m["smelters"]}
mines={x["market"] for m in months for x in m["mines"]}
out=Counter(); outPrev=[]
rows=[]
for k,m in enumerate(months):
    o=Counter()
    for key,row in m["trade"].items():
        name,pair,stage=key.split("|")
        if name=="Iron Ore" and stage=="deal":
            o[int(pair.split(">")[0])]+=row["units"]
    outPrev.append(o)
# compare demand at month t with exports during month t (pricing pass reads exports since last pass)
import statistics
res=[]
for mk in sorted({int(k) for k in months[-1]["ore"]}-smelters):
    d=[m["ore"].get(str(mk),[0,0,0])[2] for m in w]
    e=[outPrev[months.index(m)][mk] for m in w]
    ep=[outPrev[months.index(m)-1][mk] for m in w]
    if sum(d)/n<0.05 and sum(e)/n<0.05: continue
    res.append((mk, mk in mines, round(sum(d)/n,2), round(sum(e)/n,2), round(sum(ep)/n,2), sum(1 for a,b in zip(d,e) if a>0.01 and b<0.01), sum(1 for a in d if a>0.01)))
print("market mine demand exports_same exports_prev months(demand>0,no export) months(demand>0)")
for r in res: print(*r)
