// japan-staples-20261223/probe.mts with, each month, who holds the money and every good's median price and stock
// (docs/analytics/farm-start-purse-20261224.md).
// One JSON row a month: for the whole map ("all") and without Hokkaido ("main", latitude up to 41.4 N) the people,
// field area, the month's harvest by crop (kg, net of seed, counted as FoodProduction.generateLedger does), the field
// labour; for the whole map the ledger's own harvest (a cross-check), food needs and gaps, stocks, prices, goods value
// added, service income, feed and herds. Peace (FMG_CONFLICT_AUTONOMY), no caravan raids, normal weather.
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import * as A from "../../../src/extensions/economy/context/agriculture";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/context/cellTables";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMonthlyWorkDaysPerAdult } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { getBurgEmploymentComposition } from "../../../src/extensions/economy/generators/burgEmploymentComposition";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { DevelopmentPotential } from "../../../src/extensions/economy/generators/developmentPotential";
import { FARMGATE_PRICE_SHARE } from "../../../src/extensions/economy/generators/foodProduction";
import { getStapleFoodGood } from "../../../src/extensions/economy/generators/stapleFood";
import { getRuralImputedRent, getServiceIncome, type PurseFlowRow } from "../../../src/extensions/economy/generators/gdpAccounts";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { isGoodEnabled } from "../../../src/extensions/economy/generators/goods-generator";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getCropHarvestWeight, getCurrentCropMix } from "../../../src/extensions/economy/generators/production-utils";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const LOT_KG = 200 / 0.43;
const MAIN_ISLANDS_MAX_LATITUDE = 41.4;
const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

// The crop calendar's work-days are not stored: keep the last ones the yearly farm plan made.
let cropDays: Float32Array | undefined;
const module = DevelopmentPotential as any;
const store = module.storeAgriculture;
module.storeAgriculture = function (world: unknown, plan: any, ...rest: unknown[]) {
  cropDays = plan.cropLaborDaysByMonth.slice();
  return store.call(this, world, plan, ...rest);
};

const world = getWorldContext() as any;
const cells = world.pack.cells;
const goods = getGoods();
const nameOf = new Map(goods.map(good => [good.i, good.name]));
const latitude = (y: number) => world.mapCoordinates.latN - (y / world.graphHeight) * world.mapCoordinates.latT;
const isMain = (cell: number) => latitude(cells.p[cell][1]) <= MAIN_ISLANDS_MAX_LATITUDE;
const priceOf = (good: number, market?: number) => {
  const price = getMarkets().find(m => m.i === market)?.goods?.[good]?.price;
  return price && price > 0 ? price : (goods.find(g => g.i === good)?.value ?? 0);
};
const r = (value: number, digits = 1) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
const table = (row: Record<string, number>, digits = 1) =>
  Object.fromEntries(Object.entries(row).filter(([, v]) => v).map(([k, v]) => [k, r(v, digits)]));

const SOURCES = new Set(["ruralHarvest", "ruralCraft", "clearanceSupply", "mineSupply", "smelterSupply", "burgCraft", "forestGlass", "forestTar", "hearthAsh", "vesselSalvage"]);
const INTERMEDIATE = new Set(["recipeInput", "smelting", "livestockFeed"]);
let valueAdded: Record<string, number> = {};
let sake = 0;
setGoodFlowObserver(flow => {
  if (!(flow.units > 0)) return;
  const made = flow.direction === "source" && SOURCES.has(flow.category);
  const used = flow.direction !== "source" && INTERMEDIATE.has(flow.category);
  if (!made && !used) return;
  valueAdded[flow.category] =
    (valueAdded[flow.category] ?? 0) + (made ? 1 : -1) * flow.units * priceOf(flow.goodId, flow.marketId);
  if (flow.category === "recipeInput" && nameOf.get(flow.goodId) === "Rice") sake += flow.units * LOT_KG;
});
const total = (values: Iterable<number>) => [...values].reduce((a, b) => a + (b || 0), 0);
function moneyAndGoods() {
  const states = world.pack.states.filter((s: any) => s?.i && !s.removed);
  const burgs = world.pack.burgs.filter((b: any) => b?.i && !b.removed);
  const holders = table({
    states: total(states.map((s: any) => s.treasury + (s.householdPurse ?? 0) + total(Object.values(s.departmentBalances ?? {}) as number[]))),
    townTreasuries: total(burgs.map((b: any) => b.treasury)), townHouses: total(burgs.map((b: any) => getHouseholdWealth(b.i))),
    country: total(getMarkets().map(m => m.foodLedger?.ruralHouseholdWealth ?? 0)),
    markets: total(getMarkets().map(m => m.marketTreasury?.balance ?? 0)),
    tradeCapital: total(getMarkets().map(m => (m.marketTreasury as any)?.tradeWorkingCapital ?? 0)),
    lords: total(Object.values(getLordPurses()))
  });
  const allGoods: Record<string, [number, number]> = {};
  for (const good of goods) {
    const rows = getMarkets().map(m => m.goods[good.i]).filter(g => g?.price > 0);
    if (rows.length) allGoods[good.name] = [r(rows.map(g => g.price).sort((a, b) => a - b)[rows.length >> 1], 4), r(total(rows.map(g => g.stock ?? 0)))];
  }
  return { holders, allGoods };
}
const recorder = createMoneyFlowRecorder(() => host.world);
setTickStepObserver(recorder.observer);

function region(include: (cell: number) => boolean, month: number) {
  const crops = goods.filter(good => good.crop && isGoodEnabled(good));
  const [potential, cultivable, field, coverage] = [A.getFoodPotential(), A.getCultivableArea(), A.getCultivatedArea(), A.getCropLaborCoverage()];
  const shortage = A.getSeasonalLaborShortage();
  const rate = world.populationRate;
  let rural = 0, adults = 0, fieldHa = 0, noRiceHa = 0, annualKg = 0, stock = 0, farmAdults = 0, migratable = 0, days = 0, daysOffered = 0, daysShort = 0;
  const harvestKg: Record<string, number> = {};
  const annualByCrop: Record<string, number> = {};
  for (const cell of cells.i) {
    if (cells.h[cell] < 20 || !include(cell)) continue;
    const cellAdults = (Math.max(0, cells.maleAdults?.[cell] ?? 0) + Math.max(0, cells.femaleAdults?.[cell] ?? 0)) * rate;
    rural += cells.pop[cell] * rate;
    adults += cellAdults;
    stock += (A.getRuralHouseholdFoodStock()[cell] ?? 0) * LOT_KG;
    farmAdults += (A.getFarmLaborRequired()[cell] ?? 0) * rate;
    migratable += (A.getMigratableAdults()[cell] ?? 0) * rate;
    if (!(field[cell] > 0)) continue;
    fieldHa += field[cell];
    if (cropDays) {
      days += cropDays[cell * 12 + month - 1];
      daysOffered += cellAdults * getMonthlyWorkDaysPerAdult(cropDays, cell * 12)[month - 1];
      daysShort += shortage[cell * 12 + month - 1] ?? 0;
    }
    const kg = potential[cell] * Math.min(1, field[cell] / cultivable[cell]) * Math.min(1, coverage[cell] ?? 1) * LOT_KG;
    annualKg += kg;
    let rice = false;
    for (const entry of getCurrentCropMix(world, cell, crops)) {
      const name = entry.good.name;
      rice ||= name === "Rice";
      annualByCrop[name] = (annualByCrop[name] ?? 0) + kg * entry.share;
      harvestKg[name] = (harvestKg[name] ?? 0) + kg * entry.share * (getCropHarvestWeight(entry.good, cell, month, entry.irrigated) ?? 0);
    }
    if (!rice) noRiceHa += field[cell];
  }
  const towns = world.pack.burgs.filter((b: any) => b?.i && !b.removed && include(b.cell));
  const people = towns.map((b: any) => b.population * rate * world.urbanization);
  return {
    rural: r(rural), adults: r(adults), town: r(people.reduce((a: number, b: number) => a + b, 0)),
    towns: towns.length, townOver10k: r(people.filter((p: number) => p >= 10000).reduce((a: number, b: number) => a + b, 0)),
    largestTown: r(Math.max(0, ...people)), fieldHa: r(fieldHa), noRiceHa: r(noRiceHa), planKg: r(annualKg),
    planByCrop: table(annualByCrop), harvestKg: table(harvestKg), larderKg: r(stock), farmAdults: r(farmAdults),
    migratable: r(migratable), days: r(days), daysOffered: r(daysOffered), daysShort: r(daysShort)
  };
}

function snapshot(month: number, at: number) {
  const staple = getStapleFoodGood()!;
  const food: Record<string, number> = {};
  const add = (key: string, value = 0) => (food[key] = (food[key] ?? 0) + value);
  const prices: Record<string, number[]> = {};
  let stapleValue = 0, ruralStapleValue = 0;
  for (const market of getMarkets()) {
    const ledger = market.foodLedger as any;
    const eaten = ledger?.monthlyConsumption;
    for (const key of ["ruralNeed", "ruralSupplied", "ruralFromHousehold", "ruralFromMarket", "urbanNeed", "urbanSupplied", "urbanBudgetGap", "urbanStockGap"]) add(key, eaten?.[key]);
    // What the granary's own yearly record of the fields says for this month.
    add("ledgerFieldHarvest", ledger?.harvestByMonth?.[at - 1]);
    for (const [good, lots] of Object.entries(ledger?.stapleCropInventories ?? {}) as any) add(`granary${nameOf.get(Number(good))}`, lots.age0 + lots.age1 + lots.age2 + (lots.age3 ?? 0));
    if (eaten) {
      const price = priceOf(staple.i, market.i);
      const ruralValue = (eaten.ruralFromHousehold * FARMGATE_PRICE_SHARE + eaten.ruralSupplied - eaten.ruralFromHousehold) * price;
      ruralStapleValue += ruralValue;
      stapleValue += ruralValue + (eaten.urbanSupplied + eaten.lodgerSupplied) * price;
    }
    for (const name of [staple.name, "Rice", "Barley", "Wheat", "Millet", "Soybeans", "Beer", "Salt", "Firewood", "Fish"]) {
      const good = goods.find(g => g.name === name);
      if (good) (prices[name] ??= []).push(r(market.goods[good.i]?.price ?? 0, 4));
    }
  }
  const flows = month ? (recorder.flush() as unknown as PurseFlowRow[]) : [];
  const herds: Record<string, number> = {};
  for (const [key, c] of Object.entries(getOrCreateFaunaStockTable() ?? {}) as any) {
    const name = key.slice(key.indexOf(":") + 1);
    herds[name] = (herds[name] ?? 0) + c.young + c.breeding + c.old;
  }
  let feedNeeded = 0, feedEaten = 0;
  for (const row of Object.values(getOrCreateLivestockFeedTable() ?? {}) as any[]) {
    const last = (row.samples ?? []).at(-1);
    feedNeeded += last?.requiredKg ?? 0;
    feedEaten += last?.fedKg ?? 0;
  }
  const work: Record<string, number> = {};
  for (const burg of world.pack.burgs as any[]) {
    const jobs = burg?.i && !burg.removed ? (getBurgEmploymentComposition(burg.i) as any) : undefined;
    for (const key of ["adults", "administration", "mining", "smelting", "quarrying", "construction", "trade", "strategicIndustry", "craft", "serviceDemand", "residual"]) if (jobs) work[key] = (work[key] ?? 0) + (jobs[key] ?? 0) * world.populationRate * world.urbanization;
  }
  const sum = (column: ArrayLike<number>) => Array.from(column).reduce((a, b) => a + b, 0);
  return {
    month, at, ...moneyAndGoods(), all: region(() => true, at), main: region(isMain, at),
    foodLots: table(food, 2), prices, stapleGood: staple.name, stapleValue: r(stapleValue), valueAdded: table(valueAdded), sakeRiceKg: r(sake),
    services: r(getServiceIncome(flows) + getRuralImputedRent(ruralStapleValue)), money: table(recorder.totals() as any),
    herds: table(herds), feedNeeded: r(feedNeeded), feedEaten: r(feedEaten), townWork: table(work),
    ruralWork: table({ husbandry: sum(A.getHusbandryWorkers()), husbandryNeeded: sum(A.getHusbandryRequiredWorkers()), fishing: sum(A.getFishingWorkers()), hunting: sum(A.getHuntingWorkers()), textile: sum(A.getHouseholdTextileWorkers()) })
  };
}

const monthNow = () => host.simulation.currentMonth as number;
writeFileSync(output, `${JSON.stringify({ header: true, file: input, values: Object.fromEntries(goods.map(g => [g.name, g.value])), ...snapshot(0, monthNow()) })}\n`);
for (let month = 1; month <= Number(length); month++) {
  valueAdded = {};
  sake = 0;
  const at = monthNow();
  await advanceWorld(host, { months: 1 });
  appendFileSync(output, `${JSON.stringify(snapshot(month, at))}\n`);
}
process.exit(0);
