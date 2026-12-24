// Why a market buys grain abroad: one JSON row a month and market with what its farms offered, what it bought of them, what
// was left unsold, what came in from other markets and what went out, the granary against its targets, prices and purse.
// Lots are wains (465 kg). Peace, no caravan raids, normal weather. FMG_SETTINGS overrides market settings (JSON).
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getRuralHouseholdFoodStock } from "../../../src/extensions/economy/context/agriculture";
import { getMarketCellColumn } from "../../../src/extensions/economy/context/cellTables";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getFoodImportFlows } from "../../../src/extensions/economy/generators/foodImportNetwork";
import { FARMGATE_PRICE_SHARE } from "../../../src/extensions/economy/generators/foodProduction";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getCellArea } from "../../../src/generators/earthRegionPeople";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });
const world = getWorldContext() as any;
const r = (value: number, digits = 0) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
const nameOf = new Map(getGoods().map(good => [good.i, good.name]));
let bought = new Map<number, number>(), paid = new Map<number, number>(), sold = new Map<number, number>();
let flows = new Map<number, Record<string, number>>();
setMarketGoodMoneyObserver(e => {
  if (e.channel === "food.farmgate") { bought.set(e.marketId, (bought.get(e.marketId) ?? 0) + e.units); paid.set(e.marketId, (paid.get(e.marketId) ?? 0) - e.amount); }
  if (e.channel === "food.stapleSale") sold.set(e.marketId, (sold.get(e.marketId) ?? 0) + e.units);
});
const STAPLES = new Set(["Grain", "Rice", "Barley", "Wheat", "Millet", "Soybeans", "Buckwheat"]);
setGoodFlowObserver(f => {
  if (!STAPLES.has(nameOf.get(f.goodId)!)) return;
  const row = flows.get(f.marketId ?? 0) ?? {};
  const key = `${f.direction}:${f.category}`;
  row[key] = (row[key] ?? 0) + f.units;
  flows.set(f.marketId ?? 0, row);
});
// Money for imports: whose balance moved is the importer's and the supplier's.
let importMoney = new Map<number, number>();
const last = new Map<number, number>();
const sync = (record: boolean) => {
  for (const m of getMarkets()) {
    const now = m.marketTreasury?.balance ?? 0;
    if (record && now !== last.get(m.i)) importMoney.set(m.i, (importMoney.get(m.i) ?? 0) + now - (last.get(m.i) ?? 0));
    last.set(m.i, now);
  }
};
addMoneyLedger({ post: (kind: string, channel: string) => { if (kind === "market") sync(channel === "food.import"); } } as any);
sync(false);
const areaOf = (m: any) => getCellArea(world, world.pack.burgs[m.centerBurgId]?.cell)?.name;
writeFileSync(output, `${JSON.stringify({ header: true, file: input, settings: process.env.FMG_SETTINGS, priceShare: FARMGATE_PRICE_SHARE })}\n`);
for (let month = 1; month <= Number(length); month++) {
  const at = host.simulation.currentMonth as number;
  bought = new Map(); paid = new Map(); sold = new Map(); flows = new Map(); importMoney = new Map();
  await advanceWorld(host, { months: 1 });
  const column = getMarketCellColumn();
  const larder = getRuralHouseholdFoodStock();
  const larders = new Map<number, number>();
  for (const cell of world.pack.cells.i) if (world.pack.cells.h[cell] >= 20) larders.set(column[cell], (larders.get(column[cell]) ?? 0) + (larder[cell] ?? 0));
  for (const m of getMarkets()) {
    const l = m.foodLedger as any;
    const c = l.monthlyConsumption ?? {};
    appendFileSync(output, `${JSON.stringify({
      month, at, market: m.i, area: areaOf(m), offered: r(l.offeredIntakeByMonth?.[at - 1]), bought: r(bought.get(m.i) ?? 0), paid: r(paid.get(m.i) ?? 0),
      unsold: r(l.unsoldHarvest), lordStore: r(l.landTaxStore), larders: r(larders.get(m.i) ?? 0),
      importNeed: r(l.importNeed), importTarget: r(l.targetStock), exportable: r(l.exportable), exportReserve: r(l.exportReserve), brewingReserve: r(l.brewingReserve),
      importMoney: r(importMoney.get(m.i) ?? 0), stock: r(l.foodStockAge0 + l.foodStockAge1 + l.foodStockAge2 + (l.foodStockAge3 ?? 0)), overflow: r(l.storageOverflow),
      townNeed: r(c.urbanNeed), noMoney: r(c.urbanBudgetGap), noStock: r(c.urbanStockGap), ruralFromMarket: r(c.ruralFromMarket), brewing: r((l.brewingGrainDemand ?? 0) / 12),
      price: m.goods[getGoods().find(g => g.tags.includes("stapleFood"))!.i]?.price, purse: r(m.marketTreasury?.balance ?? 0),
      flows: Object.fromEntries(Object.entries(flows.get(m.i) ?? {}).map(([k, v]) => [k, r(v)])),
      imports: getFoodImportFlows().filter(f => f.toMarketId === m.i).map(f => ({ from: f.fromMarketId, crop: nameOf.get(f.goodId), lots: r(f.volume), days: r(f.travelDays, 1) }))
    })}\n`);
  }
}
process.exit(0);
