/**
 * Livestock values probe (docs/plan/livestock-values-1300.md §5): household-basket-20261116/basket.mts plus,
 * every 6 months, the herds by species and the livestock price-to-value ratios. LIVESTOCK_VALUES=legacy puts
 * the former livestock values back after loading, for the baseline.
 *
 */
/**
 * Household basket probe (docs/plan/household-basket-scale.md §4 steps 1–2): gdp.mts of wage-cost-20261116 plus
 * every consumption-side flow (direction not "source", any category but intermediates) by category and good, in
 * units and value at its market's price, each month.
 *
 * GDP and wage-multiple probe (docs/plan/per-capita-income-scale.md §5.1, §6 steps 3–4). Every month:
 * - goods value added: every production flow (source categories) less every intermediate use (recipe input,
 *   smelting, livestock feed), each at its market's current price;
 * - staple food: what the food ledger supplied to rural, town and lodger mouths at the local retail price
 *   (rural food from the household's own store at the farmgate share);
 * - services: money paid into town households and characters by the state and nobility steps (the old
 *   definition); serviceIncome and ruralRent: the stockless payments and the farm houses' imputed rent
 *   (docs/plan/rent-and-services-1300.md §3, §4, gdpAccounts.ts);
 * plus money holders, and every 6 months the price medians and craft output by good.
 *
 *   FMG_SETTINGS='{"wageSubsistenceMultiple":8}' npx tsx docs/analytics/wage-cost-20261116/gdp.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import { setTickStepObserver } from "../../../src/generators/tickProfiler";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import { getStapleFoodGood, FARMGATE_PRICE_SHARE } from "../../../src/extensions/economy/generators/foodProduction";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getStateFiscalReportState } from "../../../src/extensions/economy/state/stateFiscalReportStore";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/context/industry";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/context/cellTables";
import { getHusbandryRequiredWorkers, getHusbandryWorkers } from "../../../src/extensions/economy/context/agriculture";
import * as husbandryModel from "../../../src/extensions/economy/generators/husbandry";
import { LIVESTOCK_1300_VALUE_CHANGES } from "../../../src/extensions/economy/generators/goods-generator";
import { getRuralImputedRent, getServiceIncome, type PurseFlowRow } from "../../../src/extensions/economy/generators/gdpAccounts";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
import { scaleMoney } from "../money-1300-20261121/scaleMoney.mts";
import { moveStartTreasury } from "../state-reserve-annual-20261121/startTreasury.mts";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
const host = createNodeSimulationHost();
const run = openCheckpoint<{ snaps: unknown[]; craft: Record<string, number> }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const settings = JSON.parse(process.env.FMG_SETTINGS ?? "{}");
setMarketSettings(settings);
// Money-stock trial (docs/analytics/money-1300-20261121.md §5): FMG_MONEY_SCALE multiplies every holder's coin once.
if (process.env.FMG_MONEY_SCALE) scaleMoney(Number(process.env.FMG_MONEY_SCALE));
// Start-treasury trial (docs/analytics/state-reserve-annual-20261121.md): FMG_START_TREASURY_SHARE keeps that share.
if (process.env.FMG_START_TREASURY_SHARE) console.log("moved", moveStartTreasury(Number(process.env.FMG_START_TREASURY_SHARE)));
if (process.env.LIVESTOCK_VALUES === "legacy")
  for (const g of getGoods()) {
    const change = LIVESTOCK_1300_VALUE_CHANGES[g.name];
    if (change && g.value === change[1]) g.value = change[0];
  }
const world = getWorldContext();
const { pack } = world;
const SOURCES = new Set(["ruralHarvest", "ruralCraft", "clearanceSupply", "mineSupply", "smelterSupply", "burgCraft", "forestGlass", "forestTar", "hearthAsh", "vesselSalvage"]);
const INTERMEDIATE = new Set(["recipeInput", "smelting", "livestockFeed"]);
const marketById = new Map(getMarkets().filter(Boolean).map(m => [m.i, m]));
const goodById = new Map(getGoods().map(g => [g.i, g]));
const priceOf = (goodId: number, marketId?: number) => {
  const m = marketId != null ? marketById.get(marketId) : undefined;
  const p = m?.goods?.[goodId]?.price;
  return p && p > 0 ? p : goodById.get(goodId)?.value ?? 0;
};
let produced = 0, used = 0;
let craft: Record<string, number> = run.state?.craft ?? {};
let byGood: Record<string, number> = {};
// Dye units by flow (docs/plan/dyes-lead-pewter-1300.md §9): byGood drops values of 100 or less a month.
let dyeUnits: Record<string, number> = {};
let used2: Record<string, [number, number]> = {};
let ruralIn: Record<string, [number, number]> = {};
let stapleImports: Record<string, [number, number]> = {};
// Mineral supply (docs/analytics/iron-deposits-20261129): units of the ore, ingots and charcoal moved each month, by
// category and good. "+" source (mined, smelted, burned), "-" used (smelting, recipes).
const MINERAL_TRACKED = new Set(["Iron Ore", "Iron Ingot", "Charcoal", "Silver Ore", "Silver Ingot", "Gold Ore", "Gold Ingot", "Copper Ore", "Copper Ingot", "Coal"]);
const MINERAL_CATEGORIES = new Set(["mineSupply", "smelterSupply", "burgCraft", "ruralCraft", "smelting", "recipeInput"]);
let stapleExports: Record<string, [number, number]> = {};
let supplyUnits: Record<string, number> = {};
let transferUnits: Record<string, number> = {};
// Stock audit for the cauldrons (docs/analytics/cauldron-trace-20261129): every flow and the market stock, each month.
let cauldronBalance: Record<string, number> = {};
let cauldronStartStock = 0;
const cauldronStock = (): number => {
  const good = getGoods().find(g => g.name === "Cauldrons");
  return good ? getMarkets().filter(Boolean).reduce((t, m) => t + (m.goods[good.i]?.stock ?? 0), 0) : 0;
};
// Wool by market (docs/analytics/wool-markets-20261119.md): every flow of wool, wool cloth and blankets.
const WOOL_TRACKED = new Set(["Wool", "Wool Cloth", "Wool Blankets"]);
let woolFlows: Record<number, Record<string, number>> = {};
// Tar and its uses (docs/plan/forest-tar-kilns.md T3): every flow of these goods by direction and category, in units.
const TAR_TRACKED = new Set(["Tar", "Ropes", "Charcoal", "Resin"]);
let tarFlows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  if (!(flow.units > 0)) return;
  const tarName = goodById.get(flow.goodId)?.name;
  if (tarName && TAR_TRACKED.has(tarName)) {
    const key = `${flow.direction === "source" ? "+" : flow.direction === "sink" ? "-" : "~"}${flow.category}:${tarName}`;
    tarFlows[key] = (tarFlows[key] ?? 0) + flow.units;
  }
  const trackedName = goodById.get(flow.goodId)?.name;
  if (trackedName && WOOL_TRACKED.has(trackedName) && flow.marketId != null) {
    const row = (woolFlows[flow.marketId] ??= {});
    const key = `${flow.direction === "source" ? "+" : "-"}${flow.category}:${trackedName}`;
    row[key] = (row[key] ?? 0) + flow.units;
  }
  // Transfers (docs/analytics/cauldron-trace-20261129): where the iron goods move between burgs and markets, by category.
  const ironwareName = goodById.get(flow.goodId)?.name;
  if (ironwareName === "Cauldrons") {
    const sign = flow.direction === "source" ? "+" : flow.direction === "sink" ? "-" : "~";
    const key = `${sign}${flow.category}`;
    cauldronBalance[key] = (cauldronBalance[key] ?? 0) + flow.units;
  }
  if (flow.direction === "transfer" && ironwareName && ["Cauldrons", "Nails", "Horseshoes"].includes(ironwareName)) {
    const key = `${ironwareName}:${flow.category}`;
    transferUnits[key] = (transferUnits[key] ?? 0) + flow.units;
  }
  const mineralName = goodById.get(flow.goodId)?.name;
  if (mineralName && MINERAL_TRACKED.has(mineralName) && MINERAL_CATEGORIES.has(flow.category)) {
    const key = `${flow.direction === "source" ? "+" : "-"}${flow.category}:${mineralName}`;
    supplyUnits[key] = (supplyUnits[key] ?? 0) + flow.units;
  }
  // Staple exports (docs/analytics/wool-port-fix-20261130): wool, hides, tallow and wax sold off the map, good -> [units, value].
  if (flow.direction === "sink" && flow.category === "stapleExport") {
    const name = goodById.get(flow.goodId)?.name ?? String(flow.goodId);
    const row = (stapleExports[name] ??= [0, 0]);
    row[0] += flow.units;
    row[1] += flow.units * priceOf(flow.goodId, flow.marketId);
  }
  if (flow.direction === "source" && flow.category === "stapleImport") {
    const name = goodById.get(flow.goodId)?.name ?? String(flow.goodId);
    const row = (stapleImports[name] ??= [0, 0]);
    row[0] += flow.units;
    row[1] += flow.units * priceOf(flow.goodId, flow.marketId);
  }
  {
    const g = goodById.get(flow.goodId);
    if (g && ["Woad", "Madder", "Kermes"].includes(g.name)) {
      const key = `${flow.direction}:${flow.category}:${g.name}`;
      dyeUnits[key] = (dyeUnits[key] ?? 0) + flow.units;
    }
  }
  if (flow.direction === "source" && SOURCES.has(flow.category)) {
    const value = flow.units * priceOf(flow.goodId, flow.marketId);
    produced += value;
    const key = `${flow.category}:${goodById.get(flow.goodId)?.name ?? flow.goodId}`;
    byGood[key] = (byGood[key] ?? 0) + value;
    if (flow.category === "ruralHarvest") {
      const row = (ruralIn[goodById.get(flow.goodId)?.name ?? String(flow.goodId)] ??= [0, 0]);
      row[0] += flow.units;
      row[1] += value;
    }
    if (flow.category === "burgCraft") {
      const n = goodById.get(flow.goodId)?.name ?? String(flow.goodId);
      craft[n] = (craft[n] ?? 0) + flow.units;
    }
  }
  if (flow.direction !== "source" && !INTERMEDIATE.has(flow.category)) {
    const key = `${flow.category}:${goodById.get(flow.goodId)?.name ?? flow.goodId}`;
    const row = (used2[key] ??= [0, 0]);
    row[0] += flow.units;
    row[1] += flow.units * priceOf(flow.goodId, flow.marketId);
  }
  if (flow.direction !== "source" && INTERMEDIATE.has(flow.category)) {
    const value = flow.units * priceOf(flow.goodId, flow.marketId);
    used += value;
    const key = `${flow.category}:${goodById.get(flow.goodId)?.name ?? flow.goodId}`;
    byGood[key] = (byGood[key] ?? 0) - value;
  }
});
/**
 * The mines this month (docs/analytics/iron-deposits-20261129): states, deposits by primary commodity with how many
 * are discovered and exhausted, richness totals (all and discovered), and the active operations with their workers.
 */
function mineralSnapshot() {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const states = ((pack.states ?? []) as { i?: number; removed?: boolean }[]).filter(s => s?.i && !s.removed).length;
  const deposits = getMineralDeposits();
  const depositsById = new Map(deposits.map(d => [d.i, d]));
  const byPrimary: Record<string, { n: number; discovered: number; exhausted: number; richness: number; discoveredRichness: number }> = {};
  for (const d of deposits) {
    const row = (byPrimary[d.primaryCommodity] ??= { n: 0, discovered: 0, exhausted: 0, richness: 0, discoveredRichness: 0 });
    row.n++;
    row.richness += d.richness;
    if (d.discovered) {
      row.discovered++;
      row.discoveredRichness += d.richness;
    }
    if (d.exhausted) row.exhausted++;
  }
  for (const row of Object.values(byPrimary)) {
    row.richness = r1(row.richness);
    row.discoveredRichness = r1(row.discoveredRichness);
  }
  const operations: Record<string, { active: number; workers: number; technology: number }> = {};
  for (const op of getMineOperations()) {
    if (!op.active) continue;
    const primary = depositsById.get(op.depositId)?.primaryCommodity ?? "unknown";
    const row = (operations[primary] ??= { active: 0, workers: 0, technology: 0 });
    row.active++;
    row.workers += op.workers ?? 0;
    row.technology += op.technology ?? 0;
  }
  for (const row of Object.values(operations)) {
    row.workers = r1(row.workers);
    row.technology = Math.round(row.technology / Math.max(1, row.active) * 100) / 100;
  }
  return { states, deposits: byPrimary, operations };
}
const recorder = createMoneyFlowRecorder(() => host.world);
setTickStepObserver(recorder.observer);
const staple = getStapleFoodGood()!;
function stapleValue(ruralOnly = false) {
  let v = 0;
  for (const m of marketById.values()) {
    const c = m.foodLedger?.monthlyConsumption;
    if (!c) continue;
    const p = priceOf(staple.i, m.i);
    const rural = c.ruralFromHousehold * FARMGATE_PRICE_SHARE + (c.ruralSupplied - c.ruralFromHousehold);
    v += (ruralOnly ? rural : rural + c.urbanSupplied + c.lodgerSupplied) * p;
  }
  return v;
}
/** Sums every numeric field of a per-market ledger (one level of nesting) across markets, valued where a good id is known. */
function ledgers() {
  const fp: Record<string, Record<string, number>> = {};
  const tx: Record<string, Record<string, number>> = {};
  const add = (into: Record<string, Record<string, number>>, key: string, row: Record<string, unknown>, price: number) => {
    const out = (into[key] ??= {});
    for (const [k, v] of Object.entries(row)) if (typeof v === "number" && Number.isFinite(v)) out[k] = (out[k] ?? 0) + v;
    out.valueOfHouseholdUse = (out.valueOfHouseholdUse ?? 0) + (((row.householdConsumption as number) ?? 0) + ((row.localHouseholdConsumptionThisCycle as number) ?? 0)) * price;
  };
  const byName = new Map(getGoods().map(g => [g.name, g.i]));
  for (const m of marketById.values()) {
    for (const [name, row] of Object.entries(m.foodProcessingLedger ?? {})) if (row) add(fp, name, row as never, priceOf(byName.get(name) ?? -1, m.i));
    if (m.textileLedger) add(tx, "Garments", m.textileLedger as never, priceOf(byName.get("Garments") ?? -1, m.i));
    if (m.blanketLedger) add(tx, "Wool Blankets", m.blanketLedger as never, priceOf(byName.get("Wool Blankets") ?? -1, m.i));
  }
  return { fp, tx };
}
function heads() {
  let rural = 0, urban = 0;
  for (const i of pack.cells.i) rural += pack.cells.pop[i] ?? 0;
  for (const b of pack.burgs ?? []) if (b?.i && !b.removed) urban += b.population ?? 0;
  return (rural + urban) * ((globalThis as any).populationRate ?? 1000);
}
function medians() {
  const out: Record<string, number> = {};
  const ms = [...marketById.values()];
  for (const g of getGoods()) {
    const ps = ms.map(m => m.goods?.[g.i]?.price ?? 0).filter(p => p > 0).sort((a, b) => a - b);
    if (ps.length) out[g.name] = ps[Math.floor(ps.length / 2)];
  }
  return out;
}
// Reports already in the loaded world (a resumed run's) were counted before the checkpoint.
let fiscalReportsSeen = getStateFiscalReportState().reports.length;
const snaps: unknown[] = run.state?.snaps ?? [];
for (let month = run.nextMonth; month <= months; month++) {
  produced = 0; used = 0; byGood = {}; dyeUnits = {}; used2 = {}; ruralIn = {}; woolFlows = {}; stapleImports = {}; stapleExports = {}; supplyUnits = {}; transferUnits = {}; tarFlows = {};
  cauldronBalance = {}; cauldronStartStock = cauldronStock();
  await advanceWorld(host, { months: 1 });
  const flows = recorder.flush();
  let services = 0, hhIn = 0;
  // Rural and urban household cash by step: what comes in and goes out of the purses this month.
  const householdFlows: Record<string, { rural: number; urban: number }> = {};
  for (const f of flows as Record<string, number | string>[]) {
    const step = String(f.step);
    const rural = Number(f.ruralHouseholds ?? 0), urban = Number(f.urbanHouseholds ?? 0);
    if (rural || urban) {
      const row = (householdFlows[step] ??= { rural: 0, urban: 0 });
      row.rural += rural;
      row.urban += urban;
    }
    const inflow = Math.max(0, Number(f.urbanHouseholds ?? 0)) + Math.max(0, Number(f.characters ?? 0));
    if (step.startsWith("taxes:") || step.startsWith("nobility:")) services += inflow;
    hhIn += Math.max(0, Number(f.urbanHouseholds ?? 0)) + Math.max(0, Number(f.ruralHouseholds ?? 0));
  }
  // State fiscal reports added since the last snapshot: income by kind and public spending.
  const fiscalReports = getStateFiscalReportState().reports;
  const stateIncome: Record<string, number> = {};
  let publicSpending = 0;
  for (const report of fiscalReports.slice(fiscalReportsSeen)) {
    for (const [kind, value] of Object.entries(report.income)) stateIncome[kind] = (stateIncome[kind] ?? 0) + (value || 0);
    publicSpending += (report.expenses as Record<string, number>).publicSpending || 0;
  }
  fiscalReportsSeen = fiscalReports.length;
  // Towns with an empty treasury, and the towns' staple: need, supplied, paid, budget and stock gaps.
  const liveBurgs = (getWorldContext().pack.burgs as { i?: number; removed?: boolean; treasury?: number }[]).filter(b => b?.i && !b.removed);
  const emptyTownShare = liveBurgs.length ? liveBurgs.filter(b => (b.treasury ?? 0) < 1).length / liveBurgs.length : 0;
  const urbanFood = { need: 0, supplied: 0, paid: 0, budgetGap: 0, stockGap: 0, stressMarkets: 0 };
  for (const m of getMarkets()) {
    const c = m.foodLedger?.monthlyConsumption;
    if (c) {
      urbanFood.need += c.urbanNeed;
      urbanFood.supplied += c.urbanSupplied;
      urbanFood.paid += c.urbanPaid;
      urbanFood.budgetGap += c.urbanBudgetGap;
      urbanFood.stockGap += c.urbanStockGap;
    }
    if ((m.foodLedger?.urbanFoodStressQuarters ?? 0) > 0) urbanFood.stressMarkets++;
  }
  // Staple retail price across markets with town demand, relative to the staple's base value.
  const stapleRel = getMarkets()
    .filter(m => m?.foodLedger && m.goods?.[staple.i]?.price > 0)
    .map(m => m.goods[staple.i].price / (staple.value || 1))
    .sort((a, b) => a - b);
  const q = (f: number) => stapleRel[Math.min(stapleRel.length - 1, Math.floor(f * stapleRel.length))] ?? 0;
  const stapleSpread = { n: stapleRel.length, p10: q(0.1), p25: q(0.25), p50: q(0.5), p75: q(0.75), p90: q(0.9), atFloor: stapleRel.filter(v => v <= 0.505).length / (stapleRel.length || 1), atCeiling: stapleRel.filter(v => v >= 2.99).length / (stapleRel.length || 1) };
  // Rural goods bought on credit and left with the farms over the purchase cap (rural-goods-farmgate-payment.md).
  const ruralGoods = { payable: 0, unsold: {} as Record<string, number> };
  for (const m of getMarkets()) {
    if (!m) continue;
    ruralGoods.payable += m.marketTreasury?.ruralGoodsPayable ?? 0;
    for (const [id, units] of Object.entries(m.unsoldRuralGoods ?? {})) {
      const name = getGoods().find(g => g.i === Number(id))?.name ?? id;
      ruralGoods.unsold[name] = (ruralGoods.unsold[name] ?? 0) + units;
    }
  }
  const snap: Record<string, unknown> = { ruralGoods, stapleSpread, stateIncome, publicSpending, emptyTownShare, urbanFood, householdFlows, month, goodsVA: produced - used, produced, used, staple: stapleValue(), services, serviceIncome: getServiceIncome(flows as PurseFlowRow[]), ruralRent: getRuralImputedRent(stapleValue(true)), hhIn, totals: recorder.totals(), heads: heads(), stapleMedianPrice: medians()[staple.name], ...(month % 12 === 0 ? { prices: medians(), values: Object.fromEntries(getGoods().map(g => [g.name, g.value])) } : {}) };
  snap.ledgers = ledgers();
  // Where unmet household textiles stop (docs/plan/textile-basket-scale.md §3.1): the ledger's gap partition, summed.
  const gaps: Record<string, Record<string, number>> = {};
  const gapKeys = ["need", "supplied", "marketSupplied", "marketPaid", "remainingBudget", "unmet", "priorityGap", "budgetGap", "stockGap", "allocationOrRoundingGap", "noPricedRouteGap"];
  const stockNames = ["Garments", "Wool Garments", "Linen Garments", "Wool Blankets", "Cloth", "Wool Cloth", "Linen"];
  const stocks: Record<string, number> = {};
  const goodIdByName = new Map(getGoods().map(g => [g.name, g.i]));
  for (const m of marketById.values()) {
    for (const [label, ledger] of [["Garments", m.textileLedger], ["Wool Blankets", m.blanketLedger]] as const) {
      for (const buyer of (ledger as any)?.settlementDiagnostics?.buyers ?? []) {
        const key = `${label}:${buyer.rural ? "rural" : "urban"}`;
        const row = (gaps[key] ??= {});
        for (const k of gapKeys) row[k] = (row[k] ?? 0) + (Number(buyer[k]) || 0);
      }
    }
    for (const name of stockNames) {
      const id = goodIdByName.get(name);
      if (id !== undefined) stocks[name] = (stocks[name] ?? 0) + Math.max(0, m.goods?.[id]?.stock ?? 0);
    }
  }
  snap.textileGaps = gaps;
  // Where tailoring stops (docs/plan/textile-basket-scale.md §3.7): town worker-loop guards and rural home routes.
  const tailored = new Set(["Garments", "Wool Garments", "Linen Garments", "Wool Blankets", "Cloth", "Wool Cloth", "Linen"]);
  const nameOf = new Map(getGoods().map(g => [g.i, g.name]));
  const urban: Record<string, { count: number; outputLots: number; laborPoints: number }> = {};
  let textilePoints = 0, unusedPoints = 0, workforcePoints = 0;
  for (const rec of getUrbanCraftCapacityRecords() as any[]) {
    textilePoints += rec.textilePoints ?? 0; unusedPoints += rec.unusedPoints ?? 0; workforcePoints += rec.workforcePoints ?? 0;
    for (const row of rec.productionDiagnostics?.rows ?? []) {
      const name = nameOf.get(row.goodId);
      if (!name || !tailored.has(name)) continue;
      const key = `${name}|${row.stage}|${row.primary ?? "ok"}`;
      const t = (urban[key] ??= { count: 0, outputLots: 0, laborPoints: 0 });
      t.count += row.count; t.outputLots += row.outputLots ?? 0; t.laborPoints += row.laborPoints ?? 0;
    }
  }
  const rural: Record<string, Record<string, number>> = {};
  for (const m of marketById.values()) {
    for (const route of (m as any).ruralTextileProduction?.homeDiagnostic?.routes ?? []) {
      const key = `${nameOf.get(route.productGoodId)}<${nameOf.get(route.inputGoodId)}|${route.pass}|${route.primary ?? "ok"}`;
      const t = (rural[key] ??= {});
      for (const k of ["producedLots", "needLimitLots", "cashLimitLots", "stockLimitLots", "laborLimitLots"]) t[k] = (t[k] ?? 0) + (Number(route[k]) || 0);
      t.n = (t.n ?? 0) + 1;
    }
  }
  snap.tailoring = { urban, rural, textilePoints, unusedPoints, workforcePoints };
  snap.textileStocks = stocks;
  const ruralStockNames = ["Wine", "Cider", "Honey", "Cheese", "Raisins", "Beeswax", "Wool"];
  snap.ruralStocks = Object.fromEntries(ruralStockNames.map(name => {
    const g = getGoods().find(x => x.name === name);
    let total = 0;
    if (g) for (const m of marketById.values()) total += Math.max(0, m.goods?.[g.i]?.stock ?? 0);
    return [name, Math.round(total)];
  }));
  snap.sinks = Object.fromEntries(Object.entries(used2).filter(([, v]) => v[1] > 10).map(([k, v]) => [k, [Math.round(v[0]), Math.round(v[1])]]));
  snap.ruralIn = Object.fromEntries(Object.entries(ruralIn).filter(([, v]) => v[1] > 10).map(([k, v]) => [k, [Math.round(v[0]), Math.round(v[1])]]));
  // Return goods the ports took in for their wool and hides (byproductExport.ts takeForeignGoods): good -> [units, value].
  {
    const end = cauldronStock();
    const net = Object.entries(cauldronBalance).reduce((t, [k, v]) => t + (k[0] === "+" ? v : k[0] === "-" ? -v : 0), 0);
    snap.cauldronAudit = { start: Math.round(cauldronStartStock * 10) / 10, end: Math.round(end * 10) / 10, flows: Object.fromEntries(Object.entries(cauldronBalance).map(([k, v]) => [k, Math.round(v * 10) / 10])), residual: Math.round(((end - cauldronStartStock) - net) * 10) / 10 };
  }
  snap.transferUnits = Object.fromEntries(Object.entries(transferUnits).map(([k, v]) => [k, Math.round(v * 10) / 10]));
  snap.supplyUnits = Object.fromEntries(Object.entries(supplyUnits).filter(([, v]) => Math.abs(v) > 0.05).map(([k, v]) => [k, Math.round(v * 10) / 10]));
  snap.mineral = mineralSnapshot();
  snap.tarFlows = Object.fromEntries(Object.entries(tarFlows).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  // Tar per market: stock, price and the forest kilns' ledger (forestTarKilns.ts).
  {
    const tar = getGoods().find(g => g.name === "Tar");
    snap.tarMarkets = tar
      ? getMarkets().filter(Boolean).map(m => ({
          market: m.i,
          stock: Math.round((m.goods[tar.i]?.stock ?? 0) * 100) / 100,
          price: Math.round((m.goods[tar.i]?.price ?? 0) * 100) / 100,
          kilnCapacity: Math.round(m.forestTarKilns?.capacityLots ?? 0),
          kilnLots: Math.round((m.forestTarKilns?.lots ?? 0) * 100) / 100,
          kilnDraw: Math.round((m.forestTarKilns?.monthlyDraw ?? 0) * 100) / 100
        }))
      : null;
  }
  // The three iron goods per market: stock, price and the monthly demand the market sets (docs/analytics/iron-goods-20261129).
  snap.ironGoods = Object.fromEntries(["Horseshoes", "Nails", "Cauldrons"].map(name => {
    const good = getGoods().find(g => g.name === name);
    if (!good) return [name, null];
    const rows = getMarkets().filter(Boolean).map(m => ({
      market: m.i,
      stock: Math.round((m.goods[good.i]?.stock ?? 0) * 100) / 100,
      price: Math.round((m.goods[good.i]?.price ?? 0) * 100) / 100,
      demand: Math.round(((m.rawGoodDemand?.[good.i] ?? 0)) * 1000) / 1000
    }));
    const sum = (f: (r: { stock: number; demand: number }) => number) => Math.round(rows.reduce((t, r) => t + f(r), 0) * 100) / 100;
    return [name, {
      markets: rows.length,
      marketsWithDemand: rows.filter(r => r.demand > 0).length,
      marketsWithDemandAndNoStock: rows.filter(r => r.demand > 0 && r.stock <= 0).length,
      stockTotal: sum(r => r.stock),
      demandTotal: sum(r => r.demand),
      top: rows.filter(r => r.demand > 0).sort((a, b) => b.demand - a.demand).slice(0, 5)
    }];
  }));
  snap.stapleImports = Object.fromEntries(Object.entries(stapleImports).filter(([, v]) => v[1] > 10).map(([k, v]) => [k, [Math.round(v[0]), Math.round(v[1])]]));
  snap.dyeUnits = Object.fromEntries(Object.entries(dyeUnits).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  snap.dyeStocks = Object.fromEntries(["Woad", "Madder", "Kermes"].map(name => {
    const g = getGoods().find(x => x.name === name);
    let total = 0;
    if (g) for (const m of marketById.values()) total += Math.max(0, m.goods?.[g.i]?.stock ?? 0);
    return [name, Math.round(total * 10) / 10];
  }));
  snap.byGood = Object.fromEntries(Object.entries(byGood).filter(([, v]) => Math.abs(v) > 100).map(([k, v]) => [k, Math.round(v)]));
  {
    const wool = getGoods().find(g => g.name === "Wool");
    const cloth = getGoods().find(g => g.name === "Wool Cloth");
    snap.woolMarkets = [...marketById.values()].map(m => ({
      i: m.i,
      unsold: wool ? (m.unsoldRuralGoods?.[wool.i] ?? 0) : 0,
      homeShort: (m as any).ruralTextileProduction?.woolShortLots ?? 0,
      stock: wool ? m.goods?.[wool.i]?.stock : undefined,
      priceRatio: wool ? (m.goods?.[wool.i]?.price ?? 0) / wool.value : undefined,
      clothStock: cloth ? m.goods?.[cloth.i]?.stock : undefined,
      flows: woolFlows[m.i] ?? {}
    }));
  }
  snap.stapleExports = Object.fromEntries(Object.entries(stapleExports).map(([k, v]) => [k, [Math.round(v[0] * 10) / 10, Math.round(v[1])]]));
  // The ports' wool against the inland markets' (docs/analytics/wool-port-fix-20261130): stock, price over value,
  // unsold at the farms and the wool shipped off the map, so a port holding wool it cannot ship shows.
  {
    const wool = getGoods().find(g => g.name === "Wool");
    const portIds = new Set<number>();
    for (const b of (pack.burgs ?? []) as { i?: number; removed?: boolean; port?: number; market?: number }[]) {
      if (b?.i && !b.removed && b.port && b.market) portIds.add(b.market);
    }
    const side = (port: boolean) => {
      const ms = [...marketById.values()].filter(m => portIds.has(m.i) === port);
      const ratios = ms.map(m => (wool ? (m.goods?.[wool.i]?.price ?? 0) / wool.value : 0)).filter(r => r > 0).sort((a, b) => a - b);
      const at = (f: number) => ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))] ?? 0;
      let stock = 0, unsold = 0, shipped = 0, demand = 0;
      for (const m of ms) {
        if (!wool) continue;
        stock += Math.max(0, m.goods?.[wool.i]?.stock ?? 0);
        unsold += m.unsoldRuralGoods?.[wool.i] ?? 0;
        demand += m.rawGoodDemand?.[wool.i] ?? 0;
        shipped += woolFlows[m.i]?.["-stapleExport:Wool"] ?? 0;
      }
      const r1 = (v: number) => Math.round(v * 10) / 10;
      return { markets: ms.length, stock: r1(stock), demand: r1(demand), unsold: r1(unsold), shipped: r1(shipped), priceP10: at(0.1), priceP50: at(0.5), priceP90: at(0.9) };
    };
    snap.portWool = { ports: side(true), inland: side(false) };
  }
  if (month % 12 === 0) {
    // The year's balance of every good (docs/plan/goods-annual-balance.md): what the map has over or short of.
    const r2 = (v: number) => Math.round(v * 100) / 100;
    snap.annualBalance = Object.fromEntries(
      getGoodsAnnualBalance({ months: 12 })
        .rows.filter(row => row.supply[0] > 0 || row.uses[0] > 0 || (row.demand ?? 0) > 0)
        .map(row => [
          row.goodName,
          {
            groups: Object.fromEntries(Object.entries(row.groups).filter(([, v]) => v[0] !== 0).map(([k, v]) => [k, [r2(v[0]), r2(v[1])]])),
            supply: row.supply.map(r2),
            uses: row.uses.map(r2),
            unused: row.unused.map(r2),
            stockChange: row.stockChange === null ? null : r2(row.stockChange),
            demand: row.demand === null ? null : r2(row.demand),
            stock: r2(getMarkets().reduce((sum, m) => sum + Math.max(0, m.goods?.[row.goodId]?.stock ?? 0), 0))
          }
        ])
    );
    // Where the goods whose trade runs against the sources sit, market by market (docs/analytics/trade-direction-20261130.md).
    const watched = [
      "Beeswax",
      "Candles",
      "Honey",
      "Dyes",
      "Woad",
      "Madder",
      "Kermes",
      "Wool Cloth",
      "Undyed Wool Cloth",
      "Wool Garments",
      "Undyed Wool Garments",
      "Scarlet Cloth",
      "Pewter",
      "Tin Ingot",
      "Lead Ingot",
      "Lead Ore",
      "Tallow Candles"
    ];
    const ids = new Map(getGoods().filter(g => watched.includes(g.name)).map(g => [g.i, g.name]));
    const ports = new Set<number>();
    const townPeople = new Map<number, number>();
    for (const b of pack.burgs ?? []) {
      if (!b?.i || b.removed || !b.market) continue;
      if (b.port) ports.add(b.market);
      townPeople.set(b.market, (townPeople.get(b.market) ?? 0) + (b.population ?? 0) * (world.populationRate ?? 1000));
    }
    snap.watchedMarkets = [...marketById.values()].map(m => ({
      i: m.i,
      port: ports.has(m.i),
      town: Math.round(townPeople.get(m.i) ?? 0),
      goods: Object.fromEntries(
        [...ids].map(([id, name]) => [
          name,
          {
            stock: r2(m.goods?.[id]?.stock ?? 0),
            price: r2(m.goods?.[id]?.price ?? 0),
            demand: r2((m as any).rawGoodDemand?.[id] ?? 0),
            unsold: r2((m as any).unsoldRuralGoods?.[id] ?? 0),
            use: r2((m as any).byproductUse?.[id]?.use ?? 0)
          }
        ])
      )
    }));
    snap.heldIngots = Object.fromEntries(
      [...ids].map(([id, name]) => [name, r2(getSmelterOperations().reduce((sum, s) => sum + (s.heldIngots?.[id] ?? 0), 0))])
    );
    const cheese = getGoods().find(g => g.name === "Cheese");
    snap.dairyMarkets = [...marketById.values()].map(m => ({ i: m.i, tradition: m.dairyTraditionLitersPerHead, cheesePrice: cheese ? m.goods?.[cheese.i]?.price : undefined, cheeseStock: cheese ? m.goods?.[cheese.i]?.stock : undefined }));
  }
  if (month % 6 === 0) { snap.prices = medians(); snap.craft = craft; craft = {}; }
  if (month % 6 === 0) {
    const herds: Record<string, number> = {};
    for (const [key, c] of Object.entries(getOrCreateFaunaStockTable() ?? {})) {
      const name = key.slice(key.indexOf(":") + 1);
      herds[name] = (herds[name] ?? 0) + (c.young + c.breeding + c.old);
    }
    snap.herds = herds;
    // Herders, pasture and the last twelve months' feed (docs/plan/sheep-target-setting.md §4).
    {
      const world = getWorldContext();
      const cells = world.pack.cells;
      const herders = getHusbandryWorkers();
      const required = getHusbandryRequiredWorkers();
      const feed = getOrCreateLivestockFeedTable() ?? {};
      const h = { herdersAssigned: 0, herdersRequired: 0, ruralAdults: 0, pastureKeptHa: 0, pastureCeilingHa: 0, sheepTarget: 0, feedRequiredKg: 0, feedFedKg: 0, feedPurchasedKg: 0, hayStockKg: 0, shortCells: 0, cells: 0 };
      const rate = world.populationRate || 1;
      for (const cell of cells.i) {
        if (cells.h[cell] < 20 || !(cells.pop[cell] > 0)) continue;
        h.cells++;
        h.herdersAssigned += herders[cell] ?? 0;
        h.herdersRequired += required[cell] ?? 0;
        h.ruralAdults += (Math.max(0, cells.maleAdults?.[cell] ?? 0) + Math.max(0, cells.femaleAdults?.[cell] ?? 0)) * rate;
        h.pastureKeptHa += husbandryModel.getPastureAreaUsedHectares(cell);
        h.pastureCeilingHa += husbandryModel.calculatePastureCeilingAreaHectares(world, cell);
        h.sheepTarget += husbandryModel.getLivestockHerdTargets(world, cell).Sheep ?? 0;
        const row = (feed as Record<number, any>)[cell];
        if (!row) continue;
        h.hayStockKg += row.hayKg ?? 0;
        const period = Math.max(0, ...(row.samples ?? []).map((s: any) => s.period));
        let req = 0, fed = 0;
        for (const s of row.samples ?? []) {
          if (s.period <= period - 12) continue;
          req += s.requiredKg ?? 0; fed += s.fedKg ?? 0; h.feedPurchasedKg += s.purchasedKg ?? 0;
        }
        h.feedRequiredKg += req; h.feedFedKg += fed;
        if (req > 0 && fed < req * 0.99) h.shortCells++;
      }
      snap.husbandry = h;
    }
    const ratios: Record<string, { p10: number; p50: number; p90: number; atFloor: number; n: number }> = {};
    for (const g of getGoods()) {
      if (!g.tags?.includes("liveAnimal") || !(g.value > 0)) continue;
      const rs = [...marketById.values()].map(m => (m.goods?.[g.i]?.price ?? 0) / g.value).filter(r => r > 0).sort((a, b) => a - b);
      if (!rs.length) continue;
      const at = (f: number) => rs[Math.min(rs.length - 1, Math.floor(f * rs.length))];
      ratios[g.name] = { p10: at(0.1), p50: at(0.5), p90: at(0.9), atFloor: rs.filter(r => r <= 0.26).length / rs.length, n: rs.length };
    }
    snap.livestockRatios = ratios;
  }
  snaps.push(snap);
  console.log(`month ${month}`);
  await run.save(host, month, { snaps, craft });
}
setTickStepObserver(null);
writeFileSync(output, JSON.stringify({ input, settings, snaps }));
run.finish();
