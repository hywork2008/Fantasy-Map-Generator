// Where the Iron Ore trade takes ore and why it piles in markets without a smelter (docs/plan/iron-supply.md §26.18).
// Copied from iron-ore-hiring-20261213/oreProbe.mts, watching Iron Ore with Iron Ingot and Nails (trade gates and
// deals by pair, empty days, stock and price) and adding each market's Iron Ore pricing demand (`rawGoodDemand`)
// as the third entry of `ore`, plus the trade's unit costs of the deals and unprofitable tries. That probe's header:
// Mine crews by ore stock months against by price (docs/plan/iron-supply.md §26.15). Copied from
// iron-stock-hiring-20261213/stockProbe.mts, adding each iron mine's months of demand in its market's Iron Ore
// (`getStockMonths()`). That probe's header:
// Smelter crews by ingot stock months against by price (docs/plan/iron-supply.md §26.13). Copied from
// iron-pile-20261213/pileProbe.mts (each day, whether a market's Iron Ingot and Nails stock is empty; each month,
// stocks, prices, trade gates of those goods, the iron smelters' and mines' crews and hiring shares, the ingots poured
// and ore smelted) and adds each smelter's months of demand in its market's ingots (`getStockMonths()`).
// Market settings are merged from the JSON in the environment variable PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { getHiringPriceRatio, getMarketPriceRatio, getMineHiringShare, getStockMonths } from "../../../src/extensions/economy/generators/mineOperations";
import {
  getSmelterHiringShare,
  getSmelterRequiredWorkers
} from "../../../src/extensions/economy/generators/smelterOperations";
import { getMineRequiredWorkers } from "../../../src/extensions/economy/generators/mineOperations";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const watched = ["Iron Ingot", "Nails", "Iron Ore"].map(name => getGoods().find(good => good.name === name)!);
const nameOf = new Map(watched.map(good => [good.i, good.name]));
type TradeRow = {
  n: number;
  units: number;
  km: number;
  days: number;
  /** `belowFlowBudget`: summed exporter stock over its reserve, importer reserve over its stock, export budget. */
  available?: number;
  needed?: number;
  exportBudget?: number;
  /** `belowFlowBudget`: the side that was smallest (the one that stopped the trade), by count. */
  binding?: Record<string, number>;
};
let trade: Record<string, TradeRow> = {};
let emptyDays: Record<string, number> = {};

setTradeStageObserver(event => {
  const name = nameOf.get(event.goodId);
  if (!name) return;
  const key = `${name}|${event.exporterId}>${event.importerId}|${event.stage}${event.reason ? `:${event.reason}` : ""}`;
  const row = (trade[key] ??= { n: 0, units: 0, km: 0, days: 0 });
  row.n++;
  row.units += event.units ?? 0;
  row.km = event.distanceKm ?? row.km;
  row.days = event.durationDays ?? row.days;
  const flow = event.flowBudgetUnits;
  if (flow) {
    row.available = (row.available ?? 0) + flow.available;
    row.needed = (row.needed ?? 0) + flow.needed;
    const budget = flow.exportBudget ?? Number.POSITIVE_INFINITY;
    if (Number.isFinite(budget)) row.exportBudget = (row.exportBudget ?? 0) + budget;
    const sides = { available: flow.available, needed: flow.needed, exportBudget: budget };
    const side = Object.entries(sides).sort((a, b) => a[1] - b[1])[0][0];
    row.binding ??= {};
    row.binding[side] = (row.binding[side] ?? 0) + 1;
  }
});

const ironDeposits = new Set(
  getMineralDeposits()
    .filter(deposit => deposit.commodities.includes("iron"))
    .map(deposit => deposit.i)
);
const pack = (getWorldContext() as any).pack;
const scale = (getWorldContext() as any).distanceScale ?? 1;
const header = () => {
  const works = new Set(
    [...getMineOperations(), ...getSmelterOperations()]
      .filter(work => work.active && ironDeposits.has(work.depositId))
      .map(work => work.marketId)
  );
  const list = getMarkets().filter(Boolean).map(market => {
    const burg = pack.burgs[market!.centerBurgId];
    return { i: market!.i, burg: burg?.name, x: burg?.x ?? 0, y: burg?.y ?? 0, iron: works.has(market!.i) };
  });
  const straightKm: Record<string, number> = {};
  for (const a of list)
    for (const b of list)
      if (a.i < b.i) straightKm[`${a.i}>${b.i}`] = Math.round(Math.hypot(a.x - b.x, a.y - b.y) * scale);
  return { header: true, file: input, markets: list, straightKm };
};

const ironOre = getGoods().find(good => good.name === "Iron Ore")!;
const ironIngot = watched[0];
let poured: Record<number, number> = {};
let smelted: Record<number, number> = {};
const addSmelterSupply = Markets.addSmelterSupply.bind(Markets);
Markets.addSmelterSupply = (marketId: number, goodId: number, amount: number) => {
  const supplied = addSmelterSupply(marketId, goodId, amount);
  if (goodId === ironIngot.i) poured[marketId] = (poured[marketId] ?? 0) + supplied;
  return supplied;
};
const consumeForSmelting = Markets.consumeForSmelting.bind(Markets);
Markets.consumeForSmelting = ((marketId, goodId, requestedUnits, stockShare, category = "smelting", payer) => {
  const taken = consumeForSmelting(marketId, goodId, requestedUnits, stockShare, category, payer);
  if (category === "smelting" && goodId === ironOre.i) smelted[marketId] = (smelted[marketId] ?? 0) + taken;
  return taken;
}) as typeof Markets.consumeForSmelting;
const works = () => {
  const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  const smelters = getSmelterOperations()
    .filter(smelter => smelter.active && ironDeposits.has(smelter.depositId))
    .map(smelter => ({
      i: smelter.i,
      market: smelter.marketId,
      workers: round(smelter.workers),
      required: round(getSmelterRequiredWorkers(smelter)),
      hiringShare: round(getSmelterHiringShare(smelter, deposits.get(smelter.depositId)), 3),
      ingotRatio: round(getMarketPriceRatio(smelter.marketId, ironIngot), 3),
      stockMonths: round(Math.min(999, getStockMonths(smelter, ironIngot.i)), 2),
      ingotRatioHired: round(
        getHiringPriceRatio(smelter.priceRatioMonths, ironIngot.i, getMarketPriceRatio(smelter.marketId, ironIngot)),
        3
      )
    }));
  const mines = getMineOperations()
    .filter(mine => mine.active && ironDeposits.has(mine.depositId))
    .map(mine => {
      const deposit = deposits.get(mine.depositId)!;
      return {
        i: mine.i,
        market: mine.marketId,
        workers: round(mine.workers),
        required: round(getMineRequiredWorkers(deposit)),
        hiringShare: round(getMineHiringShare(mine, deposit), 3),
        stockMonths: round(Math.min(999, getStockMonths(mine, ironOre.i)), 2)
      };
    });
  const ore: Record<number, [number, number]> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row = market.goods[ironOre.i];
    ore[market.i] = [
      round(row?.stock ?? 0),
      round((row?.price ?? 0) / (ironOre.value || 1), 3),
      round(market.rawGoodDemand?.[ironOre.i] ?? 0)
    ] as unknown as [number, number];
  }
  const roundAll = (table: Record<number, number>) =>
    Object.fromEntries(Object.entries(table).map(([k, v]) => [k, round(v)]));
  return { smelters, mines, ore, poured: roundAll(poured), smelted: roundAll(smelted) };
};

const sim = host.simulation as any;
let wroteHeader = false;
writeFileSync(output, "");
for (let month = 1; month <= months; month++) {
  poured = {};
  smelted = {};
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
    for (const market of getMarkets()) {
      if (!market) continue;
      for (const good of watched)
        if (!((market.goods[good.i]?.stock ?? 0) > 0.05)) {
          const key = `${good.name}|${market.i}`;
          emptyDays[key] = (emptyDays[key] ?? 0) + 1;
        }
    }
  } while (sim.currentMonth === startMonth && days < 40);
  if (!wroteHeader) {
    appendFileSync(output, `${JSON.stringify(header())}\n`);
    wroteHeader = true;
  }
  const markets: Record<string, Record<number, [number, number]>> = {};
  for (const good of watched) {
    const rows: Record<number, [number, number]> = {};
    for (const market of getMarkets()) {
      if (!market) continue;
      const row = market.goods[good.i];
      rows[market.i] = [round(row?.stock ?? 0), round((row?.price ?? 0) / (good.value || 1), 3)];
    }
    markets[good.name] = rows;
  }
  const tradeOut = Object.fromEntries(
    Object.entries(trade).map(([k, v]) => [
      k,
      {
        ...v,
        units: round(v.units),
        km: Math.round(v.km),
        days: round(v.days, 1),
        ...(v.available === undefined
          ? {}
          : { available: round(v.available), needed: round(v.needed ?? 0), exportBudget: round(v.exportBudget ?? 0) })
      }
    ])
  );
  appendFileSync(output, `${JSON.stringify({ month, days, markets, emptyDays, trade: tradeOut, ...works() })}\n`);
  console.error(`[pile] month ${month}`);
  trade = {};
  emptyDays = {};
}
setTradeStageObserver(null);
