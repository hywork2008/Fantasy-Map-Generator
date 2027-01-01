#!/usr/bin/env python3
"""compare.py <out.json>... : craftProbe.mts, months 7-12, by trade against Clark's 1379-81 shares.
Source workers per 1,000 people = share of the employed x 0.45 employed (the share occupationalCalibration.ts takes).
Days a person = workers per 1,000 x 250 / 1,000. Town workers are per 1,000 townspeople, national ones per 1,000 of the map."""
import json, sys
E, DAYS = 0.45, 250
# trade: (urban %, national % of the employed), goods made, mending setting
TRADES = {
 "cloth (weave, spin, full, dye)": ((8.5, 6.3), ["Cloth", "Wool Cloth", "Undyed Wool Cloth", "Fine Wool Cloth", "Scarlet Cloth", "Linen", "Wool Blankets", "Sails"]),
 "tailors, hosiers, hatters": ((6.6, 3.2), ["Garments", "Wool Garments", "Undyed Wool Garments", "Linen Garments", "Fine Wool Garments"]),
 "shoemakers": ((3.3, 1.6), ["Boots"]),
 "smiths and cutlers": ((0.9, 2.2), ["Tools", "Arms", "Horseshoes", "Nails", "Cauldrons", "Pewter", "Bronze"]),
}
for f in sys.argv[1:]:
    d = json.load(open(f)); y = [x for x in d["months"] if x["month"] > 6]; n = len(y); rate, S = d["rate"], d["settings"]
    T = sum(x["town"] for x in y) / n; P = T + sum(x["rural"] for x in y) / n
    dom = {k: 1000 * sum(x["domains"].get(k, 0) for x in y) / n / T for k in y[-1]["domains"]}
    print(f"## {f} months {[x['month'] for x in y]} towns {100*T/P:.1f}% of people; guild workers/1000 {sum(dom.values()):.1f}", {k: round(v, 1) for k, v in sorted(dom.items(), key=lambda a: -a[1])})
    print("   workshops/1000 %.1f" % (1000 * sum(x["workshops"] for x in y) / n / T))
    poor = S["poorWardrobeFactor"]; age = .65 + .35 * S["childWardrobeFactor"]; person = age * (.4 + .6 * poor)
    wool, linen = S["woolWardrobesPerAdultYear"] * person, S["linenWardrobesPerAdultYear"] * person
    print(f"   wardrobes a person a year: wool {wool:.3f} linen {linen:.3f}; tailoring days a person {(wool + linen * .54) * S['tailorLaborDaysPerWardrobe']:.2f}, mending {(wool + linen * .54) * S['clothesMendingLaborDaysPerWardrobe']:.2f}; shoes {S['footwearPairsPerPerson']} pairs x ({S['bootsLaborDaysPerPair']} + {S['shoeMendingLaborDaysPerPair']})")
    for t, ((u, na), goods) in TRADES.items():
        pts = sum(x["goods"].get(g, [0, 0])[1] for x in y for g in goods) / n
        vil = sum(x["village"] for x in y) / n if t == "shoemakers" else 0
        su, sn = u / 100 * E * 1000, na / 100 * E * 1000
        print(f"   {t:32} town/1000 townspeople: source {su:5.1f} model {1000*(pts-vil)/T:5.1f} | whole land/1000 people: source {sn:5.1f} ({sn*DAYS/1000:.2f} days a person) model towns+village {1000*pts/P:5.2f} ({1000*pts/P*DAYS/1000:.2f} days)")
