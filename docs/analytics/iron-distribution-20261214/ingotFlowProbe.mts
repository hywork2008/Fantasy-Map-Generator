// Why the smiths stop on materials where the ingots do not reach (docs/plan/iron-distribution.md §5 J-1.6 step 3).
// Copied from iron-works-size-20261214/worksSizeProbe.mts, adding each market's Iron Ingot trade reserve and stock as
// the trade pass read them (`setTradeReserveObserver`, the mean of the month's passes as `ingotReserve`: [reserve,
// stock, passes, cargo on the way, least target]; the last two from option R1/R2 on, §5 J-1.6 step 3) and the ingots its iron goods' demand would take (`ironwareIngots`: the month of ironware the towns,
// farm families and state buy (`getIronwareTradeDemandByMarket()`) and the farms' Tools (`getFarmToolsDemandByMarket()`),
// each times the fewest ingots a lot of the good takes by its recipes; by good id and summed). That probe's header:
// What holds the iron smelters and mines under their deposits' capacity (docs/plan/iron-distribution.md §5 J-1.6 step 2).
// Copied from iron-farm-tools-20261213/farmToolProbe.mts, adding the works' own monthly observations
// (`setExtractionObserver`: each smelter's month of capacity, processing factor and, for its iron ore, the gate, ore
// and charcoal stock, capacity and charcoal bounds, ore drawn; each mine's crew, extraction factors, gate, requested
// and supplied ore, haulage to its town), Wood among the watched goods, each market's centre town and place every month,
// each iron smelter's real crew and the furnaces' Wood bids by market
// ([units asked, affordable at base value], §5 J-1.6 step 2 options W1a and L2a), and each iron smelter's capacity terms (`annualCapacityTons`, the worked part, the deposit's iron,
// water power, technology, tools investment, Metallurgy guild bonus, crew), so the ore a furnace could smelt can be split
// by every factor of `getProcessingFactor()`. That probe's header:
// Farm tool stock and field labour with the iron flows (docs/plan/iron-distribution.md §5 J-1.4, case F-farm).
// Copied from iron-ore-trade-20261213/oreTradeProbe.mts, adding Tools to the watched goods; each market's farm tool
// stock (`agTechStock`); Tools bought by investment (`Markets.consumeForMarketInvestment`: requested, bought,
// cost, budget) by buyer (farm, state, industry, ironware); the farms' year so far (`farmToolsYear`) and each closed
// year read before the yearly settlement (option P1, docs/plan/iron-distribution.md §5 J-1.5); and every recorded flow
// of the watched goods (`setGoodFlowObserver`), by good, direction, category and market; and the smiths' last production
// cycle for the watched goods by market (`aggregateProductionDiagnostics`: constraints, lots made, craft hands); the farm
// families' town budget for goods, their purse and the Tools price by market (`ruralBudget`, option B1, §5 J-1.7); and each month, by market, cultivated hectares, field labour needed (`getFarmLaborRequired`), the
// cultivated-area-weighted labour coverage (`getCropLaborCoverage`), and the harvest proxy
// Σ cultivated ha × yield kg/ha × coverage. That probe's header:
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
import { AgTechInvestment } from "../../../src/extensions/economy/generators/agTechInvestment";
import { getHiringPriceRatio, getMarketPriceRatio, getMineHiringShare, getStockMonths } from "../../../src/extensions/economy/generators/mineOperations";
import {
  getSmelterHiringShare,
  getSmelterRequiredWorkers
} from "../../../src/extensions/economy/generators/smelterOperations";
import { getMineRequiredWorkers } from "../../../src/extensions/economy/generators/mineOperations";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { getGuildBonus } from "../../../src/extensions/economy/generators/guildKnowledge";
import {
  getSmelterCrewPeople,
  getSmelterWorkedCapacityTons
} from "../../../src/extensions/economy/generators/smelterOperations";
import { SmelterOreDemand } from "../../../src/extensions/economy/generators/smelterOreDemand";
import { getMineExtractionFactor } from "../../../src/extensions/economy/generators/mineOperations";
import {
  setTradeReserveObserver,
  setTradeStageObserver
} from "../../../src/extensions/economy/generators/tradeStageObserver";
import { getIronwareTradeDemandByMarket } from "../../../src/extensions/economy/generators/ironwareTradeDemand";
import { getFarmToolsDemandByMarket } from "../../../src/extensions/economy/generators/farmToolsOrder";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getRuralGoodsBudgetLeft } from "../../../src/extensions/economy/generators/foodProcessingLedger";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/householdWealth";
import { aggregateProductionDiagnostics } from "../../../src/extensions/economy/generators/productionDiagnostics";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import {
  getCropLaborCoverage,
  getCultivatedArea,
  getFarmLaborRequired,
  getYieldPerArea
} from "../../../src/extensions/economy/context/agriculture";
import { getMarketCellColumn } from "../../../src/extensions/economy/economyContext";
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
const watched = ["Iron Ingot", "Nails", "Iron Ore", "Tools", "Charcoal", "Wood"].map(name => getGoods().find(good => good.name === name)!);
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

// Each market's Iron Ingot trade reserve and stock as the trade passes of the month read them (§5 J-1.6 step 3).
const ingotGood = watched[0];
let ingotReserve: Record<number, [number, number, number, number, number]> = {};
setTradeReserveObserver(event => {
  if (event.goodId !== ingotGood.i) return;
  const row = (ingotReserve[event.marketId] ??= [0, 0, 0, 0, 0]);
  row[0] += event.reserve;
  row[1] += event.stock;
  row[2]++;
  row[3] += event.inbound ?? 0;
  row[4] += event.leastTarget ?? event.reserve;
});
// The fewest ingots a lot of each good takes by its recipes, for the goods some recipe of which takes Iron Ingot.
const ingotsPerLot = new Map<number, number>();
for (const good of getGoods()) {
  for (const recipe of (good.recipes ?? []) as Record<string, number>[]) {
    const amount = recipe[ingotGood.i];
    if (!(amount > 0)) continue;
    ingotsPerLot.set(good.i, Math.min(ingotsPerLot.get(good.i) ?? Number.POSITIVE_INFINITY, amount));
  }
}
const ironwareIngots = () => {
  const demand = getIronwareTradeDemandByMarket();
  const tools = getGoods().find(good => good.name === "Tools");
  if (tools) {
    for (const [marketId, units] of getFarmToolsDemandByMarket(tools)) {
      const byGood = demand.get(marketId) ?? new Map<number, number>();
      byGood.set(-tools.i, units);
      demand.set(marketId, byGood);
    }
  }
  const out: Record<number, { total: number; byGood: Record<string, number> }> = {};
  for (const [marketId, byGood] of demand) {
    const row = (out[marketId] = { total: 0, byGood: {} as Record<string, number> });
    for (const [goodId, units] of byGood) {
      const perLot = ingotsPerLot.get(Math.abs(goodId));
      if (!perLot) continue;
      const ingots = units * perLot;
      row.byGood[goodId < 0 ? "farmTools" : String(goodId)] = round(ingots, 3);
      row.total += ingots;
    }
    row.total = round(row.total, 3);
  }
  return out;
};

const reserveOut = () => {
  const out = Object.fromEntries(
    Object.entries(ingotReserve).map(([k, v]) => [
      k,
      [round(v[0] / v[2], 3), round(v[1] / v[2], 3), v[2], round(v[3] / v[2], 3), round(v[4] / v[2], 3)]
    ])
  );
  ingotReserve = {};
  return out;
};

// Every recorded flow of the watched goods (made, used, sunk, traded), by good, direction, category and market, summed
// over the month: where the ingots and tools come from and go (§5 J-1.6 step 1).
let flows: Record<string, number> = {};
setGoodFlowObserver(flow => {
  const name = nameOf.get(flow.goodId);
  if (!name || !(flow.units > 0)) return;
  const key = `${name}|${flow.direction}|${flow.category}|${flow.marketId ?? 0}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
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
  return { header: true, file: input, markets: list, straightKm, ingotsPerLot: Object.fromEntries(ingotsPerLot) };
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
// The works' own monthly observations, iron deposits only (§5 J-1.6 step 2).
let smelterObs: unknown[] = [];
let mineObs: unknown[] = [];
setExtractionObserver({
  smelter: observation => {
    if (!ironDeposits.has(observation.depositId)) return;
    const iron = observation.ores.find(row => row.commodity === "iron");
    smelterObs.push({
      i: observation.smelterId,
      dep: observation.depositId,
      m: observation.marketId,
      stop: observation.stoppedBy,
      cap: round(observation.monthlyCapacityTons ?? 0, 3),
      pf: round(observation.processingFactor ?? 0, 3),
      ores: observation.ores.length,
      ...(iron
        ? {
            gate: iron.gate,
            oreStock: round(iron.oreStock ?? 0, 3),
            charStock: round(iron.charcoalStock ?? 0, 3),
            capT: round(iron.capacityTons ?? 0, 3),
            charT: round(iron.charcoalBoundTons ?? 0, 3),
            ore: round(iron.oreConsumed ?? 0, 3),
            char: round(iron.charcoalConsumed ?? 0, 3),
            ingots: round(iron.ingotsDelivered ?? 0, 3),
            held: iron.held ? 1 : 0
          }
        : {})
    });
  },
  mine: observation => {
    if (!ironDeposits.has(observation.depositId)) return;
    const iron = observation.yields.find(row => row.commodity === "iron");
    mineObs.push({
      i: observation.mineId,
      dep: observation.depositId,
      m: observation.marketId,
      stop: observation.stoppedBy,
      workers: round(observation.workers ?? 0, 3),
      required: round(observation.requiredWorkers ?? 0, 3),
      f: observation.factors
        ? Object.fromEntries(Object.entries(observation.factors).map(([k, v]) => [k, round(v, 3)]))
        : undefined,
      ef: round(observation.extractionFactor ?? 0, 3),
      km: round(observation.haulageKm ?? 0, 1),
      ...(iron
        ? {
            gate: iron.gate,
            price: round(iron.priceRatio ?? 0, 3),
            req: round(iron.requestedUnits ?? 0, 3),
            sup: round(iron.suppliedUnits ?? 0, 3)
          }
        : {})
    });
  }
});
const toolsGood = watched[3];
// Tools bought by investment, by buyer and market: [requested, bought, cost, budget], summed over the month.
// The buyer is read from the call stack: farms (AgTechInvestment, market loop), state (its settleStates),
// industry (IndustrialTechInvestment), ironware (ironwareBuyers), other.
let toolBuys: Record<string, Record<number, [number, number, number, number]>> = {};
const buyerOf = (stack: string) =>
  stack.includes("settleStates")
    ? "state"
    : stack.includes("agTechInvestment")
      ? "farm"
      : stack.includes("industrialTechInvestment")
        ? "industry"
        : stack.includes("ironwareBuyers")
          ? "ironware"
          : "other";
const consumeForMarketInvestment = Markets.consumeForMarketInvestment.bind(Markets);
Markets.consumeForMarketInvestment = ((marketId, goodId, requestedUnits, budget, maxStockShare) => {
  const result = consumeForMarketInvestment(marketId, goodId, requestedUnits, budget, maxStockShare);
  if (goodId === toolsGood.i) {
    const byMarket = (toolBuys[buyerOf(new Error().stack ?? "")] ??= {});
    const row = (byMarket[marketId] ??= [0, 0, 0, 0]);
    row[0] += requestedUnits;
    row[1] += result.units;
    row[2] += result.cost;
    row[3] += budget;
  }
  return result;
}) as typeof Markets.consumeForMarketInvestment;
// The farms' Tools of each closed year (option P1: bought monthly in settleIronwareBuyers, so their purchases count
// under "ironware" in toolBuys): `farmToolsYear` [asked, bought] read just before the yearly settlement clears it.
let farmYearClosed: Record<number, [number, number]> = {};
const settleAnnual = AgTechInvestment.settleAnnual.bind(AgTechInvestment);
AgTechInvestment.settleAnnual = () => {
  const open: Record<number, [number, number]> = {};
  for (const market of getMarkets()) {
    const year = market?.farmToolsYear;
    if (market && year) open[market.i] = [round(year[0], 4), round(year[1], 4)];
  }
  const settled = settleAnnual();
  // Called every month; only the call that settles the year closes it.
  if (settled) Object.assign(farmYearClosed, open);
  return settled;
};
// By market: [farm tool stock, cultivated ha, field labour needed, coverage (area-weighted), harvest proxy t, rural adults].
const farms = () => {
  const column = getMarketCellColumn();
  const area = getCultivatedArea();
  const labour = getFarmLaborRequired();
  const coverage = getCropLaborCoverage();
  const yieldPerArea = getYieldPerArea();
  const cells = pack.cells;
  const rows: Record<number, number[]> = {};
  for (let cellId = 0; cellId < column.length; cellId++) {
    const marketId = column[cellId];
    if (!marketId) continue;
    const row = (rows[marketId] ??= [0, 0, 0, 0, 0, 0]);
    const hectares = area[cellId] || 0;
    const covered = coverage.length === column.length ? Math.min(1, Math.max(0, coverage[cellId] ?? 1)) : 1;
    row[1] += hectares;
    row[2] += labour[cellId] || 0;
    row[3] += hectares * covered;
    row[4] += (hectares * (yieldPerArea[cellId] || 0) * covered) / 1000;
    row[5] += (cells.maleAdults?.[cellId] ?? 0) + (cells.femaleAdults?.[cellId] ?? 0);
  }
  const out: Record<number, number[]> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row = rows[market.i] ?? [0, 0, 0, 0, 0, 0];
    out[market.i] = [
      market.agTechStock ?? -1,
      round(row[1]),
      round(row[2]),
      round(row[1] > 0 ? row[3] / row[1] : 1, 4),
      round(row[4]),
      round(row[5])
    ];
  }
  const tools = Object.fromEntries(
    Object.entries(toolBuys).map(([buyer, byMarket]) => [
      buyer,
      Object.fromEntries(Object.entries(byMarket).map(([k, v]) => [k, v.map(value => round(value, 4))]))
    ])
  );
  const farmYear = Object.fromEntries(
    getMarkets()
      .filter(market => market?.farmToolsYear)
      .map(market => [market!.i, market!.farmToolsYear!.map(value => round(value, 4))])
  );
  const closed = farmYearClosed;
  farmYearClosed = {};
  // Option B1 (§5 J-1.7): the farm families pay for their tools from their month's town budget. By market at the
  // month's end: [goods part of the coming month's town budget (getRuralGoodsBudgetLeft), rural purse, Tools price].
  const toolsGood = getGoods().find(good => good.name === "Tools");
  const ruralBudget = Object.fromEntries(
    getMarkets()
      .filter(Boolean)
      .map(market => [
        market!.i,
        [
          round(getRuralGoodsBudgetLeft(market!), 2),
          round(getRuralHouseholdWealth(market!), 2),
          round(toolsGood ? (market!.goods[toolsGood.i]?.price ?? 0) : 0, 3)
        ]
      ])
  );
  // The smiths' last production cycle by market for the watched goods: each planner/execution row's constraints, the
  // count of evaluations and the lots made, with the market's craft hands (workforce, charged, unused points).
  const production: Record<number, unknown> = {};
  for (const market of aggregateProductionDiagnostics(getUrbanCraftCapacityRecords())) {
    const rows = market.rows
      .filter(row => row.goodId !== null && nameOf.has(row.goodId))
      .map(row => ({
        good: nameOf.get(row.goodId!),
        stage: row.stage,
        constraints: row.constraints,
        count: row.count,
        ...(row.outputLots === undefined ? {} : { lots: round(row.outputLots, 3), labor: round(row.laborPoints ?? 0, 2) })
      }));
    production[market.marketId] = {
      workforce: round(market.workforcePoints),
      charged: round(market.chargedPoints),
      unused: round(market.unusedPoints),
      steps: market.steps,
      maxSteps: market.maxSteps,
      rows
    };
  }
  const flowOut = Object.fromEntries(Object.entries(flows).map(([k, v]) => [k, round(v, 3)]));
  flows = {};
  return { farms: out, toolBuys: tools, farmYear, farmYearClosed: closed, ruralBudget, flows: flowOut, production };
};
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
      capYr: round(smelter.annualCapacityTons, 2),
      workedYr: round(getSmelterWorkedCapacityTons(smelter, deposits.get(smelter.depositId)), 2),
      ironYr: round(deposits.get(smelter.depositId)?.yields.find(y => y.commodity === "iron")?.annualCapacityTons ?? 0, 2),
      wp: smelter.waterPower,
      fuel: smelter.fuelAccess,
      tech: round(smelter.technology, 3),
      inv: round(smelter.toolsInvestmentStock ?? 0, 3),
      guild: round(getGuildBonus(smelter.burgId, "metallurgy"), 3),
      dep: smelter.depositId,
      // Real crew (option W1a counts the iron by hearths) and the market's Wood bids (option L2a, §5 J-1.6 step 2).
      crewPeople: round(getSmelterCrewPeople(smelter, deposits.get(smelter.depositId)), 1),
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
        stockMonths: round(Math.min(999, getStockMonths(mine, ironOre.i)), 2),
        dep: mine.depositId,
        ironYr: round(deposit.yields.find(y => y.commodity === "iron")?.annualCapacityTons ?? 0, 2),
        richness: deposit.richness,
        depth: deposit.depth,
        reserve: round(deposit.yields.find(y => y.commodity === "iron")?.reserveTons ?? 0),
        ef: round(getMineExtractionFactor(mine, deposit), 3)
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
  const wood = getGoods().find(good => good.name === "Wood");
  const woodBids: Record<number, [number, number]> = {};
  if (wood)
    for (const marketId of SmelterOreDemand.getMarketIds()) {
      const bids = SmelterOreDemand.getBids(marketId, wood.i);
      if (!bids.length) continue;
      const units = bids.reduce((sum, bid) => sum + bid.units, 0);
      const stock = getMarkets().find(market => market?.i === marketId)?.goods[wood.i]?.stock ?? 0;
      woodBids[marketId] = [round(units), round(SmelterOreDemand.getAffordableDemand(marketId, wood.i, stock, wood.value))];
    }
  return { smelters, mines, ore, woodBids, poured: roundAll(poured), smelted: roundAll(smelted) };
};

// Each market's centre town and place, every month: markets founded after the header (§5 J-1.6 step 2).
const marketPlaces = () =>
  Object.fromEntries(
    getMarkets()
      .filter(Boolean)
      .map(market => {
        const burg = pack.burgs[market!.centerBurgId];
        return [market!.i, [burg?.name, Math.round(burg?.x ?? 0), Math.round(burg?.y ?? 0)]];
      })
  );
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
  appendFileSync(
    output,
    `${JSON.stringify({ month, days, markets, emptyDays, trade: tradeOut, ...works(), smelterObs, mineObs, marketPlaces: marketPlaces(), ...farms(), ingotReserve: reserveOut(), ironwareIngots: ironwareIngots() })}\n`
  );
  console.error(`[farm] month ${month}`);
  toolBuys = {};
  smelterObs = [];
  mineObs = [];
  trade = {};
  emptyDays = {};
}
setTradeStageObserver(null);
setExtractionObserver(null);
setGoodFlowObserver(null);
