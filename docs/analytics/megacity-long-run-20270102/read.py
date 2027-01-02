import json,sys
from collections import defaultdict
def load(f):
    R=[]
    for l in open(f):
        try: R.append(json.loads(l))
        except ValueError: break
    return R[0],R[1:]
if __name__=="__main__":
    M,R=load(sys.argv[1]); names={i:n for i,n,_ in M['first']}
    print("mode",M['migrationBefore'],M['mode'],"months",len(R)-1,"t",R[-1]['t'],"rss",max(d['rss'] for d in R))
    for d in R:
        print(d['date'],"urb",d['urban'],"rur",d['rural'],"mob",d['mobile'],*[f"{g['name']}:{g['ch']} cap{g['cap']:.0f} cold{g['cold']}/{g['coldN']} over{g['over']} h{g['hungry']} in{g['settled']}/{g['offered']}" for g in d['groups'][:4]],"new",d['groups'][4]['pop'],"imp",d['imports']['why'],d['imports']['volume'])
    print("cities (last)");
    for b in R[-1]['big'][:22]:
        cold=[round(x.get('cold') or 0,2) for d in R for x in d['big'] if x['i']==b['i']]
        print(" ",b['n'],b['p'],b['ch'],"cap",b['cap'],b['eff'],"food",b.get('food'),"mk",b['mk'],"purse",b['purse'],"cold",cold[-24:])
    if len(sys.argv)>2:
        k=int(sys.argv[2]); d=R[k]
        for m in d['markets']: print(m['i'],m['c'],"town",m['town'],"cash",m['cash'],"need/got/exp/stock",m['need'],m['got'],m['exp'],m['stock'],"eat",m['eat'],"heat",m['heat'],"fuel",m['fb'],m['fa'])
        for b in d['big'][:20]:
            fl={c.split('>')[-1]:v.get(str(b['i'])) for c,v in d['cash'].items() if v.get(str(b['i']))}
            print(b['n'],b['p'],"mk",b['mk'],"cold",b.get('cold'),"purse",b['purse'],"per head",round((b['purse'][0] or 0)/b['p'],1),{k:round(v/b['p'],1) for k,v in sorted(fl.items(),key=lambda x:x[1])})
