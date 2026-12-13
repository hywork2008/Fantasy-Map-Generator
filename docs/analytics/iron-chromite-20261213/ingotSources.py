"""docs/plan/iron-supply.md §26.24: where markets 1 and 8 of world-2101 got their Iron Ingot (months 13-36), in c2-6
and n2-6 of iron-nickel-laterite-20261213, and the trade gates of the tries into them.
Usage: python3 ingotSources.py <c2-6-2101.jsonl> <n2-6-2101.jsonl>
"""
import json,sys
from collections import Counter,defaultdict
def load(p):
    L=[json.loads(l) for l in open(p)]; return L[0],[m for m in L[1:] if 13<=m["month"]<=36]
for tag,p in [("c",sys.argv[1]),("n",sys.argv[2])]:
    h,w=load(p); n=len(w)
    src=defaultdict(Counter); empty=Counter(); stock=Counter(); price=Counter(); poured=Counter(); gates=defaultdict(Counter)
    for m in w:
        for key,row in m["trade"].items():
            name,pair,stage=key.split("|")
            if name!="Iron Ingot": continue
            e,i=map(int,pair.split(">"))
            if stage=="deal": src[i][e]+=row["units"]/n
            elif i in (1,8): gates[i][(e,stage)]+=row["n"]/n
        for k,v in m["emptyDays"].items():
            g,mk=k.split("|")
            if g=="Iron Ingot": empty[int(mk)]+=v
        for mk,(s,pr) in m["markets"]["Iron Ingot"].items(): stock[int(mk)]+=s/n; price[int(mk)]+=pr/n
        for mk,v in m["poured"].items(): poured[int(mk)]+=v/n
    days=sum(m["days"] for m in w)
    print("==",tag)
    for mk in (1,8,5):
        print(f" market {mk}: empty {empty[mk]/days:.3f} stock {stock[mk]:.1f} price {price[mk]:.2f} poured {poured[mk]:.1f} in:",{e:round(v,2) for e,v in src[mk].most_common(6)})
    print(" market5 out:",{i:round(src[i][5],2) for i in src if src[i][5]>0.05})
    for mk in (1,8):
        print(f" gates {mk}:",{f"{e}:{s}":round(v,1) for (e,s),v in gates[mk].most_common(6)})
    sm=[s for s in w[-1]["smelters"]]
    print(" smelters 36:",[(s["market"],s["workers"],s["required"],s["stockMonths"]) for s in sm])
