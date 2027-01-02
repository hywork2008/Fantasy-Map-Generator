import { getMarkets, getMetallurgWorkOrders, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import {
  calibratedReserveFactor,
  getCalibratedMonthlyLots,
  getGoodDemandCalibration,
  getTownStoneMonthlyTonnes,
  recipesForIndustrialDemand
} from "../craftDemandCalibration";
import { laborPeople } from "../craftScale";
import { getMarketPriceLevel } from "../currencySufficiency";
import { getFarmToolsDemandByMarket } from "../farmToolsOrder";
import { hasForestGlasshouses } from "../forestGlasshouses";
import { type Good, isMineOrFurnaceGood } from "../goods-generator";
import { getIronwareTradeDemandByMarket } from "../ironwareTradeDemand";
import { HARVEST_BYPRODUCTS, isStockPricedByproduct, SLAUGHTER_BYPRODUCTS } from "../marketPricing";
import { MerchantYardMaterials } from "../merchantYardMaterials";
import { getMercurialTherapyTradeDemand } from "../mercurialTherapySupply";
import { SmelterOreDemand } from "../smelterOreDemand";
import { getMonthlyTownSoapDemand, isTownSoapEnabled, isTownSoapGood, type TownSoapGood } from "../townSoap";
import { getTownPotterShare } from "../villageKilns";
import type { MarketLookup } from "./marketNetwork";

/**
 * State armories place their equipment orders through MetallurgWork rather than population
 * demand. Treat an open order as finished-Good demand at its destination market so a surplus
 * produced elsewhere can reach the armory instead of remaining stranded at its source. Every
 * open forge order (the town smiths' Tools as well as the State's) also asks for its materials
 * — Ingots, Bronze, Charcoal — at its destination, so a furnace's Ingots can travel to the towns
 * that forge them (docs/plan/farm-labour-calibration.md §17).
 */
export function collectOutstandingStateMetallurgDemand(goods: readonly Good[]): Map<number, Map<number, number>> {
  const enabledGoodIds = new Set(goods.map(good => good.i));
  const demandByMarket = new Map<number, Map<number, number>>();
  const add = (marketId: number, goodId: number, units: number): void => {
    if (!(units > 0) || !enabledGoodIds.has(goodId)) return;
    const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
    demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
    demandByMarket.set(marketId, demandByGood);
  };

  for (const order of getMetallurgWorkOrders()) {
    if (order.status === "completed") continue;
    const outstandingUnits = Math.max(0, order.requestedUnits - order.completedUnits);
    if (outstandingUnits <= 0) continue;

    if (order.ownerKind === "state") add(order.destinationMarketId, order.productGoodId, outstandingUnits);
    const requestedUnits = Math.max(0.001, order.requestedUnits);
    for (const material of order.materials) {
      add(order.destinationMarketId, material.goodId, material.units * (outstandingUnits / requestedUnits));
    }
  }

  return demandByMarket;
}

/**
 * Dug goods whose calibrated lots addTownMasonryDemand counts: the Clay of the brick and the pottery is tagged a
 * mineral, so it was asked for twice (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A1).
 */
const COUNTED_BY_MASONRY: ReadonlySet<string> = new Set(["Clay"]);

/**
 * The town smiths forge Tools and the other household metal goods to a per-head lot target
 * (craftDemandCalibration.ts), not to market demand, so their Ingots never showed up as demand
 * anywhere a furnace's surplus could be sent. Adds each market's monthly Ore and Ingot need for
 * its towns' calibrated lots, through each good's typical recipe (docs/plan/farm-labour-calibration.md §17).
 */
export function addCalibratedMetalInputDemand(
  goods: readonly Good[],
  demandByMarket: Map<number, Map<number, number>>
): void {
  if (!getEconomyCalibrationState().applyCalibration) return;
  const goodsById = new Map(goods.map(good => [good.i, good]));
  const recipeCost = (recipe: Record<string, number>): number =>
    Object.entries(recipe).reduce((sum, [id, amount]) => sum + amount * (goodsById.get(+id)?.value ?? 0), 0);
  const metalRecipes = goods.flatMap(good => {
    if (!getGoodDemandCalibration(good.name)) return [];
    const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
    const inputs = Object.entries(recipe ?? {}).flatMap(([id, amount]) => {
      const ingredient = goodsById.get(+id);
      return ingredient && isMineOrFurnaceGood(ingredient) && !COUNTED_BY_MASONRY.has(ingredient.name)
        ? [{ goodId: ingredient.i, amount, ingot: ingredient.tags.includes("ingot") }]
        : [];
    });
    return inputs.length ? [{ good, inputs }] : [];
  });
  if (!metalRecipes.length) return;
  type MetalRecipe = (typeof metalRecipes)[number];
  const marketsById = new Map(getMarkets().map(market => [market.i, market]));
  const lotsByMarket = new Map<number, Map<MetalRecipe, number>>();

  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  for (const burg of getWorldContext().pack.burgs) {
    const population = burg?.population ?? 0;
    if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
    const laborPeopleBurg = laborPeople(population, populationRate);
    const market = marketsById.get(burg.market);
    for (const recipe of metalRecipes) {
      const { good } = recipe;
      // The market's forest glasshouses make an inland town's Glass, from sand they dig (burgProductionState.ts).
      if (good.name === "Glass" && !burg.port && hasForestGlasshouses(market)) continue;
      // The market's own buyers: its horses' shoes and harness, its countryside's cauldrons and militia arms
      // (docs/plan/arms-stockpile.md §4.4).
      const lots = getCalibratedMonthlyLots({
        goodName: good.name,
        laborPeopleBurg,
        port: Boolean(burg.port),
        capital: Boolean(burg.capital),
        market: { i: burg.market }
      });
      if (!(lots > 0)) continue;
      const lotsOfGood = lotsByMarket.get(burg.market) ?? new Map<MetalRecipe, number>();
      lotsOfGood.set(recipe, (lotsOfGood.get(recipe) ?? 0) + lots);
      lotsByMarket.set(burg.market, lotsOfGood);
    }
  }
  for (const [marketId, lotsOfGood] of lotsByMarket) {
    const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
    for (const [{ good, inputs }, lots] of lotsOfGood) {
      // The workshops stop at months of a good in stock, and so does what they ask of its materials: sand was asked
      // for glass that stood unsold (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A3). The ingots keep the
      // whole floor: braked, the furnaces cut their first year's make by a third, and by the third the iron was dearer
      // on two maps of four (docs/analytics/demand-fixes-20261226.md).
      const made = lots * calibratedReserveFactor(marketsById.get(marketId)?.goods[good.i]?.stock ?? 0, lots);
      for (const { goodId, amount, ingot } of inputs) {
        const units = (ingot ? lots : made) * amount;
        if (units > 0) demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
      }
    }
    demandByMarket.set(marketId, demandByGood);
  }
}

/**
 * Each market's monthly floor of a good its towns make to a calibrated target (craftDemandCalibration.ts): the
 * Charcoal sacks their forged goods' floors burn, for the Charcoal price (docs/plan/arms-stockpile.md §9.13 H11; the
 * furnaces burn their own kilns' Charcoal and are not counted), and the Tools the towns and their farms wear out, for
 * the Tools price (H40).
 */
export function collectTownFloorDemand(
  goods: readonly Good[],
  goodName: string
): { goodId: number; lots: Map<number, number> } | undefined {
  if (!getEconomyCalibrationState().applyCalibration) return undefined;
  const floorGood = goods.find(good => good.name === goodName);
  if (!floorGood) return undefined;
  const lots = new Map<number, number>();
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  for (const burg of getWorldContext().pack.burgs) {
    const population = burg?.population ?? 0;
    if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
    const monthly = getCalibratedMonthlyLots({
      goodName: floorGood.name,
      laborPeopleBurg: laborPeople(population, populationRate),
      port: Boolean(burg.port),
      capital: Boolean(burg.capital),
      market: { i: burg.market }
    });
    if (monthly > 0) lots.set(burg.market, (lots.get(burg.market) ?? 0) + monthly);
  }
  return { goodId: floorGood.i, lots };
}

/**
 * Adds the Stone and the Brick each market's builders lay a month (townBrickFloor.ts), and the Clay of it and of the towns' pottery,
 * for the prices, the farms' digging (clayPits.ts) and the trade (docs/plan/bulk-building-materials-1300.md §9,
 * Decisions 8A, 11A and 12A). The firing Wood is in the woodcutters' draw once it is burned.
 */
export function addTownMasonryDemand(
  network: MarketLookup,
  goods: readonly Good[],
  demandByMarket: Map<number, Map<number, number>>
): void {
  if (!getEconomyCalibrationState().applyCalibration) return;
  const stone = goods.find(good => good.name === "Stone");
  for (const market of stone ? getMarkets() : []) {
    const tonnes = getTownStoneMonthlyTonnes(market.i);
    if (!stone || !(tonnes > 0)) continue;
    const demandByGood = demandByMarket.get(market.i) ?? new Map<number, number>();
    demandByGood.set(stone.i, (demandByGood.get(stone.i) ?? 0) + tonnes);
    demandByMarket.set(market.i, demandByGood);
  }
  const floor = collectTownFloorDemand(goods, "Brick");
  const brick = floor && goods.find(good => good.i === floor.goodId);
  if (!floor || !brick) return;
  const clay = goods.find(good => good.name === "Clay");
  const clayPerWain = clay ? (brick.recipes?.[0]?.[clay.i] ?? 0) : 0;
  const pottery = clay && collectTownFloorDemand(goods, "Ceramics");
  const clayPerPotteryLot = (clay && goods.find(good => good.i === pottery?.goodId)?.recipes?.[0]?.[clay.i]) || 0;
  if (clay && pottery && clayPerPotteryLot > 0) {
    for (const [marketId, lots] of pottery.lots) {
      // The potters stop at months of ware in stock, and so does their Clay. The village kilns dig their own.
      const market = network.get(marketId);
      const made =
        lots * getTownPotterShare(market) * calibratedReserveFactor(market?.goods[pottery.goodId]?.stock ?? 0, lots);
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(clay.i, (demandByGood.get(clay.i) ?? 0) + made * clayPerPotteryLot);
      demandByMarket.set(marketId, demandByGood);
    }
  }
  for (const [marketId, wains] of floor.lots) {
    const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
    demandByGood.set(brick.i, (demandByGood.get(brick.i) ?? 0) + wains);
    if (clay && clayPerWain > 0) demandByGood.set(clay.i, (demandByGood.get(clay.i) ?? 0) + wains * clayPerWain);
    demandByMarket.set(marketId, demandByGood);
  }
}

/**
 * Each market's monthly town targets of the goods its towns buy to a target (`householdPurchase`),
 * and the slaughter by-products those targets and the other calibrated floors take as inputs
 * (docs/plan/byproduct-prices.md §3).
 */
export function collectTownTargetDemand(
  network: MarketLookup,
  goods: readonly Good[]
): Map<number, Map<number, number>> {
  const demandByMarket = new Map<number, Map<number, number>>();
  const goodsById = new Map(goods.map(good => [good.i, good]));
  const recipeCost = (recipe: Record<string, number>): number =>
    Object.entries(recipe).reduce((sum, [id, amount]) => sum + amount * (goodsById.get(+id)?.value ?? 0), 0);
  const rows = goods.flatMap(good => {
    const row = getGoodDemandCalibration(good.name);
    if (!row) return [];
    const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
    const inputs = Object.entries(recipe ?? {}).flatMap(([id, amount]) => {
      const ingredient = goodsById.get(+id);
      return ingredient && SLAUGHTER_BYPRODUCTS.has(ingredient.name) ? [{ goodId: ingredient.i, amount }] : [];
    });
    // The parish and great-house lights were wax whatever the typical recipe: count the wax of the
    // recipe that takes it (docs/plan/wax-pricing.md §3.1).
    for (const other of good.recipes ?? []) {
      for (const [id, amount] of Object.entries(other)) {
        const ingredient = goodsById.get(+id);
        if (!ingredient || !HARVEST_BYPRODUCTS.has(ingredient.name) || !isStockPricedByproduct(ingredient)) continue;
        if (!inputs.some(input => input.goodId === ingredient.i)) inputs.push({ goodId: ingredient.i, amount });
      }
    }
    return row.householdPurchase || inputs.length ? [{ good, own: Boolean(row.householdPurchase), inputs }] : [];
  });
  if (!rows.length) return demandByMarket;
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  for (const burg of getWorldContext().pack.burgs) {
    const population = burg?.population ?? 0;
    if (!burg?.i || burg.removed || !burg.market || !(population > 0)) continue;
    const market = network.get(burg.market);
    const laborPeopleBurg = laborPeople(population, populationRate);
    const demandByGood = demandByMarket.get(burg.market) ?? new Map<number, number>();
    for (const { good, own, inputs } of rows) {
      const lots = getCalibratedMonthlyLots({
        goodName: good.name,
        laborPeopleBurg,
        port: Boolean(burg.port),
        capital: Boolean(burg.capital),
        market
      });
      if (!(lots > 0)) continue;
      if (own) demandByGood.set(good.i, (demandByGood.get(good.i) || 0) + lots);
      for (const { goodId, amount } of inputs)
        demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + lots * amount);
    }
    demandByMarket.set(burg.market, demandByGood);
  }
  return demandByMarket;
}

/**
 * Farms buy Tools once a year through their market (agTechInvestment.ts), but Tools carry no
 * household demand (`residualWeight: 0`), so no market asked for them and they stayed where they
 * were forged. Adds the Tools each market's farms will buy (docs/plan/farm-labour-calibration.md §19).
 */
export function addFarmToolsDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
  const tools = goods.find(good => good.name === "Tools");
  if (!tools) return;
  for (const [marketId, units] of getFarmToolsDemandByMarket(tools)) {
    const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
    demandByGood.set(tools.i, (demandByGood.get(tools.i) || 0) + units);
    demandByMarket.set(marketId, demandByGood);
  }
}

/**
 * The iron goods the towns, farm families and states buy each month (ironwareTradeDemand.ts, docs/plan/iron-supply.md
 * §25.4 option N5). Bought from the market stock but asked of no market: Nails, Cauldrons and Horseshoes had no trade
 * demand where no yard stood, and a market whose smiths made none stayed empty beside a market piled with them.
 */
export function addIronwareBuyerDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
  const traded = new Set(goods.map(good => good.i));
  for (const [marketId, byGood] of getIronwareTradeDemandByMarket()) {
    for (const [goodId, units] of byGood) {
      if (!traded.has(goodId) || !(units > 0)) continue;
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
      demandByMarket.set(marketId, demandByGood);
    }
  }
}

/**
 * The materials of the hulls the State does not own, three months of each yard's work
 * (docs/plan/merchant-yard-material-supply.md §4). The total, not net of the stock: the trade
 * keeps its own reserve above the demand, and a net shortfall would put the yard's market up as
 * an exporter of the very materials it waits for.
 */
/**
 * The Ore stock each market's furnaces need for a full month (SmelterOreDemand,
 * docs/plan/iron-supply.md §11.5 option F): without it the Ore a furnace drew was demand nowhere, its
 * price sat at the floor, the mines laid off and no market bought Ore from a treeless district.
 * Capped at what the furnaces can pay (§12.4 option H): uncapped, the Ore rose to twice its value and
 * above what its Ingot fetched. The furnaces' Wood bids come the same way (docs/plan/iron-distribution.md §5
 * J-1.6 step 2, option L2a).
 */
export function addSmelterOreDemand(
  network: MarketLookup,
  goods: readonly Good[],
  demandByMarket: Map<number, Map<number, number>>
): void {
  const goodsById = new Map(goods.map(good => [good.i, good]));
  for (const marketId of SmelterOreDemand.getMarketIds()) {
    const market = network.get(marketId);
    if (!market) continue;
    const priceLevel = getMarketPriceLevel(market);
    for (const goodId of SmelterOreDemand.getGoodIds(marketId)) {
      const good = goodsById.get(goodId);
      if (!good) continue;
      // Only as much as the furnaces would buy at the price it brings (§12.4 option H).
      const units = SmelterOreDemand.getAffordableDemand(
        marketId,
        goodId,
        market.goods[goodId]?.stock ?? 0,
        good.value * priceLevel
      );
      if (!(units > 0)) continue;
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
      demandByMarket.set(marketId, demandByGood);
    }
  }
}

export function addMerchantYardMaterialDemand(
  goods: readonly Good[],
  demandByMarket: Map<number, Map<number, number>>
): void {
  const traded = new Set(goods.map(good => good.i));
  for (const marketId of MerchantYardMaterials.getMarketIds()) {
    for (const [goodId, units] of MerchantYardMaterials.getDemandByGood(marketId)) {
      if (!traded.has(goodId) || !(units > 0)) continue;
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
      demandByMarket.set(marketId, demandByGood);
    }
  }
}

/**
 * Mercury or Cinnabar the apothecaries of each market treated the great pox with last year
 * (docs/plan/technology-tree-and-erroneous-knowledge.md §6.3 Phase 4), so trade carries it from
 * the mining districts. Empty while erroneous knowledge is off.
 */
export function addMercurialTherapyDemand(
  goods: readonly Good[],
  demandByMarket: Map<number, Map<number, number>>
): void {
  for (const [marketId, byName] of getMercurialTherapyTradeDemand()) {
    for (const [name, units] of byName) {
      const good = goods.find(candidate => candidate.name === name);
      if (!good || !(units > 0)) continue;
      const demandByGood = demandByMarket.get(marketId) ?? new Map<number, number>();
      demandByGood.set(good.i, (demandByGood.get(good.i) || 0) + units);
      demandByMarket.set(marketId, demandByGood);
    }
  }
}

/**
 * The towns' soap need of each market and the ingredients of its typical recipe
 * (docs/plan/town-soap.md §3.3). An ingredient is asked for only where the market holds the
 * recipe's other ingredients: a market without oil buys its white soap made, not barilla.
 */
export function addTownSoapDemand(goods: readonly Good[], demandByMarket: Map<number, Map<number, number>>): void {
  if (!isTownSoapEnabled()) return;
  const goodsById = new Map(goods.map(good => [good.i, good]));
  const soaps = goods.flatMap(good => {
    if (!isTownSoapGood(good.name)) return [];
    // The cheapest recipe at base value whose ingredients the world knows.
    let best: { id: number; amount: number }[] | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const recipe of good.recipes ?? []) {
      const inputs = Object.entries(recipe).map(([id, amount]) => ({ id: +id, amount }));
      if (inputs.some(({ id }) => !goodsById.has(id))) continue;
      const cost = inputs.reduce((sum, { id, amount }) => sum + amount * (goodsById.get(id)?.value ?? 0), 0);
      if (cost < bestCost) {
        best = inputs;
        bestCost = cost;
      }
    }
    return [{ good, name: good.name as TownSoapGood, inputs: best ?? [] }];
  });
  for (const market of getMarkets()) {
    const demandByGood = demandByMarket.get(market.i) ?? new Map<number, number>();
    for (const { good, name, inputs } of soaps) {
      const units = getMonthlyTownSoapDemand(market, name);
      if (!(units > 0)) continue;
      demandByGood.set(good.i, (demandByGood.get(good.i) || 0) + units);
      for (const { id, amount } of inputs) {
        const others = inputs.filter(other => other.id !== id);
        if (others.some(other => (market.goods[other.id]?.stock ?? 0) <= 0.01)) continue;
        demandByGood.set(id, (demandByGood.get(id) || 0) + units * amount);
      }
    }
    demandByMarket.set(market.i, demandByGood);
  }
}
