// H19-H22 after the pricing changes H13-H15 (docs/plan/arms-stockpile.md §9.13, docs/analytics/price-followups-20261221.md).
// A copy of price-signal-20261221/econProbe.mts (money ledger, market good money, production, deals every month; every
// market's prices and stocks from the first recorded month on), plus, from the first recorded month on:
// - H19: every market's town people and town fuel need this month (getMonthlyHouseholdFuelDemands, Wood piles of heat),
//   and what the towns paid for fuel (heatingLedger.urbanFuelSpending);
// - H20: Leather, Tallow and Rennet: each market's monthly town target as the pricing pass read it
//   (ruralPriceTerms[good][2] ÷ the stock months), next to the price and stock;
// - H21: Lead Ingot and White sand: each market's priced demand and stock at the pricing pass, their trade stages by
//   importer (with the orgReach and noTransport reasons), their production by market;
// - H22 (TRACE_SMITH=1): each town's Horseshoes and Tools floor, its first plan of the month (the shelves of every
//   input of the first recipe, the town's purse, the constraints the plan added) and what the makes made.
// At months 24 and 36: the world's goods balance of the year (getGoodsAnnualBalance) for the goods above.
// Environment: BYPRODUCT_MONTHS=<n> sets byproductPriceStockMonths; NO_LANDED_FLOOR=1 prices without the H15 floor
// (the floor is still reckoned for the record).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <first recorded month>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getOrCreateMarketGoodProductionTotals } from "../../../src/extensions/economy/context/cellTables";
import { peekEconomySlice } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "../../../src/extensions/economy/state/economyCalibrationStore";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { getExtractionStaffing } from "../../../src/extensions/economy/generators/basicEmployment";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getGoodsAnnualBalance } from "../../../src/extensions/economy/generators/goodsAnnualBalance";
import {
  getCalibratedMonthlyLots,
  getGoodDemandCalibration,
  recipesForIndustrialDemand
} from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { laborPeople } from "../../../src/extensions/economy/generators/craftScale";
import { isGoodEnabled, isMineOrFurnaceGood } from "../../../src/extensions/economy/generators/goods-generator";
import { getMonthlyHouseholdFuelDemands } from "../../../src/extensions/economy/generators/heating";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/householdWealth";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { ProductionModule, setManufactureCapObserver } from "../../../src/extensions/economy/generators/production-generator";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, firstArg] = process.argv.slice(2);
const months = Number(length);
const firstRecorded = Number(firstArg ?? 1);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
if (process.env.BYPRODUCT_MONTHS) setMarketSettings({ byproductPriceStockMonths: Number(process.env.BYPRODUCT_MONTHS) });
// H23: the margin over the landed cost (docs/plan/arms-stockpile.md §9.13), on code that has the setting.
// H37: the smelters' hiring basis.
if (process.env.SMELTER_HIRING) setMarketSettings({ smelterHiringBasis: process.env.SMELTER_HIRING } as any);
if (process.env.FLOOR_MARGIN) setMarketSettings({ landedCostFloorMargin: Number(process.env.FLOOR_MARGIN) } as any);
const traceSmith = process.env.TRACE_SMITH === "1";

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
const BYPRODUCTS = ["Leather", "Tallow", "Rennet"].map(byName).filter(Boolean) as any[];
const SHORT_GOODS = ["Lead Ingot", "White sand"].map(byName).filter(Boolean) as any[];
const SHORT_IDS = new Set(SHORT_GOODS.map(g => g.i));
const IRON_ORE = byName("Iron Ore");
// H27: the iron ore and ingot trade stages by importer, beside the lead and sand ones.
const STAGE_IDS = new Set([...SHORT_IDS, ...[IRON_ORE?.i, byName("Iron Ingot")?.i].filter((i): i is number => i !== undefined)]);
const TOOLS = byName("Tools");
const PRICED_IDS = new Set([
  ...SHORT_IDS,
  INGOT.i,
  ...BYPRODUCTS.map(g => g.i),
  ...[byName("Glass")?.i, TOOLS?.i].filter((i): i is number => i !== undefined)
]);
const GLASS = byName("Glass");
const SAND = byName("White sand");
const LEAD = byName("Lead Ingot");
const TRACED = new Map(["Horseshoes", "Tools"].map(byName).map(g => [g!.i, g!]));

const M = Markets as any;
const landedCostFloors = M.collectLandedCostFloors.bind(M);
if (process.env.NO_LANDED_FLOOR === "1") M.collectLandedCostFloors = () => new Map();
// H40: NO_TOOLS_FLOOR=1 prices Tools without the towns' Tools floor (as before H40).
if (process.env.NO_TOOLS_FLOOR === "1") {
  const collectTownFloorDemand = M.collectTownFloorDemand.bind(M);
  M.collectTownFloorDemand = (goods: unknown, goodName: string) =>
    goodName === "Tools" ? undefined : collectTownFloorDemand(goods, goodName);
}

let recording = false;
let money: Record<string, number> = {};
let goodMoney: Record<string, Record<string, [number, number]>> = {};
let deals: Record<number, [number, number, number]> = {};
let smith: Record<number, Record<string, number>> = {};
let ingotDeals: Record<number, [number, number]> = {};
let pricing: Record<number, Record<number, [number, number]>> = {};
let stages: Record<number, Record<number, Record<string, number>>> = {};
// H39: the Iron Ingot trade stages by exporter.
let ingotStagesByExporter: Record<number, Record<string, number>> = {};
let smithTrace: any[] = [];
// H24: the Lead Ingot the towns' building asked for and took, by market. H25: the White sand the recipes drew since
// the last pricing pass (rawProcessingUse), by market.
let leadBuilding: Record<number, [number, number]> = {};
let sandProcessing: Record<number, number> = {};
// H27: every month's iron mine and smelter observations (extractionObserver.ts), iron rows only.
let ironMines: any[] = [];
let ironSmelters: any[] = [];
setExtractionObserver({
  mine(o) {
    if (!recording) return;
    const iron = o.yields.filter(y => y.commodity === "iron");
    if (!iron.length && !o.stoppedBy) return;
    if (o.stoppedBy && !iron.length) return;
    ironMines.push({
      mine: o.mineId,
      market: o.marketId,
      stoppedBy: o.stoppedBy,
      workers: o.workers === undefined ? undefined : r(o.workers, 3),
      required: o.requiredWorkers === undefined ? undefined : r(o.requiredWorkers, 3),
      factors: o.factors ? Object.fromEntries(Object.entries(o.factors).map(([k, v]) => [k, r(v as number, 3)])) : undefined,
      extraction: o.extractionFactor === undefined ? undefined : r(o.extractionFactor, 3),
      yields: iron.map(y => ({
        gate: y.gate,
        priceRatio: y.priceRatio === undefined ? undefined : r(y.priceRatio, 3),
        requested: y.requestedUnits === undefined ? undefined : r(y.requestedUnits, 3),
        supplied: y.suppliedUnits === undefined ? undefined : r(y.suppliedUnits, 3)
      }))
    });
  },
  smelter(o) {
    if (!recording) return;
    const iron = o.ores.filter(x => x.commodity === "iron");
    if (!iron.length && !o.stoppedBy) return;
    ironSmelters.push({
      smelter: o.smelterId,
      market: o.marketId,
      stoppedBy: o.stoppedBy,
      capacity: o.monthlyCapacityTons === undefined ? undefined : r(o.monthlyCapacityTons, 3),
      processing: o.processingFactor === undefined ? undefined : r(o.processingFactor, 3),
      ores: iron.map(x => ({
        gate: x.gate,
        oreStock: r(x.oreStock ?? 0, 3),
        charcoalStock: r(x.charcoalStock ?? 0, 2),
        capacityTons: r(x.capacityTons ?? 0, 3),
        charcoalBoundTons: r(x.charcoalBoundTons ?? 0, 3),
        oreConsumed: r(x.oreConsumed ?? 0, 3),
        delivered: r(x.ingotsDelivered ?? 0, 3),
        held: x.held
      }))
    });
  }
});
const consumeForConstruction = M.consumeForConstruction.bind(M);
M.consumeForConstruction = (marketId: number, goodId: number, monthly: number, ...rest: unknown[]) => {
  const taken = consumeForConstruction(marketId, goodId, monthly, ...rest);
  if (recording && goodId === LEAD?.i) {
    const row = (leadBuilding[marketId] ??= [0, 0]);
    row[0] += monthly;
    row[1] += taken;
  }
  return taken;
};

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
  if (event.stage === "deal") {
    const row = (deals[event.goodId] ??= [0, 0, 0]);
    row[0] += 1;
    row[1] += event.units ?? 0;
    row[2] += event.value ?? 0;
    if (event.goodId === INGOT.i) {
      (ingotDeals[event.importerId] ??= [0, 0])[0] += event.units ?? 0;
      (ingotDeals[event.exporterId] ??= [0, 0])[1] += event.units ?? 0;
    }
  }
  if (recording && event.goodId === INGOT.i) {
    const row = (ingotStagesByExporter[event.exporterId] ??= {});
    const key =
      event.stage === "orgReach" && event.reason
        ? `orgReach:${event.reason}`
        : event.stage === "noTransport" && event.transportLimit
          ? `noTransport:${event.transportLimit}`
          : event.stage;
    row[key] = (row[key] ?? 0) + (event.stage === "deal" ? (event.units ?? 0) : 1);
  }
  if (!recording || !STAGE_IDS.has(event.goodId)) return;
  const row = ((stages[event.goodId] ??= {})[event.importerId] ??= {});
  const key =
    event.stage === "orgReach" && event.reason
      ? `orgReach:${event.reason}`
      : event.stage === "noTransport" && event.transportLimit
        ? `noTransport:${event.transportLimit}`
        : event.stage;
  row[key] = (row[key] ?? 0) + (event.stage === "deal" ? (event.units ?? 0) : 1);
});
// H41: what every market made of every good this month and last (any good, not only the smiths').
let madeThisMonth: Map<number, Map<number, number>> = new Map();
let madeLastMonth: Map<number, Map<number, number>> = new Map();
setManufactureCapObserver(event => {
  if (!(event.made > 0)) return;
  const byGood = madeThisMonth.get(event.marketId) ?? new Map<number, number>();
  byGood.set(event.goodId, (byGood.get(event.goodId) ?? 0) + event.made);
  madeThisMonth.set(event.marketId, byGood);
  const name = event.goodId === CHARCOAL.i ? "Charcoal" : SMITH.get(event.goodId);
  if (!name) return;
  const row = (smith[event.marketId] ??= {});
  row[name] = (row[name] ?? 0) + event.made;
});

// H41 (INGOT_DEMAND=made): the towns' metal input demand counted at what each market made of each good last month,
// up to its floor, instead of the floor alone (markets-generator.ts addCalibratedMetalInputDemand).
if (process.env.INGOT_DEMAND === "made") {
  M.addCalibratedMetalInputDemand = (goods: any[], demandByMarket: Map<number, Map<number, number>>) => {
    if (!getEconomyCalibrationState().applyCalibration) return;
    const goodsById = new Map(goods.map(good => [good.i, good]));
    const recipeCost = (recipe: Record<string, number>) =>
      Object.entries(recipe).reduce((sum, [id, amount]) => sum + amount * (goodsById.get(+id)?.value ?? 0), 0);
    const metalRecipes = goods.flatMap(good => {
      if (!getGoodDemandCalibration(good.name)) return [];
      const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
      const inputs = Object.entries(recipe ?? {}).flatMap(([id, amount]) => {
        const ingredient = goodsById.get(+id);
        return ingredient && isMineOrFurnaceGood(ingredient) ? [{ goodId: ingredient.i, amount: amount as number }] : [];
      });
      return inputs.length ? [{ good, inputs }] : [];
    });
    const world = getWorldContext();
    const rate = Math.max(0, world.populationRate ?? 0) || 1;
    const floors = new Map<number, Map<number, number>>();
    const burgLots: [number, any, number][] = [];
    for (const burg of world.pack.burgs) {
      const population = burg?.population ?? 0;
      if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
      for (const entry of metalRecipes) {
        const lots = getCalibratedMonthlyLots({
          goodName: entry.good.name,
          laborPeopleBurg: laborPeople(population, rate),
          port: Boolean(burg.port),
          capital: Boolean(burg.capital),
          market: { i: burg.market }
        });
        if (!(lots > 0)) continue;
        const byGood = floors.get(burg.market) ?? new Map<number, number>();
        byGood.set(entry.good.i, (byGood.get(entry.good.i) ?? 0) + lots);
        floors.set(burg.market, byGood);
        burgLots.push([burg.market, entry, lots]);
      }
    }
    for (const [marketId, entry, lots] of burgLots) {
      const floor = floors.get(marketId)?.get(entry.good.i) ?? 0;
      const made = madeLastMonth.get(marketId)?.get(entry.good.i) ?? 0;
      const share = floor > 0 ? Math.min(1, made / floor) : 0;
      const byGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      for (const { goodId, amount } of entry.inputs) byGood.set(goodId, (byGood.get(goodId) ?? 0) + lots * share * amount);
      demandByMarket.set(marketId, byGood);
    }
  };
}

const originalPricing = M.initializeMarketPrices.bind(M);
M.initializeMarketPrices = (...args: unknown[]) => {
  if (!recording) return originalPricing(...args);
  if (SAND)
    for (const market of getMarkets()) {
      const used = market?.rawProcessingUse?.[SAND.i];
      if (used) sandProcessing[market.i] = r(used, 3);
    }
  const stock: Record<number, Record<number, number>> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row: Record<number, number> = {};
    for (const id of PRICED_IDS) row[id] = market.goods[id]?.stock ?? 0;
    stock[market.i] = row;
  }
  const result = originalPricing(...args);
  const book = (peekEconomySlice() as any)?.goodsAnnualBalance;
  const bucket = book?.months?.[book.months.length - 1];
  for (const [marketId, byGood] of Object.entries((bucket?.demand ?? {}) as Record<string, Record<string, number>>)) {
    for (const [goodId, demand] of Object.entries(byGood)) {
      if (!PRICED_IDS.has(Number(goodId)) || !(demand > 0)) continue;
      (pricing[Number(marketId)] ??= {})[Number(goodId)] = [r(demand, 3), r(stock[Number(marketId)]?.[Number(goodId)] ?? 0, 3)];
    }
  }
  return result;
};

// H22: the town smiths' Horseshoes and Tools (copied in spirit from smith-labour-20261220/shoeTrace.mts).
if (traceSmith) {
  const proto = ProductionModule.prototype as any;
  let current: Map<number, any> | null = null;
  const shelf = (market: any, goodId: number) => r(market?.goods?.[goodId]?.stock ?? 0, 3);
  const runWorkerLoop = proto.runWorkerLoop;
  proto.runWorkerLoop = function (index: any, state: any) {
    current = null;
    if (recording) {
      const rows = new Map<number, any>();
      for (const [id] of TRACED) {
        const target0 = state.remainingCalibratedLots?.get(id) ?? 0;
        if (target0 > 0)
          rows.set(id, {
            burg: state.burg.i,
            market: state.market.i,
            good: id,
            target0: r(target0, 5),
            ordered: r(state.orderedCalibratedLots?.get(id) ?? 0, 5),
            plans: 0,
            plan: null,
            made: 0,
            makes: 0,
            last: null
          });
      }
      if (rows.size) current = rows;
    }
    const result = runWorkerLoop.call(this, index, state);
    if (current) {
      for (const row of current.values()) {
        row.left = r(state.remainingCalibratedLots.get(row.good) ?? 0, 5);
        smithTrace.push(row);
      }
    }
    current = null;
    return result;
  };
  const planGoodAction = proto.planGoodAction;
  proto.planGoodAction = function (
    index: any,
    state: any,
    good: any,
    target: number,
    step: number,
    workersLeft: number,
    effect: any,
    path: boolean[],
    constraints?: Set<string>
  ) {
    const row = current && !(path ?? []).some(Boolean) ? current.get(good.i) : undefined;
    const before = row ? new Set(constraints ?? []) : null;
    const plan = planGoodAction.call(this, index, state, good, target, step, workersLeft, effect, path, constraints);
    if (row) {
      row.plans++;
      // The first plan with lots to make: the pass first asks with none.
      if (!row.plan && target > 0) {
        const recipe = good.recipes?.[0] ?? {};
        row.plan = {
          units: r(target, 5),
          workersLeft: r(workersLeft, 4),
          ok: Boolean(plan),
          added: [...(constraints ?? [])].filter(c => !before!.has(c)),
          shelves: Object.fromEntries(
            Object.entries(recipe).map(([name, amount]) => {
              const input = getGoods().find(g => g.name === name || String(g.i) === name);
              return [name, [input ? shelf(state.market, input.i) : 0, r(target * (amount as number), 5)]];
            })
          ),
          treasury: r(state.burg.treasury ?? 0, 2),
          // H38: the good's price and its inputs' prices at the plan, and the plan's projected gain.
          price: r(state.market.goods?.[good.i]?.price ?? 0, 4),
          inputPrices: Object.fromEntries(
            Object.keys(recipe).map(name => {
              const input = getGoods().find(g => g.name === name || String(g.i) === name);
              return [name, input ? r(state.market.goods?.[input.i]?.price ?? 0, 4) : 0];
            })
          ),
          gain: plan ? r(plan.projectedGain ?? 0, 4) : null
        };
      }
    }
    return plan;
  };
  const execute = proto.executeManufacture;
  proto.executeManufacture = function (state: any, index: any, decision: any, laborBudget: number) {
    const row = current?.get(decision.action.good.i);
    const treasury = row ? r(state.burg.treasury ?? 0, 2) : 0;
    const result = execute.call(this, state, index, decision, laborBudget);
    if (row) {
      row.makes++;
      row.made = r(row.made + result.yieldLots, 5);
      row.last = {
        made: r(result.yieldLots, 5),
        maxYield: r(decision.action.maxYield, 3),
        laborBudget: r(laborBudget, 4),
        treasury,
        ingot: shelf(state.market, INGOT.i),
        charcoal: shelf(state.market, CHARCOAL.i)
      };
    }
    return result;
  };
}

const production = () => {
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  const byGood: Record<number, number> = {};
  const byMarket: Record<number, Record<number, number>> = {};
  for (const [key, v] of Object.entries(totals)) {
    const [marketId, goodId] = key.split(":").map(Number);
    byGood[goodId] = (byGood[goodId] ?? 0) + v;
    if (SHORT_IDS.has(goodId)) (byMarket[goodId] ??= {})[marketId] = v;
  }
  return { byGood, byMarket };
};
let lastProduction = production();
// H30: every change of the market an iron or other mine is anchored to, from the first month on.
const mineMarkets = new Map(getMineOperations().map(m => [m.i, m.marketId]));

const goods = getGoods().filter(isGoodEnabled);
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    goods: goods.map(g => [g.i, g.name, g.value]),
    byproductMonths: getMarketSettings().byproductPriceStockMonths,
    noLandedFloor: process.env.NO_LANDED_FLOOR === "1",
    traceSmith
  })}\n`
);

for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  money = {};
  goodMoney = {};
  deals = {};
  smith = {};
  ingotDeals = {};
  pricing = {};
  stages = {};
  ingotStagesByExporter = {};
  smithTrace = [];
  madeLastMonth = madeThisMonth;
  madeThisMonth = new Map();
  leadBuilding = {};
  sandProcessing = {};
  ironMines = [];
  ironSmelters = [];
  const fuel = recording ? getMonthlyHouseholdFuelDemands() : null;
  await advanceWorld(host, { months: 1 });
  const record: Record<string, unknown> = {
    month,
    money: Object.fromEntries(Object.entries(money).map(([k, v]) => [k, r(v, 2)])),
    goodMoney: Object.fromEntries(
      Object.entries(goodMoney).map(([g, byChannel]) => [
        g,
        Object.fromEntries(Object.entries(byChannel).map(([c, [a, u]]) => [c, [r(a, 2), r(u, 2)]]))
      ])
    )
  };
  const produced = production();
  if (recording) {
    const burgs = getWorldContext().pack.burgs;
    const town = new Map<number, [number, number]>();
    for (const burg of burgs) {
      if (!burg?.i || burg.removed || !burg.market) continue;
      const row = town.get(burg.market) ?? [0, 0];
      row[0] += burg.treasury ?? 0;
      row[1] += getHouseholdWealth(burg.i);
      town.set(burg.market, row);
    }
    const months = getMarketSettings().byproductPriceStockMonths;
    const markets: Record<number, unknown> = {};
    for (const market of getMarkets()) {
      if (!market) continue;
      const prices: Record<number, [number, number]> = {};
      for (const good of goods) {
        const row = market.goods[good.i];
        if (!row) continue;
        prices[good.i] = [r(row.price ?? 0), r(row.stock ?? 0, 2)];
      }
      const targets: Record<number, number> = {};
      for (const good of BYPRODUCTS) {
        const terms = market.ruralPriceTerms?.[good.i];
        if (terms) targets[good.i] = r(terms[2] / months, 4);
      }
      const need = fuel?.get(market.i);
      const huts = market.forestGlasshouses as any;
      markets[market.i] = {
        cash: r(market.marketTreasury?.balance ?? 0, 2),
        townTreasury: r(town.get(market.i)?.[0] ?? 0, 2),
        townHouseholds: r(town.get(market.i)?.[1] ?? 0, 2),
        rural: r(getRuralHouseholdWealth(market), 2),
        goods: prices,
        byproductTargets: targets,
        townFuel: need
          ? [r(need.urbanLots, 4), r(need.urbanDemand, 4), r(market.heatingLedger?.urbanFuelSpending ?? 0, 2)]
          : null,
        // H25: the forest glasshouses' month: wains made, the wains the families could work, the smoothed draw, and
        // the Glass and White sand left at the month's end.
        glassHuts:
          huts && huts.capacityLots > 0 && GLASS && SAND
            ? [
                r(huts.lots ?? 0, 3),
                r(huts.capacityLots, 3),
                r(huts.monthlyDraw ?? 0, 3),
                r(market.goods[GLASS.i]?.stock ?? 0, 3),
                r(market.goods[SAND.i]?.stock ?? 0, 3),
                r(getRuralHouseholdWealth(market), 2),
                r(market.marketTreasury?.balance ?? 0, 2),
                r(market.goods[GLASS.i]?.price ?? 0, 4),
                r(market.goods[SAND.i]?.price ?? 0, 4)
              ]
            : null,
        // H28: the sand the farms offered and the market did not buy, as the market keeps it.
        sandUnsold: SAND ? r(market.unsoldRuralGoods?.[SAND.i] ?? 0, 3) : 0
      };
    }
    const madeThisMonth: Record<number, number> = {};
    for (const [id, total] of Object.entries(produced.byGood)) {
      const delta = total - (lastProduction.byGood[Number(id)] ?? 0);
      if (delta) madeThisMonth[Number(id)] = r(delta, 2);
    }
    const shortMade: Record<number, Record<number, number>> = {};
    for (const [goodId, byMarket] of Object.entries(produced.byMarket))
      for (const [marketId, total] of Object.entries(byMarket)) {
        const delta = total - (lastProduction.byMarket[Number(goodId)]?.[Number(marketId)] ?? 0);
        if (delta) (shortMade[Number(goodId)] ??= {})[Number(marketId)] = r(delta, 3);
      }
    const floors: Map<number, Map<number, number>> = landedCostFloors(goods);
    const landed: Record<number, number> = {};
    for (const [marketId, byGood] of floors) {
      const v = byGood.get(INGOT.i);
      if (v !== undefined) landed[marketId] = r(v);
    }
    Object.assign(record, {
      markets,
      produced: madeThisMonth,
      shortMade,
      deals: Object.fromEntries(Object.entries(deals).map(([g, [n, u, v]]) => [g, [n, r(u, 2), r(v, 2)]])),
      smith: Object.fromEntries(
        Object.entries(smith).map(([m, row]) => [m, Object.fromEntries(Object.entries(row).map(([k, v]) => [k, r(v, 2)]))])
      ),
      ingotDeals: Object.fromEntries(Object.entries(ingotDeals).map(([m, [a, b]]) => [m, [r(a, 2), r(b, 2)]])),
      landed,
      pricing,
      stages,
      ingotStagesByExporter,
      smithTrace,
      ironMines,
      ironSmelters,
      // H35, H36: each market's adults left by its towns' own slots and its works' crews (population points).
      staffing: Object.fromEntries(
        [...getExtractionStaffing()].map(([m, { adults, rows }]) => [
          m,
          {
            adults: r(adults, 4),
            rows: rows.map(x => [x.kind, x.id, x.depositId, r(x.crewPoints, 4), r(x.hiringShare, 3), r(x.workerPoints, 4)])
          }
        ])
      ),
      leadBuilding: Object.fromEntries(Object.entries(leadBuilding).map(([m, [a, b]]) => [m, [r(a, 4), r(b, 4)]])),
      sandProcessing
    });
  }
  lastProduction = produced;
  const moves: [number, number, number][] = [];
  for (const mine of getMineOperations()) {
    const before = mineMarkets.get(mine.i);
    if (before !== undefined && before !== mine.marketId) moves.push([mine.i, before, mine.marketId]);
    mineMarkets.set(mine.i, mine.marketId);
  }
  if (moves.length) record.mineMoves = moves;
  if (month === 24 || month === 36) {
    const balance = getGoodsAnnualBalance({ scope: "world", months: 12 }) as any;
    record.balance = Object.fromEntries(
      (balance.rows ?? [])
        .filter((row: any) => PRICED_IDS.has(row.goodId) || ["Wood", "Potash"].includes(row.goodName))
        .map((row: any) => [
          row.goodId,
          {
            demand: row.demand === null ? null : r(row.demand, 1),
            uses: [r(row.uses[0], 1), r(row.uses[1], 1)],
            supply: [r(row.supply[0], 1), r(row.supply[1], 1)],
            groups: Object.fromEntries(
              Object.entries(row.groups ?? {}).map(([k, v]: [string, any]) => [k, Array.isArray(v) ? r(v[0], 1) : v])
            ),
            unused: [r(row.unused[0], 1), r(row.unused[1], 1)],
            entries: Object.fromEntries(
              Object.entries(row.entries ?? {}).map(([k, v]: [string, any]) => [k, [r(v[0], 2), r(v[1], 2)]])
            )
          }
        ])
    );
  }
  appendFileSync(output, `${JSON.stringify(record)}\n`);
  console.error(`[follow] month ${month}`);
}
process.exit(0);
