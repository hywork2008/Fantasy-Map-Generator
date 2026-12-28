"""Who took a good, by year (docs/analytics/wine-buyers-20261228.md): summary.py <good> <probe output or checkpoint json>..."""
import json, sys

CHANNELS = (("rural cash", "money:foodProcessing.householdBuy"), ("rural credit", "money:household.ruralCredit"),
            ("town cash", "money:foodProcessing.townBuy"), ("town credit", "money:household.townCredit"),
            ("town paid by treasury", "money:household.freeGoodsTown"), ("town free", "money:household.freeTake"))


def snaps_of(path):
    data = json.load(open(path))
    return data["snaps"] if "snaps" in data else data["state"]["snaps"]


def main(good, paths):
    for path in paths:
        snaps = snaps_of(path)
        print(f"== {path.split('/')[-1]} {good}, {len(snaps)} months")
        for start in range(0, len(snaps), 12):
            year = snaps[start:start + 12]
            for country in (True, False, None):
                rows = [(s, m, m["goods"][good]) for s in year for m in s["markets"]
                        if country is None or m["wineCountry"] == country]
                if not rows:
                    continue
                flow = lambda key: sum(g["flows"].get(key, [0, 0])[0] for _, _, g in rows)
                demand = sum(g["demand"] for _, _, g in rows)
                town = sum(g["demand"] * m["town"] / m["people"] for _, m, g in rows if m["people"])
                last = [(m, g) for s, m, g in rows if s is year[-1]]
                people = sum(m["people"] for m, _ in last)
                stock = sum(g["stock"] for _, g in last)
                supplied = sum(g["demand"] for _, _, g in rows if g["flows"].get("sink:householdFood", [0])[0] > 0 or g["stock"] > 0)
                label = "all" if country is None else "wine country" if country else "elsewhere"
                parts = " ".join(f"{name} {flow(key):.0f}" for name, key in CHANNELS)
                print(f" y{start // 12 + 1} {label:12} markets {len(last)} people {people / 1e6:.2f}M demand {demand:.0f} "
                      f"(town part {town:.0f}; where stocked {supplied:.0f}) taken {flow('sink:householdFood'):.0f}: {parts}"
                      f" | made {flow('source:ruralHarvest') + flow('source:burgCraft'):.0f} offmap {flow('source:stapleImport'):.0f}"
                      f" | end stock {stock:.0f}")


main(sys.argv[1], sys.argv[2:])
