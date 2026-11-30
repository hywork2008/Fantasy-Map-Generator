"""Where a region's money goes, by step, merchant grain on vs off (grain-integration-20261126.md §15).

  python3 regions.py <on.json> <off.json> <market id>...
For each market: its region's money (farms + merchants' cash + trade capital + town households +
town treasuries) at the end of each year in both runs, and the steps whose 3-year net change of the
region's money differs most between the runs, split by holder.
"""
import json, sys

on, off, *ids = sys.argv[1:]
A, B = json.load(open(on)), json.load(open(off))
H = A["holders"]; n = len(H); mids = A["marketIds"]
def region(vec, k): return sum(vec[k * n + h] for h in range(n))
def steps3(d, k):
    out = {}
    for y in d["years"]:
        for label, v in y["steps"].items():
            row = out.setdefault(label, [0.0] * n)
            for h in range(n): row[h] += v[k * n + h]
        row = out.setdefault("(outside steps)", [0.0] * n)
        for h in range(n): row[h] += y["outside"][k * n + h]
    return out
for mid in map(int, ids):
    k = mids.index(mid)
    print(f"\n== market {mid}: region money at year ends on / off:",
          [(round(region(ya["end"], k)), round(region(yb["end"], k))) for ya, yb in zip(A["years"], B["years"])],
          "start", round(region(A["years"][0]["start"], k)))
    print("   holders at end on:", {H[h]: round(A["years"][-1]["end"][k * n + h]) for h in range(n)})
    print("   holders at end off:", {H[h]: round(B["years"][-1]["end"][k * n + h]) for h in range(n)})
    sa, sb = steps3(A, k), steps3(B, k)
    diff = []
    for label in set(sa) | set(sb):
        a = sa.get(label, [0] * n); b = sb.get(label, [0] * n)
        diff.append((sum(a) - sum(b), label, [round(x - y) for x, y in zip(a, b)], round(sum(a)), round(sum(b))))
    diff.sort(key=lambda r: -abs(r[0]))
    print("   step | region diff on-off | by holder", H, "| region net on | off")
    for d, label, byh, a, b in diff[:12]:
        print(f"   {label:45s} {round(d):>9} {byh} {a:>9} {b:>9}")
