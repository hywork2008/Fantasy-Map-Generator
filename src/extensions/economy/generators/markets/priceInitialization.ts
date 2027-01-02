import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { minmax, rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getWoolBarterExportDemand } from "../byproductExport";
import {
  closeStockLimitedUse,
  getHarvestYearMonthlyStock,
  getHarvestYearNeed,
  getYearlyWorksUse,
  takeMeanClothUse
} from "../clothUse";
import { getGoodDemandCalibration } from "../craftDemandCalibration";
import { getMarketPriceLevel, getMoneyPriceLevelForMarket } from "../currencySufficiency";
import { isOrchardDrink } from "../foodLots";
import { getRecipeCostChoice } from "../foodProcessingEconomics";
import {
  getMonthlyHouseholdContainerDemand,
  getMonthlyHouseholdMarketDemand,
  getPricedSupply
} from "../foodProcessingLedger";
import { type Good, Goods, isGoodEnabled, isMineOrFurnaceGood } from "../goods-generator";
import { recordAnnualDemand } from "../goodsAnnualBalance";
import { getMarketTradeMinimumUnits } from "../goodsTradeLots";
import { applyFodderValue, applyHouseholdGoodValues } from "../householdGoodValues";
import { getIronwareTradeDemandByMarket, getParishLeadDemandByMarket } from "../ironwareTradeDemand";
import { HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR } from "../livestockHerdTargetPolicy";
import {
  isLuxuryValueDemandEnabled,
  LUXURY_STOCK_CYCLES,
  luxuryBudgetByMarketTier,
  luxuryStockTarget
} from "../luxuryDemand";
import { isLuxuryDemandGood } from "../luxuryTiers";
import {
  getPriceFloor,
  getRawGoodTargetPrice,
  hasSettledPrice,
  isGardenFibre,
  isPricedByHouseholdDemand,
  isPricedByStock,
  isStockPricedByproduct,
  LAPLACE_PRICE_SMOOTHING,
  MARKET_MARGIN,
  NARROW_MARGIN_MARKUP_SHARE,
  NARROW_MARGIN_MATERIAL_SHARE,
  NARROW_MARGIN_TOLL_BUFFER,
  PRICE_CEILING_FACTOR,
  PRICE_FLOOR_FACTOR,
  QUARRY_STOCK_MONTHS,
  SLAUGHTER_BYPRODUCTS
} from "../marketPricing";
import { getMarketGood } from "../marketPurchases";
import type { Market } from "../marketTypes";
import { getTradeCargo, isMarketTradePermitted } from "../merchantOrganizations";
import { closeMineralExports } from "../mineralExportMean";
import { getOreAndIngotWorksByMarket } from "../mineralResources";
import { getPayableShare } from "../payableDemand";
import { expectedPortStorageUnitCost } from "../portWarehouses";
import { relaxMarketPrice, roundMarketPrice } from "../priceElasticity";
import { isDrinkContainer, isReturnableDrink } from "../returnableContainers";
import { ShipyardPriceDemand } from "../shipyardPriceDemand";
import { START_LINE_STOCK_GOODS, seedStartLineStock, takeStartLineStockPending } from "../startLineStock";
import { getTextileMarketOrders } from "../textileDemand";
import { getGoodCargoSlotsPerUnit } from "../tradeCargo";
import { getTransportCost, isGoodTradePermittedForShipment } from "../tradeOpportunityEstimator";
import { isWoolCoinSettlementEnabled } from "../woolExport";
import {
  calculateAverageBaseCostByGood,
  calculateGoodDemand,
  calculatePopulationByMarket,
  calculateTextilePopulationByMarket,
  collectConsumerDemand,
  collectIndustrialDemand,
  getTownPeople,
  isDrinkContainerId
} from "./marketDemand";
import type { MarketNetwork } from "./marketNetwork";
import {
  addCalibratedMetalInputDemand,
  addSmelterOreDemand,
  addTownMasonryDemand,
  collectOutstandingStateMetallurgDemand,
  collectTownFloorDemand,
  collectTownTargetDemand
} from "./materialDemand";
import { isFarmgatePaidRuralGood } from "./ruralIntake";
import { WOOD_STOCK_COVER_MONTHS } from "./ruralWood";
import { getExpectedLoadingWaitDays, getImportDuty, getTradeExportTax } from "./tradeTerms";

/**
 * Same exporter/importer market pair shares one caravan and pays `maintenanceCost` once,
 * regardless of how many distinct goods ride along (see runGlobalTrade's route-viability pass).
 */
/**
 * Goods a market without works for them buys in, and whose price is held at what bringing them costs
 * (docs/plan/arms-stockpile.md §9.13 H15): the iron ingots, and the copper, tin and lead ingots, whose market's
 * monthly demand is a fraction of the price ratio's smoothing (`LAPLACE_PRICE_SMOOTHING`, 5 t), so an empty market
 * priced them at their value and no trade carried them (docs/plan/mineral-earth-composition.md §14, Decision 17A).
 * Not silver and gold: the mint takes them at their value.
 */
export const LANDED_COST_FLOOR_GOODS: ReadonlySet<string> = new Set([
  "Iron Ingot",
  "Copper Ingot",
  "Tin Ingot",
  "Lead Ingot"
]);

/**
 * Whether a market's exports of a mine or furnace good count in its next pricing demand (docs/plan/iron-supply.md
 * §16.5 option J): for an ore or ingot only where the market has a mine or furnace for it
 * (`getOreAndIngotWorksByMarket()`, docs/plan/iron-distribution.md §5 J1); other minerals (salt, coal, clay...) have
 * other makers and keep the rule as it was.
 */
export function isExportDemandCounted(
  good: Pick<Good, "name" | "tags">,
  works: ReadonlySet<string> | undefined
): boolean {
  if (!good.tags.some(tag => tag === "ore" || tag === "ingot")) return true;
  return works?.has(good.name.toLowerCase()) ?? false;
}

export function initializeMarketPrices(network: MarketNetwork): void {
  applyHouseholdGoodValues();
  applyFodderValue();
  // stapleFood (Grain) pricing is owned by foodLedgerConsumption.ts's monthly settlement.
  const goods = getGoods()
    .filter(isGoodEnabled)
    .filter(good => !good.tags.includes("stapleFood") && !hasSettledPrice(good));
  // The towns buy their luxuries from a budget (luxuryDemand.ts), as the trade already asks for them; their makers'
  // ingredients keep the per-head derivation, as there (docs/analytics/demand-vs-use-europe-20261226.md §3.2 B3).
  const luxuryBudgets = isLuxuryValueDemandEnabled()
    ? luxuryBudgetByMarketTier(getWorldContext().pack.burgs)
    : undefined;
  const fullConsumerDemandFactors = collectConsumerDemand(goods);
  const consumerDemandFactors = luxuryBudgets ? collectConsumerDemand(goods, true) : fullConsumerDemandFactors;
  const industrialDemandFactors = collectIndustrialDemand(goods, fullConsumerDemandFactors);
  const { average: avgIngredientsCostByGood, byRecipe: recipeBaseCostsByGood } = calculateAverageBaseCostByGood(goods);
  const populationByMarket = calculatePopulationByMarket();
  const textilePopulationByMarket = calculateTextilePopulationByMarket();
  // Ore and Ingots have no cell distribution and no recipe, so neither pass priced them: their
  // price only moved when a sale or a failed purchase pushed it, and a town that never saw an
  // Ingot kept the stale price that made nobody carry one there (docs/plan/farm-labour-calibration.md §17).
  const metalDemandByMarket = collectOutstandingStateMetallurgDemand(goods);
  addCalibratedMetalInputDemand(goods, metalDemandByMarket);
  addSmelterOreDemand(network, goods, metalDemandByMarket);
  // The village churches' lead is bought by the parish, not by a craft (mineral-earth-composition.md §13).
  for (const [marketId, byGood] of getParishLeadDemandByMarket()) {
    const demandByGood = metalDemandByMarket.get(marketId) ?? new Map<number, number>();
    for (const [goodId, units] of byGood) demandByGood.set(goodId, (demandByGood.get(goodId) || 0) + units);
    metalDemandByMarket.set(marketId, demandByGood);
  }
  // The first pricing after world birth opens these goods at their settled stock (startLineStock.ts).
  // Slaughter by-products and the goods the towns buy to a target, priced from the towns'
  // targets against stock (docs/plan/byproduct-prices.md §3).
  const townTargets =
    getMarketSettings().byproductPricing === "stockAndDemand" ? collectTownTargetDemand(network, goods) : undefined;
  const seedStartLine = takeStartLineStockPending();
  const startLine = (good: Good) => seedStartLine && START_LINE_STOCK_GOODS.has(good.name);
  const woolExportDemand = getWoolBarterExportDemand();
  const withWoolCoin = isWoolCoinSettlementEnabled();
  // The month of iron goods the towns and farm families buy (docs/plan/iron-supply.md §25.10 option P1): no per-head
  // factor asks for them, so an empty market's Nails stayed at their value and a market with a month of them fell to
  // a third of it. Not the horseshoes and harness: bought with a set purse, a price they raised bought half as many
  // shoes (§25.12, §25.13).
  const ironwareDemand = getIronwareTradeDemandByMarket({ horseGoods: false });
  // The towns' Charcoal floor, the sacks their smiths' floors burn: the per-head factor asked about 1% of it, so the
  // price sat at the Wood it is burned from and the towns without a furnace burned a third of their floor
  // (docs/plan/arms-stockpile.md §9.13 H11, docs/analytics/price-signal-20261221.md).
  const townCharcoalFloor = collectTownFloorDemand(goods, "Charcoal");
  // The towns' Tools floor, the farms' tools in it: the price asked only for the towns' own, so where ingots were dear
  // the markup sat at its floor and the smiths' floor plans failed for want of a profit (docs/plan/arms-stockpile.md
  // §9.13 H38, H40). The price asks at least the floor.
  const townToolsFloor = collectTownFloorDemand(goods, "Tools");
  // The Stone and Brick the builders lay and the Clay: no per-head factor asks for them.
  const townMasonryDemand = new Map<number, Map<number, number>>();
  addTownMasonryDemand(network, goods, townMasonryDemand);
  // Ore and ingots shipped out count as demand only where a mine or furnace works them (docs/plan/
  // iron-distribution.md §5 J1): in a market without one, the ore the speculative trade brought in and carried on
  // read as demand, held its price near the value and drew the next month's ore there again.
  const oreAndIngotWorks = getOreAndIngotWorksByMarket();
  // What bringing an ingot costs where no works make it, from last month's prices (docs/plan/arms-stockpile.md
  // §9.13 H15).
  const landedCostFloors = network.collectLandedCostFloors(goods, oreAndIngotWorks);

  for (const market of getMarkets()) {
    const population = populationByMarket[market.i] || 0;
    const textileOrders = getTextileMarketOrders(market);
    // A month of the towns' luxury budgets for a good, at its price. The lords' and characters' buying is left out: with
    // it the Glass rose a tenth, sold two fifths less and called in fewer glassmakers (demand-fixes-20261226.md).
    const luxuryMonth = (good: Good): number =>
      luxuryBudgets && isLuxuryDemandGood(good)
        ? luxuryStockTarget(luxuryBudgets.get(market.i), good, market.goods[good.i]?.price || good.value) /
          LUXURY_STOCK_CYCLES
        : 0;
    // Money-supply price level (docs/plan/money-supply-mint.md §4.3): the value every price and
    // price band is reckoned from. 1 when the setting is off.
    const priceLevel = getMarketPriceLevel(market);

    // Raw goods are priced from at least what recipes drew last cycle: the modelled demand left
    // out the town workshops' wool, so wool sat at 0.3 of its value on a month's stock
    // (docs/plan/raw-good-processing-demand.md).
    const processingUse =
      getMarketSettings().rawGoodDemand === "withProcessingUse" ? (market.rawProcessingUse ?? {}) : undefined;
    market.rawProcessingUse = {};
    // Ore and ingots the trade took from here since the last pass: a mining or smelting market is
    // priced right after the month's output is put in, and without its exports it looked glutted
    // and fell to 0.3 of the value while its stock went out (docs/plan/iron-supply.md §16.5 option J).
    const mineralExports = closeMineralExports(market);
    market.rawGoodDemand = {};
    market.ruralPriceTerms = {};
    closeStockLimitedUse(market, goods);

    // First pass: raw goods - price from demand/supply ratio
    for (const good of goods) {
      const mineOrFurnaceGood = isMineOrFurnaceGood(good);
      // Milk, like orchard fruit, is made into cheese where it is drawn and never stands in a town's
      // stock, so the towns' unmet fresh-milk wish would hold it at the ceiling (milk-value-20261117.md).
      const farmgateReferenceGood = good.name === "Apples" || good.name === "Pears" || good.name === "Milk";
      if (townTargets && isStockPricedByproduct(good)) {
        const marketGood = getMarketGood(market, good);
        const baseValue = good.value * priceLevel;
        // A slaughter by-product keeps months of use in stock before it spoils or ships, so its price
        // compares the stock with that many months (docs/plan/tallow-supply-and-farm-uses.md §7).
        const months = SLAUGHTER_BYPRODUCTS.has(good.name) ? getMarketSettings().byproductPriceStockMonths : 1;
        const monthly = townTargets.get(market.i)?.get(good.i) ?? 0;
        const demand = monthly * months;
        // The farms' wax is bought up to the months of this demand (buyRuralGood): without it the record
        // read 0, and a market whose wax was below its value bought none of it (trade-direction-20261130.md §3.1).
        const monthlyDemand = Math.max(monthly, processingUse?.[good.i] ?? 0);
        market.rawGoodDemand[good.i] = rn(monthlyDemand, 4);
        recordAnnualDemand(market, good.i, monthlyDemand);
        market.ruralPriceTerms[good.i] = [0, baseValue, demand];
        const targetPrice = getRawGoodTargetPrice(good, baseValue, demand, marketGood.stock);
        const prevPrice = marketGood.price > 0 ? marketGood.price : baseValue;
        marketGood.price = relaxMarketPrice(
          prevPrice,
          targetPrice,
          getPriceFloor(good, baseValue),
          baseValue * PRICE_CEILING_FACTOR,
          good.name === "Tallow" ? getMarketSettings().tallowPriceAdjustmentRate : undefined
        );
        continue;
      }
      // Wool is shorn from the standing flock, with no cell distribution or recipe, so no pass priced
      // it and only sales pressure moved it, to 0.3 of its value (docs/plan/raw-good-processing-demand.md).
      const shornGood = processingUse !== undefined && good.name === "Wool";
      if (!good.distribution && !mineOrFurnaceGood && !farmgateReferenceGood && !shornGood) {
        // A raw good the farms grow with no cell distribution (olives, dates, chestnuts) has no price from
        // the ratio below, but the market still buys the farms' crop up to the months of its demand
        // (buyRuralGood). Without a record a market whose olives were below their value bought none, and
        // its oil presses went without (docs/analytics/trade-direction-20261130.md §3.1).
        if (!good.recipes?.length && isFarmgatePaidRuralGood(good)) {
          const demand = Math.max(
            calculateGoodDemand(
              network,
              good,
              population,
              textilePopulationByMarket[market.i] || population,
              consumerDemandFactors[good.i] || 0,
              industrialDemandFactors[good.i] || 0,
              market.goods[good.i]?.price,
              market.i,
              textileOrders
            ) + luxuryMonth(good),
            processingUse?.[good.i] ?? 0
          );
          market.rawGoodDemand[good.i] = rn(demand, 4);
          recordAnnualDemand(market, good.i, demand);
          const need = getHarvestYearNeed(market, good);
          if (need !== undefined) {
            const row = getMarketGood(market, good);
            const reference = good.value * priceLevel;
            row.price = relaxMarketPrice(
              row.price > 0 ? row.price : reference,
              getRawGoodTargetPrice(good, reference, need, getHarvestYearMonthlyStock(row.stock)),
              getPriceFloor(good, reference),
              reference * PRICE_CEILING_FACTOR
            );
          }
        }
        continue;
      }
      const marketGood = getMarketGood(market, good);
      if (farmgateReferenceGood) {
        // Source-cell fruit and milk never form a normal raw Market stock. Empty pooled stock is not
        // evidence of farmgate scarcity. Use the explicit bulk reference, including money level.
        const reference = good.value * priceLevel;
        marketGood.price = relaxMarketPrice(
          marketGood.price || reference,
          reference,
          reference * PRICE_FLOOR_FACTOR,
          reference * PRICE_CEILING_FACTOR
        );
        continue;
      }
      const consumerDemand = consumerDemandFactors[good.i] || 0;
      const industrialDemand = industrialDemandFactors[good.i] || 0;
      const modelledDemand =
        calculateGoodDemand(
          network,
          good,
          population,
          textilePopulationByMarket[market.i] || population,
          consumerDemand,
          industrialDemand,
          marketGood.price,
          market.i,
          textileOrders
        ) +
        (mineOrFurnaceGood
          ? (metalDemandByMarket.get(market.i)?.get(good.i) ?? 0) +
            (isExportDemandCounted(good, oreAndIngotWorks.get(market.i)) ? (mineralExports[good.i] ?? 0) : 0)
          : 0) +
        (townMasonryDemand.get(market.i)?.get(good.i) ?? 0) +
        luxuryMonth(good);
      // Wood is priced from the draw the woodcutters cut to, against the months of it they keep in
      // stock: the per-head factors were 3-4% of what heating, building and ships took, so the six
      // months' stock held Wood at its floor (docs/plan/firewood-pricing.md).
      const woodDraw = good.name === "Wood" ? market.woodSupply?.smoothedDraw : undefined;
      const yardBirdDemand =
        good.name in HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR
          ? (getTownPeople(market.i) * HOME_EATEN_YARD_MARKET_HEADS_PER_TOWNSPERSON_YEAR[good.name]) / 12
          : 0;
      // The larger, not the sum: the modelled demand already holds the rural weaving orders.
      const intakeDemand = woodDraw ?? Math.max(modelledDemand, processingUse?.[good.i] ?? 0, yardBirdDemand);
      market.rawGoodDemand[good.i] = rn(intakeDemand, 4);
      // The honey the households eat is in the price, not in the record above: the buying from the farms adds it there
      // itself (buyRuralGood). Left out of both, a market short of honey priced it as if only the brewers of mead asked.
      const demand = intakeDemand + (good.name === "Honey" ? getMonthlyHouseholdMarketDemand(market, good.name) : 0);
      recordAnnualDemand(market, good.i, demand);
      // Include foreign export demand in port wool pricing (without inflating domestic rawGoodDemand keep).
      // initializeMarketPrices() runs after collectRuralProduction() and before settleByproductExport(),
      // so marketGood.stock already contains this cycle's wool awaiting export; adding only unsoldRuralGoods
      // represents total supply entering the port without double-counting shipped lots (sheep-target-setting.md §21–§22).
      const exportDemand = good.name === "Wool" ? (woolExportDemand.get(market.i) ?? 0) : 0;
      const pricingDemand = demand + exportDemand;
      const baseValue = good.value * priceLevel;
      market.ruralPriceTerms[good.i] = [0, baseValue, pricingDemand];
      // Foreign buyers bid only up to the export ceiling, so export demand lifts the target price at most
      // to that ceiling while genuine domestic scarcity can still lift it above the ceiling and pause export.
      // Where they also pay in silver they take every lot the port does not keep at that ceiling, so a port
      // with wool to ship is priced at it: priced from last month's shipments against this month's clip, the
      // price sat at 0.6 of the value (docs/analytics/wool-price-20261218.md, labor-per-good.md §10.16).
      const floor = getPriceFloor(good, baseValue);
      if (startLine(good)) seedStartLineStock(marketGood, good.i, demand);
      const unsoldWool = exportDemand > 0 ? Math.max(0, market.unsoldRuralGoods?.[good.i] ?? 0) : 0;
      // Stone too is priced against the months of it the quarries keep cut.
      const coverMonths =
        woodDraw !== undefined
          ? WOOD_STOCK_COVER_MONTHS
          : good.name === "Stone" && getEconomyCalibrationState().applyCalibration
            ? QUARRY_STOCK_MONTHS
            : // The furnaces work at full crews up to these months of ingots.
              isPricedByStock(good)
              ? Math.max(1, getMarketSettings().smelterHiringStockMonths)
              : isGardenFibre(good)
                ? Math.max(1, getMarketSettings().ruralGoodsStockMonths)
                : 1;
      const pricedStock = (marketGood.stock + unsoldWool) / coverMonths;
      const domesticTarget = getRawGoodTargetPrice(good, baseValue, demand, pricedStock);
      let targetPrice = domesticTarget;
      if (exportDemand > 0) {
        const exportCeiling = baseValue * getMarketSettings().woolExportPriceShare;
        const combinedTarget = getRawGoodTargetPrice(good, baseValue, pricingDemand, pricedStock);
        targetPrice =
          domesticTarget >= exportCeiling
            ? domesticTarget
            : withWoolCoin
              ? exportCeiling
              : Math.min(combinedTarget, exportCeiling);
      }
      // A market that buys its ingots in is priced no lower than what bringing them costs: priced by its stock
      // alone, a lot that came in fell to the iron town's price, and the next lot never paid its carriage
      // (docs/plan/arms-stockpile.md §9.13 H15).
      // The floor is the trade's break-even, so a margin over it lets the lot that keeps the market stocked pay
      // (H23: at break-even the ingots piled up at the works while the markets held at the floor went short).
      const landedCost = landedCostFloors.get(market.i)?.get(good.i);
      if (landedCost !== undefined)
        targetPrice = Math.max(
          targetPrice,
          Math.min(landedCost * (1 + getMarketSettings().landedCostFloorMargin), baseValue * PRICE_CEILING_FACTOR)
        );
      const prevPrice = marketGood.price > 0 ? marketGood.price : baseValue;
      marketGood.price = relaxMarketPrice(prevPrice, targetPrice, floor, baseValue * PRICE_CEILING_FACTOR);
    }

    // Second pass: manufactured goods - average local ingredient cost + demand-scaled value-added.
    // The value-added slice (not the ingredient-cost slice, which stays cost-reflective) shrinks
    // toward zero once a market is oversupplied relative to modeled demand for that specific good
    // and grows when scarce, using the same demand/stock ratio shape as the raw-goods pass above.
    // Without this, a manufactured good's price — and thus its guild's margin-based income
    // (guildTreasury.ts) and the production-decision algorithm's projected gain for it
    // (production-generator.ts) — never responded to how much of it had already piled up unsold,
    // so a handful of high-markup/cheap-input goods (e.g. Paper, Cloth) stayed the most profitable
    // thing to manufacture forever, in every burg, regardless of realistic demand.
    for (const good of goods) {
      if (!good.recipes?.length) continue;
      const marketGood = getMarketGood(market, good);
      const ingredientRows = new Map<number, Market["goods"][number]>();
      const makeable: boolean[] = [];
      const recipeEntries = good.recipes.map((recipe, index) => {
        makeable[index] = true;
        return Object.entries(recipe).flatMap(([ingIdStr, amount]) => {
          const ing = Goods.get(+ingIdStr);
          if (!ing || !isGoodEnabled(ing)) {
            makeable[index] = false;
            return [];
          }
          ingredientRows.set(ing.i, getMarketGood(market, ing));
          return [{ goodId: ing.i, amount }];
        });
      });
      const costChoice = getRecipeCostChoice(
        good.name,
        recipeEntries,
        goodId => ingredientRows.get(goodId)?.price ?? 0,
        goodId => ingredientRows.get(goodId)?.stock ?? 0,
        isReturnableDrink(good.name) ? isDrinkContainerId : undefined,
        makeable
      );
      const avgMarketCost = costChoice.cost;
      marketGood.costBasis = rn(avgMarketCost, 2);

      // The value added is read from the same recipe as the cost: a Tools price over its iron, with the iron
      // route's markup, not the mean of the iron and bronze routes (docs/plan/charcoal-value-1300.md Decision 21A).
      const avgBaseCost =
        (costChoice.recipeIndex === undefined ? undefined : recipeBaseCostsByGood[good.i]?.[costChoice.recipeIndex]) ??
        avgIngredientsCostByGood[good.i] ??
        0;
      const baseMarkup = Math.max(0, good.value - avgBaseCost) * priceLevel;

      const consumerDemand = consumerDemandFactors[good.i] || 0;
      const industrialDemand = industrialDemandFactors[good.i] || 0;
      const clothUse = takeMeanClothUse(market, good);
      const householdDemand =
        townTargets && getGoodDemandCalibration(good.name)?.householdPurchase
          ? (townTargets.get(market.i)?.get(good.i) ?? 0) +
            // The brewers fill the same pots the households buy for the kitchen.
            (isDrinkContainer(good.name) ? getMonthlyHouseholdContainerDemand(market, good) : 0)
          : isOrchardDrink(good.name) ||
              (isPricedByHouseholdDemand(good) && !isPricedByStock(good) && !isDrinkContainer(good.name))
            ? getMonthlyHouseholdMarketDemand(market, good.name)
            : Math.max(
                clothUse ??
                  luxuryMonth(good) +
                    calculateGoodDemand(
                      network,
                      good,
                      population,
                      textilePopulationByMarket[market.i] || population,
                      consumerDemand,
                      industrialDemand,
                      marketGood.price,
                      market.i,
                      textileOrders
                    ),
                clothUse === undefined ? (processingUse?.[good.i] ?? 0) : (textileOrders.inputs[good.i] ?? 0),
                // The casks and jars the households' drinks wear out, as the coopers' floor counts them: priced from
                // no demand at all, a cask kept a quarter of its markup whatever its stock.
                isDrinkContainer(good.name) ? getMonthlyHouseholdContainerDemand(market, good) : 0
              );
      // The yards' coming month of sails, ropes and tar: no household asks for them, so without it
      // their price stayed at cost on an empty stock (shipyard-material-pricing.md).
      const yearlyUse = getYearlyWorksUse(market, good);
      const demand = Math.max(
        yearlyUse ?? 0,
        householdDemand +
          (ShipyardPriceDemand.getMonthlyDrawByGood(market.i).get(good.i) ?? 0) +
          (ironwareDemand.get(market.i)?.get(good.i) ?? 0) * getPayableShare(market, good.i) +
          (townCharcoalFloor?.goodId === good.i ? (townCharcoalFloor.lots.get(market.i) ?? 0) : 0) +
          (townMasonryDemand.get(market.i)?.get(good.i) ?? 0),
        townToolsFloor?.goodId === good.i ? (townToolsFloor.lots.get(market.i) ?? 0) : 0
      );
      recordAnnualDemand(market, good.i, demand);
      if (startLine(good)) seedStartLineStock(marketGood, good.i, demand);
      if (
        market.ruralPriceTerms &&
        isFarmgatePaidRuralGood(good) &&
        (isOrchardDrink(good.name) || isPricedByHouseholdDemand(good))
      )
        market.ruralPriceTerms[good.i] = [avgMarketCost, baseMarkup, demand];
      const supply =
        yearlyUse === undefined
          ? getPricedSupply(market, good.name, marketGood.stock, demand)
          : getHarvestYearMonthlyStock(marketGood.stock);
      const supplyRatio = (demand + LAPLACE_PRICE_SMOOTHING) / (supply + LAPLACE_PRICE_SMOOTHING);
      const demandMarkup = baseMarkup * minmax(supplyRatio, PRICE_FLOOR_FACTOR, PRICE_CEILING_FACTOR);

      // Narrow-margin crafts (avgBaseCost / value >= NARROW_MARGIN_MATERIAL_SHARE, e.g. Leather
      // Goods and Tallow Candles) can deadlock below the market round-trip spread + sales toll
      // when stock is short. Lift targetPrice only while stock < demand, keeping the standard
      // ceiling and relaxMarketPrice smoothing intact.
      const isNarrowMarginShortage =
        avgMarketCost > 0 &&
        good.value > 0 &&
        avgBaseCost / good.value >= NARROW_MARGIN_MATERIAL_SHARE &&
        demand > 0 &&
        supply < demand;
      const roundTripBreakEven = isNarrowMarginShortage
        ? avgMarketCost * ((1 + MARKET_MARGIN) / Math.max(0.1, 1 - MARKET_MARGIN)) * NARROW_MARGIN_TOLL_BUFFER
        : 0;
      const demandPrice = isNarrowMarginShortage
        ? Math.max(avgMarketCost + demandMarkup, roundTripBreakEven + demandMarkup * NARROW_MARGIN_MARKUP_SHARE)
        : avgMarketCost + demandMarkup;
      const baseValue = good.value * priceLevel;
      const targetPrice = minmax(demandPrice, baseValue * PRICE_FLOOR_FACTOR, baseValue * PRICE_CEILING_FACTOR);
      const prevPrice = marketGood.price > 0 ? marketGood.price : baseValue;
      marketGood.price = relaxMarketPrice(
        prevPrice,
        targetPrice,
        baseValue * PRICE_FLOOR_FACTOR,
        baseValue * PRICE_CEILING_FACTOR
      );
    }
  }
  // No town multiplier after the pass: laid on the price every month, it compounded and held a stocked market's
  // price at about two thirds of its target (docs/plan/arms-stockpile.md §9.13 H13).
  applyMoneySupplyPriceLevel();
}

/**
 * L7: scale every non-staple mid-price by the state's mint sufficiency. Missing ledgers and
 * the 6–12 month band are a no-op (`getMoneyPriceLevel` = 1), so existing tests and a healthy
 * mint do not move. stapleFood stays on the food-ledger grain price. Under the money-supply
 * model the level is already in each good's base value above, so this is a no-op.
 */
export function applyMoneySupplyPriceLevel(): void {
  for (const market of getMarkets()) {
    const multiplier = getMoneyPriceLevelForMarket(market);
    if (multiplier === 1) continue;
    for (const good of getGoods().filter(isGoodEnabled)) {
      if (good.tags.includes("stapleFood") || good.tags.includes("stapleCrop") || hasSettledPrice(good)) continue;
      const marketGood = getMarketGood(market, good);
      marketGood.price = roundMarketPrice(
        minmax(marketGood.price * multiplier, good.value * PRICE_FLOOR_FACTOR, good.value * PRICE_CEILING_FACTOR)
      );
    }
  }
}

/**
 * For each market without works for a good in `LANDED_COST_FLOOR_GOODS`, the least a unit costs to bring there from
 * a market whose works make it and that has a trade lot of it: its price and export tax, the freight, the port
 * storage and the import duty, as the trade reckons a deal (docs/plan/arms-stockpile.md §9.13 H15). Only routes a
 * house may trade the good on count. Read before the pass, so the order of the markets does not matter.
 */
export function collectLandedCostFloors(
  network: MarketNetwork,
  goods: readonly Good[],
  works: ReadonlyMap<number, ReadonlySet<string>> = getOreAndIngotWorksByMarket()
): Map<number, Map<number, number>> {
  const floors = new Map<number, Map<number, number>>();
  const floorGoods = goods.filter(good => LANDED_COST_FLOOR_GOODS.has(good.name));
  if (!floorGoods.length) return floors;
  const markets = getMarkets();
  const routes = network.tradeRoutes.getCachedMarketTradeRoutes();
  const burgs = getWorldContext().pack.burgs;
  for (const good of floorGoods) {
    const worksName = good.name.toLowerCase();
    const minUnit = getMarketTradeMinimumUnits(good);
    const cargo = getTradeCargo(good);
    const slots = getGoodCargoSlotsPerUnit(good);
    const sources = markets.filter(market => {
      const row = market.goods[good.i];
      return works.get(market.i)?.has(worksName) && row && row.stock >= minUnit && row.price > 0;
    });
    for (const importer of markets) {
      if (works.get(importer.i)?.has(worksName)) continue;
      const importerCenter = burgs[importer.centerBurgId];
      let least = Number.POSITIVE_INFINITY;
      for (const exporter of sources) {
        const route = routes[exporter.i]?.[importer.i];
        if (!route) continue;
        const waitDays = getExpectedLoadingWaitDays(route);
        if (
          !isGoodTradePermittedForShipment(
            good,
            route.durationDays,
            waitDays,
            route.segments,
            route.maxTemperatureC,
            false
          ) ||
          !isMarketTradePermitted(exporter, importer, route.durationDays, cargo)
        )
          continue;
        const exporterCenter = burgs[exporter.centerBurgId];
        const beforeDuty =
          exporter.goods[good.i].price * (1 + getTradeExportTax(exporterCenter, importerCenter)) +
          getTransportCost(route.freightKm, good, route.segments) +
          expectedPortStorageUnitCost(route.segments, slots, waitDays);
        // The duty is a share of the price it is sold at here, so the floor is reckoned to pay it too.
        const duty = Math.min(0.9, Math.max(0, getImportDuty(exporterCenter, importerCenter)));
        least = Math.min(least, beforeDuty / (1 - duty));
      }
      if (!Number.isFinite(least)) continue;
      const byGood = floors.get(importer.i) ?? new Map<number, number>();
      byGood.set(good.i, least);
      floors.set(importer.i, byGood);
    }
  }
  return floors;
}
