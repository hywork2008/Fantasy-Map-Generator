// The whole economy before and after the pricing changes H13 (no town multiplier after the pricing pass), H14 (the
// buy and sell pressure rounded as the pass rounds) and H15 (iron ingots held at what bringing them costs)
// (docs/plan/arms-stockpile.md §9.13, docs/analytics/price-signal-20261221.md §8). Each month:
// - every market: its cash, the towns' treasuries and household purses, the farm families' wealth, and every enabled
//   good's price and stock;
// - world-wide: the money ledger by account kind and channel, the market good money by good and channel, the
//   production of each good, and the trade deals of each good (count, units, value);
// - the smiths' goods and Charcoal made by market, the Iron Ingot deals by market, and, on code that has it, the
//   landed-cost floor of the Iron Ingots by market (Markets.collectLandedCostFloors).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getOrCreateMarketGoodProductionTotals } from "../../../src/extensions/economy/context/cellTables";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { isGoodEnabled } from "../../../src/extensions/economy/generators/goods-generator";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/householdWealth";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { getOreAndIngotWorksByMarket } from "../../../src/extensions/economy/generators/mineralResources";
import { setManufactureCapObserver } from "../../../src/extensions/economy/generators/production-generator";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const r = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const byName = (name: string) => getGoods().find(g => g.name === name);
const CHARCOAL = byName("Charcoal")!;
const INGOT = byName("Iron Ingot")!;
const SMITH = new Map(
  ["Tools", "Horseshoes", "Nails", "Cauldrons", "Arms", "Harnesses"]
    .map(byName)
    .filter(Boolean)
    .map(g => [g!.i, g!.name])
);

let money: Record<string, number> = {};
let goodMoney: Record<string, Record<string, [number, number]>> = {};
let deals: Record<number, [number, number, number]> = {};
let smith: Record<number, Record<string, number>> = {};
let ingotDeals: Record<number, [number, number]> = {};
addMoneyLedger({
  post(kind, channel, delta) {
    const key = `${kind}|${channel}`;
    money[key] = (money[key] ?? 0) + delta;
  }
});
setMarketGoodMoneyObserver(event => {
  const byChannel = (goodMoney[event.goodId ?? -1] ??= {});
  const row = (byChannel[event.channel] ??= [0, 0]);
  row[0] += event.amount;
  row[1] += event.units;
});
setTradeStageObserver(event => {
  if (event.stage !== "deal") return;
  const row = (deals[event.goodId] ??= [0, 0, 0]);
  row[0] += 1;
  row[1] += event.units ?? 0;
  row[2] += event.value ?? 0;
  if (event.goodId === INGOT.i) {
    (ingotDeals[event.importerId] ??= [0, 0])[0] += event.units ?? 0;
    (ingotDeals[event.exporterId] ??= [0, 0])[1] += event.units ?? 0;
  }
});
setManufactureCapObserver(event => {
  if (!(event.made > 0)) return;
  const name = event.goodId === CHARCOAL.i ? "Charcoal" : SMITH.get(event.goodId);
  if (!name) return;
  const row = (smith[event.marketId] ??= {});
  row[name] = (row[name] ?? 0) + event.made;
});

const production = () => {
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  const byGood: Record<number, number> = {};
  for (const [key, v] of Object.entries(totals)) {
    const goodId = Number(key.split(":")[1]);
    byGood[goodId] = (byGood[goodId] ?? 0) + v;
  }
  return byGood;
};
let lastProduction = production();

const goods = getGoods().filter(isGoodEnabled);
const ironDeposits = new Set(
  getMineralDeposits()
    .filter(d => d.commodities.includes("iron"))
    .map(d => d.i)
);
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    goods: goods.map(g => [g.i, g.name, g.value]),
    ironWorks: [
      ...new Set(
        [...getMineOperations(), ...getSmelterOperations()]
          .filter(w => w.active && ironDeposits.has(w.depositId))
          .map(w => w.marketId)
      )
    ],
    ingotWorks: [...getOreAndIngotWorksByMarket()].filter(([, s]) => s.has("iron ingot")).map(([m]) => m),
    smelters: getSmelterOperations()
      .filter(w => w.active)
      .map(w => w.marketId),
    hasLandedFloor: typeof (Markets as any).collectLandedCostFloors === "function"
  })}\n`
);

for (let month = 1; month <= months; month++) {
  money = {};
  goodMoney = {};
  deals = {};
  smith = {};
  ingotDeals = {};
  await advanceWorld(host, { months: 1 });
  const burgs = getWorldContext().pack.burgs;
  const town = new Map<number, [number, number]>();
  for (const burg of burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    const row = town.get(burg.market) ?? [0, 0];
    row[0] += burg.treasury ?? 0;
    row[1] += getHouseholdWealth(burg.i);
    town.set(burg.market, row);
  }
  const markets: Record<number, unknown> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const prices: Record<number, [number, number]> = {};
    for (const good of goods) {
      const row = market.goods[good.i];
      if (!row) continue;
      prices[good.i] = [r(row.price ?? 0), r(row.stock ?? 0, 2)];
    }
    markets[market.i] = {
      cash: r(market.marketTreasury?.balance ?? 0, 2),
      townTreasury: r(town.get(market.i)?.[0] ?? 0, 2),
      townHouseholds: r(town.get(market.i)?.[1] ?? 0, 2),
      rural: r(getRuralHouseholdWealth(market), 2),
      goods: prices
    };
  }
  const produced = production();
  const madeThisMonth: Record<number, number> = {};
  for (const [id, total] of Object.entries(produced)) {
    const delta = total - (lastProduction[Number(id)] ?? 0);
    if (delta) madeThisMonth[Number(id)] = r(delta, 2);
  }
  lastProduction = produced;
  let landed: Record<number, number> | null = null;
  if (typeof (Markets as any).collectLandedCostFloors === "function") {
    landed = {};
    const floors: Map<number, Map<number, number>> = (Markets as any).collectLandedCostFloors(goods);
    for (const [marketId, byGood] of floors) {
      const v = byGood.get(INGOT.i);
      if (v !== undefined) landed[marketId] = r(v);
    }
  }
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      markets,
      money: Object.fromEntries(Object.entries(money).map(([k, v]) => [k, r(v, 2)])),
      goodMoney: Object.fromEntries(
        Object.entries(goodMoney).map(([g, byChannel]) => [
          g,
          Object.fromEntries(Object.entries(byChannel).map(([c, [a, u]]) => [c, [r(a, 2), r(u, 2)]]))
        ])
      ),
      produced: madeThisMonth,
      deals: Object.fromEntries(Object.entries(deals).map(([g, [n, u, v]]) => [g, [n, r(u, 2), r(v, 2)]])),
      smith: Object.fromEntries(
        Object.entries(smith).map(([m, row]) => [m, Object.fromEntries(Object.entries(row).map(([k, v]) => [k, r(v, 2)]))])
      ),
      ingotDeals: Object.fromEntries(Object.entries(ingotDeals).map(([m, [a, b]]) => [m, [r(a, 2), r(b, 2)]])),
      landed
    })}\n`
  );
  console.error(`[econ] month ${month}`);
}
process.exit(0);
