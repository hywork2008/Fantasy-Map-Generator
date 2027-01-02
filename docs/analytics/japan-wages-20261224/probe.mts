// Town wages, grain prices and town purses on a Japanese map (docs/plan/wages-rice-price-japan.md): one JSON row a year.
// markets: mean Grain and Rice price, the town wage a day in kg of rice, and the mean craft wage index paid (the wage
// bill over the crafts' work at the town wage). towns: each town's people, purse, treasury, and the year's household
// cash by channel. crafts: lots made, work (labour points) and the wage bill's share of value, by good.
// Peace (FMG_CONFLICT_AUTONOMY), no caravan raids, normal weather. Trials without a new map: FMG_SETTINGS (market
// settings, JSON) and FMG_VALUES (good values by name, JSON).
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getHouseholdWealth, setHouseholdWealthFlowObserver } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { setManufactureCapObserver } from "../../../src/extensions/economy/generators/production/productionObservers";
import { getSubsistenceWage, getWageSubsistenceMultiple } from "../../../src/extensions/economy/generators/subsistenceWage";
import { getCellArea } from "../../../src/generators/earthRegionPeople";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const LOT_KG = 200 / 0.43;
const WORK_DAYS = 250;
const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });
const values = JSON.parse(process.env.FMG_VALUES ?? "{}") as Record<string, number>;
for (const good of getGoods()) if (values[good.name]) good.value = values[good.name];

const world = getWorldContext() as any;
const goods = getGoods();
const nameOf = new Map(goods.map(good => [good.i, good.name]));
const idOf = new Map(goods.map(good => [good.name, good.i]));
const r = (value: number, digits = 1) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;

let channel = "";
let cash: Record<number, Record<string, number>> = {};
let allCash: Record<string, Record<string, number>> = {};
addMoneyLedger({
  post(kind: string, label: string, delta: number) {
    if (kind === "urbanHousehold") channel = label;
    const row = (allCash[kind] ??= {});
    row[label] = (row[label] ?? 0) + delta;
  }
} as any);
setHouseholdWealthFlowObserver((burg, amount) => {
  const row = (cash[burg] ??= {});
  row[channel] = (row[channel] ?? 0) + amount;
});
let crafts: Record<string, { lots: number; work: number; atTownWage: number; tries: number; noFunds: number }> = {};
const wageOf = (market: number) => getSubsistenceWage(getMarkets().find(m => m.i === market));
setManufactureCapObserver(event => {
  const row = (crafts[nameOf.get(event.goodId)!] ??= { lots: 0, work: 0, atTownWage: 0, tries: 0, noFunds: 0 });
  row.tries++;
  if (event.reason && String(event.reason).includes("und")) row.noFunds++;
  if (!(event.made > 0)) return;
  row.lots += event.made;
  row.work += event.made * event.laborPerLot;
  row.atTownWage += event.made * event.laborPerLot * wageOf(event.marketId);
});

type Sums = { grain: number; rice: number; wageKg: number; need: number; paidFor: number; noMoney: number; noStock: number };
let markets: Record<number, Sums> = {};
writeFileSync(output, `${JSON.stringify({ header: true, file: input, settings: process.env.FMG_SETTINGS, values, multiple: getWageSubsistenceMultiple() })}\n`);
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  for (const market of getMarkets()) {
    const row = (markets[market.i] ??= { grain: 0, rice: 0, wageKg: 0, need: 0, paidFor: 0, noMoney: 0, noStock: 0 });
    const rice = market.goods[idOf.get("Rice")!]?.price ?? 0;
    row.grain += (market.goods[idOf.get("Grain")!]?.price ?? 0) / 12;
    row.rice += rice / 12;
    row.wageKg += (((getSubsistenceWage(market) / 1000) * 12) / WORK_DAYS / rice) * LOT_KG / 12;
    const eaten = market.foodLedger?.monthlyConsumption as any;
    row.need += eaten?.urbanNeed ?? 0;
    row.paidFor += eaten?.urbanSupplied ?? 0;
    row.noMoney += eaten?.urbanBudgetGap ?? 0;
    row.noStock += eaten?.urbanStockGap ?? 0;
  }
  if (month % 12) continue;
  const towns = world.pack.burgs
    .filter((burg: any) => burg?.i && !burg.removed)
    .map((burg: any) => ({
      i: burg.i, name: burg.name, area: getCellArea(world, burg.cell)?.name, market: burg.market,
      people: r(burg.population * world.populationRate * world.urbanization), purse: r(getHouseholdWealth(burg.i)), treasury: r(burg.treasury),
      cash: Object.fromEntries(Object.entries(cash[burg.i] ?? {}).map(([k, v]) => [k, r(v)]))
    }));
  const row = {
    year: month / 12,
    markets: getMarkets().map(market => ({ i: market.i, center: market.centerBurgId, ...Object.fromEntries(Object.entries(markets[market.i]).map(([k, v]) => [k, r(v, 3)])), purse: r(market.marketTreasury?.balance ?? 0), rural: r((market.foodLedger as any)?.ruralHouseholdWealth ?? 0) })),
    towns,
    crafts: Object.fromEntries(Object.entries(crafts).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([key, x]) => [key, r(x, 2)]))])),
    allCash: Object.fromEntries(Object.entries(allCash).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([key, x]) => [key, r(x)]))]))
  };
  appendFileSync(output, `${JSON.stringify(row)}\n`);
  cash = {}; allCash = {}; crafts = {}; markets = {};
}
process.exit(0);
