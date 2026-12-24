// Where each market area's money comes from and goes (docs/analytics/japan-fifth-year-20261225.md): one JSON row a year.
// japan-east-ou-salt-20261224/probe.mts with the market's cash by channel each month, and world settings from FMG_WORLD_SETTINGS (JSON).
// For every market: money by holder; cash by holder and channel (which purse moved is found by comparing balances after
// every post of the ledger); money by good (marketGoodMoney) and units by good and category (goodsBalanceLedger); town food
// needed, unmet for want of money and of stock, by month; what the harvest gave and the prices of the staples.
// Peace, no caravan raids, normal weather. FMG_SETTINGS overrides market settings (JSON).
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getBurgMarketLedgers, getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketCellColumn } from "../../../src/extensions/economy/economyContext";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { getCellArea } from "../../../src/generators/earthRegionPeople";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off", ...JSON.parse(process.env.FMG_WORLD_SETTINGS ?? "{}") };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });
const world = getWorldContext() as any;
const nameOf = new Map(getGoods().map(good => [good.i, good.name]));
const r = (value: number, digits = 1) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
type Rows = Record<number, Record<string, number>>;
let cash: Rows = {}, byGood: Rows = {}, units: Rows = {};
let months: Record<number, unknown[]> = {};
const add = (table: Rows, market: number, key: string, amount: number) => {
  const row = (table[market] ??= {});
  row[key] = (row[key] ?? 0) + amount;
};
const townMarket = (burg: any) => burg?.market ?? 0;
const readers: Record<string, () => [string, number, number][]> = {
  market: () => getMarkets().map(m => [`m${m.i}`, m.i, m.marketTreasury?.balance ?? 0]),
  tradeCapital: () => getMarkets().map(m => [`t${m.i}`, m.i, (m.marketTreasury as any)?.tradeWorkingCapital ?? 0]),
  ruralHousehold: () => getMarkets().map(m => [`r${m.i}`, m.i, m.foodLedger?.ruralHouseholdWealth ?? 0]),
  urbanHousehold: () => (getBurgMarketLedgers() as any[]).map(l => [`u${l.burgId}`, townMarket(world.pack.burgs[l.burgId]), l.householdWealth ?? 0]),
  burg: () => world.pack.burgs.filter((b: any) => b?.i && !b.removed).map((b: any) => [`b${b.i}`, townMarket(b), b.treasury ?? 0])
};
const last = new Map<string, number>();
let monthly: Rows = {};
const settle = (kind: string, channel: string) => {
  for (const [key, market, now] of readers[kind]()) {
    const delta = now - (last.get(key) ?? 0);
    if (!delta) continue;
    add(cash, market, `${kind}|${channel}`, delta);
    if (kind === "market") add(monthly, market, channel, delta);
    last.set(key, now);
  }
};
for (const kind of Object.keys(readers)) settle(kind, "start");
cash = {};
addMoneyLedger({ post: (kind: string, channel: string) => kind in readers && settle(kind, channel) } as any);
setMarketGoodMoneyObserver(e => add(byGood, e.marketId, `${nameOf.get(e.goodId!) ?? "?"}|${e.channel}`, e.amount));
setGoodFlowObserver(f => add(units, f.marketId ?? 0, `${nameOf.get(f.goodId)}|${f.direction}:${f.category}`, f.units));
const round = (rows: Record<string, number> = {}, digits = 1) =>
  Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, r(v, digits)]).filter(([, v]) => v));
const holders = () => {
  const out: Rows = {};
  for (const [kind, read] of Object.entries(readers)) for (const [, market, now] of read()) add(out, market, kind, now);
  return out;
};
function people() {
  const column = getMarketCellColumn();
  const out: Rows = {};
  for (const cell of world.pack.cells.i) if (world.pack.cells.h[cell] >= 20) add(out, column[cell], "rural", world.pack.cells.pop[cell] * world.populationRate);
  for (const b of world.pack.burgs) if (b?.i && !b.removed) add(out, b.market, "town", b.population * world.populationRate * world.urbanization);
  return out;
}
const areaOf = (m: any) => getCellArea(world, world.pack.burgs[m.centerBurgId]?.cell)?.name;
const write = (row: unknown, first = false) => (first ? writeFileSync : appendFileSync)(output, `${JSON.stringify(row)}\n`);
const start = holders(), startPeople = people();
write({ header: true, file: input, settings: process.env.FMG_SETTINGS, markets: getMarkets().map(m => ({ i: m.i, area: areaOf(m), money: round(start[m.i]), people: round(startPeople[m.i], 0) })) }, true);
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  for (const market of getMarkets()) {
    const ledger = market.foodLedger as any;
    const eaten = ledger?.monthlyConsumption;
    const granary = Object.fromEntries(Object.entries(ledger?.stapleCropInventories ?? {}).map(([id, l]: any) => [nameOf.get(Number(id)), r(l.age0 + l.age1 + l.age2 + (l.age3 ?? 0), 0)]));
    (months[market.i] ??= []).push({ cash: round(monthly[market.i], 0), need: r(eaten?.urbanNeed), noMoney: r(eaten?.urbanBudgetGap), noStock: r(eaten?.urbanStockGap), granary, purse: r(market.marketTreasury?.balance ?? 0, 0), rice: r(market.goods[getGoods().find(g => g.name === "Rice")!.i]?.price ?? 0, 3) });
  }
  monthly = {};
  if (month % 12) continue;
  const now = holders(), live = people();
  write({
    year: month / 12,
    markets: getMarkets().map(m => ({
      i: m.i, area: areaOf(m), money: round(now[m.i]), people: round(live[m.i], 0), cash: round(cash[m.i]), byGood: round(byGood[m.i]), units: round(units[m.i]), months: months[m.i],
      towns: world.pack.burgs.filter((b: any) => b?.i && !b.removed && b.market === m.i).map((b: any) => ({ i: b.i, name: b.name, area: getCellArea(world, b.cell)?.name, people: r(b.population * world.populationRate * world.urbanization, 0), purse: r(last.get(`u${b.i}`) ?? 0, 0), treasury: r(b.treasury ?? 0, 0) })).sort((a: any, b: any) => b.people - a.people)
    }))
  });
  cash = {}; byGood = {}; units = {}; months = {};
}
process.exit(0);
