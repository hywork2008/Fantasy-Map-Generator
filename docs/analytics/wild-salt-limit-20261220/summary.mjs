// Year 3 (months 25-36) and month 36 from probe.mts output: wild and domestic heads, capture, Game produced, and the
// markets' Salt account. Usage: node <this> <probe.jsonl> [fromMonth] [toMonth]
// Market Salt gain = sales (households without tax, herds paid and on account, town purchases) - purchases (fresh
// cargo's wholesale and freight, and the freight of stock moved between markets; the wholesale of moved stock is paid
// from one market to another) + the change of the stock's value at its landed cost (or the value reference).
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2], "utf8").trim().split("\n").map(l => JSON.parse(l));
const from = Number(process.argv[3] ?? 25);
const to = Number(process.argv[4] ?? 36);
const rows = lines.slice(1).filter(r => r.month >= from && r.month <= to);
const sum = (f) => rows.reduce((t, r) => t + f(r), 0);
const led = k => sum(r => r.ledgers[k] ?? 0);
const ev = k => sum(r => r.goodEvents[k]?.[0] ?? 0);
const evU = k => sum(r => r.goodEvents[k]?.[1] ?? 0);
const ship = (pred, f) => sum(r => Object.entries(r.shipments).filter(([k]) => pred(k)).reduce((t, [, s]) => t + f(s), 0));
const stockValue = r => r.markets.reduce((t, m) => t + m.stock * (m.landed || m.reference), 0);
const start = lines[from - 1];
const end = rows.at(-1);
const sales = led("householdPaid") - led("tax") + ev("salt.livestockSale") + ev("market.burgPurchase");
const purchases = ship(k => k.startsWith("fresh"), s => s.wholesale + s.freight) + ship(k => k === "stock|cross", s => s.freight);
const gain = sales - purchases + stockValue(end) - stockValue(start);
const biomes = end.wild.biomes;
const total = {};
for (const g of Object.values(biomes)) for (const [k, v] of Object.entries(g)) total[k] = (total[k] ?? 0) + v;
const per = (g, k) => (g.areaKm2 > 0 ? Math.round((1000 * g[k]) / g.areaKm2) / 1000 : 0);
const pick = name => {
  const g = biomes[name];
  return g ? { wildHorsesKm2: per(g, "wildHorses"), horsesKm2: per(g, "Horses"), horseTargetKm2: per(g, "horseTarget") } : null;
};
const captures = lines.slice(1).filter(r => r.wild.capture).map(r => [r.wild.capture.year, Math.round(r.wild.capture.headsByGood?.Horses ?? 0), r.wild.capture.cells, r.wild.capture.deniedCells]);
const first = lines[1].wild.biomes;
const firstTotal = {};
for (const g of Object.values(first)) for (const [k, v] of Object.entries(g)) firstTotal[k] = (firstTotal[k] ?? 0) + v;
console.log(
  JSON.stringify(
    {
      month1: { game: firstTotal.game, wildHorses: firstTotal.wildHorses, Horses: firstTotal.Horses, Cattle: firstTotal.Cattle, Sheep: firstTotal.Sheep, Goats: firstTotal.Goats },
      month36: { game: total.game, gameCap: total.gameCap, wildHorses: total.wildHorses, Horses: total.Horses, horseTarget: total.horseTarget, Cattle: total.Cattle, Sheep: total.Sheep, Goats: total.Goats },
      grassland: pick("Grassland"),
      coldSteppe: pick("Cold steppe & forest-steppe"),
      heath: pick("Heath & moorland"),
      captures,
      gameProducedYear3: sum(r => r.wild.gameProduced),
      salt: {
        householdPricePerBag: Math.round((10000 * led("householdPaid")) / led("householdBags")) / 10000,
        livestockPricePerBag: Math.round((10000 * ev("salt.livestockSale")) / evU("salt.livestockSale")) / 10000,
        unmetHousehold: Math.round(led("unmetHousehold")),
        livestockUnmetShare: Math.round((1000 * led("unmetLivestock")) / led("livestockDemand")) / 1000,
        sales: Math.round(sales),
        purchases: Math.round(purchases),
        marketGain: Math.round(gain),
        receivableEnd: Math.round(end.markets.reduce((t, m) => t + m.livestockReceivable, 0))
      }
    },
    null,
    1
  )
);
