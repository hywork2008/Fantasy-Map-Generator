import { NEEDS_ADULT_SHARE } from "@/data/perPersonNeeds";
import {
  getColdStorageDepots,
  getGoods,
  getOrCreateCellFoodReserves,
  getWorldContext,
  recordCumulativeCellFoodHarvest,
  recordCumulativeCellFoodReserveOutput
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { WORKABLE_DAYS_PER_ADULT_PER_MONTH } from "../agriculturalLandUse";
import { getChilledFreshFoodExportUnits, planCellFoodRescue } from "../cellFoodRescue";
import type { CellFreshFoodInput } from "../cellFoodRescueTypes";
import {
  CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT,
  getOrchardTargets,
  getWineTargets,
  isCellPressedDrink,
  isOrchardDrink,
  KILOGRAMS_PER_CHEESE_LOT,
  LITERS_PER_ORCHARD_DRINK_LOT,
  LITERS_PER_WINE_LOT
} from "../foodLots";
import { hasViableFoodProcessingMargin } from "../foodProcessingEconomics";
import {
  ensureContainerCirculation,
  getFoodProcessingProductionHeadroom,
  getMarketDairyDemandPerHead,
  getMonthlyHouseholdDemand,
  recordCellFoodHarvest,
  recordCellFoodHouseholdConsumption,
  recordFoodProcessingConsumption,
  recordOrchardCaskFilling,
  recordWineCaskFilling
} from "../foodProcessingLedger";
import {
  expandRecipeByproducts,
  type Good,
  Goods,
  getCellFreshFoodHouseholdDemand,
  getFreshFoodProfile,
  isGoodEnabled,
  isPreservedFoodGood
} from "../goods-generator";
import { recordAnnualCellStoreFlow } from "../goodsAnnualBalance";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { getMarketGood } from "../marketPurchases";
import type { Market } from "../marketTypes";
import { getRuralCellPopulation } from "../production-utils";
import {
  getContainerSetPerLot,
  getContainerYieldCap,
  isDrinkContainer,
  isReturnableDrink,
  planContainerDraw,
  recordContainerFilling
} from "../returnableContainers";
import { payForDrawnStock } from "../stockDrawPayment";
import { postStock, setStock } from "../stockMoves";
import type { MarketLookup } from "./marketNetwork";
import type { RuralIntake } from "./ruralIntake";
import type { FreshFoodContribution } from "./ruralProductionTypes";

/** Returns the outputs accompanying a cell-local recipe conversion. */
export function getCommercialRecipeByproducts(
  outputGood: Pick<Good, "recipes" | "byproducts">,
  sourceGoodId: number,
  sourceInputPerOutput: number,
  outputUnits: number
): { goodId: number; units: number }[] {
  if (outputUnits <= 0 || !outputGood.recipes?.length || !outputGood.byproducts?.length) return [];
  const recipeIndex = outputGood.recipes.findIndex(recipe => recipe[sourceGoodId] === sourceInputPerOutput);
  if (recipeIndex < 0) return [];
  return expandRecipeByproducts(outputGood.byproducts, recipeIndex, outputUnits);
}

/**
 * Labour, in population points, to process one lot of a fresh food in its cell. The vine and orchard
 * fruits take their adult work days a lot (CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT) over a month of
 * workable days; the rest keep the catalogue value.
 */
export function getCellFoodProcessingLabourPerUnit(
  goodName: string,
  catalogueLabourPerUnit: number,
  populationRate: number
): number {
  // Milk's catalogue labour (0.08 population points a lot) was 80 person-months for 1,000 L, so a cell
  // could handle a fifth of its milk; cheese-making days a lot come from settings (dairy-supply-use.md §7).
  const days =
    goodName === "Milk"
      ? getMarketSettings().cheeseMakingDaysPerMilkLot
      : CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT[goodName];
  if (days === undefined) return catalogueLabourPerUnit;
  return days / (WORKABLE_DAYS_PER_ADULT_PER_MONTH * Math.max(1, populationRate || 1));
}

/** What an adult of the cells that press a drink drinks of their own in a year, and the litres of its lot. */
function getOwnDrinkTarget(drinkName: string): { liters: number; litersPerLot: number } | null {
  if (drinkName === "Wine")
    return { liters: getWineTargets().regionalLitersPerAdultYear, litersPerLot: LITERS_PER_WINE_LOT };
  const orchard = getOrchardTargets();
  if (drinkName === "Cider")
    return { liters: orchard.ciderLitersPerAdultYear, litersPerLot: LITERS_PER_ORCHARD_DRINK_LOT };
  if (drinkName === "Perry")
    return { liters: orchard.perryLitersPerAdultYear, litersPerLot: LITERS_PER_ORCHARD_DRINK_LOT };
  return null;
}

/**
 * Wine, cider or perry the people of a vineyard or orchard cell press for their own year (docs/plan/wine-buyers.md
 * §3.1, §8), in lots, laid down over the harvest's months as the fruit comes in.
 */
export function getOwnDrinkDemand(
  drinkName: string | undefined,
  residentWorkforce: number,
  monthlyFruit: readonly number[],
  monthIndex: number
): number | undefined {
  const target = drinkName ? getOwnDrinkTarget(drinkName) : null;
  if (!target) return undefined;
  const year = monthlyFruit.reduce((sum, units) => sum + Math.max(0, units), 0);
  if (!(year > 0)) return 0;
  const people = Math.max(0, residentWorkforce) * Math.max(1, getWorldContext().populationRate || 1);
  const lots = (people * NEEDS_ADULT_SHARE * target.liters) / target.litersPerLot;
  return (lots * Math.max(0, monthlyFruit[monthIndex] ?? 0)) / year;
}

/**
 * Fresh food is a cell-local activity. It is consumed or preserved before reaching the Market;
 * only shelf-stable output above the cell's own reserve becomes normal commercial stock.
 */
export function settleCellFreshFood(
  network: MarketLookup,
  intake: RuralIntake,
  entries: readonly FreshFoodContribution[],
  monthIndex: number
): void {
  const entriesByCell = new Map<number, FreshFoodContribution[]>();
  for (const entry of entries) {
    const units = entry.monthlyUnits[monthIndex] ?? 0;
    if (units <= 0) continue;
    const group = entriesByCell.get(entry.cellId) ?? [];
    group.push(entry);
    entriesByCell.set(entry.cellId, group);
  }

  // State-wide cold-chain pool (docs/plan/mechanical-refrigeration-and-cold-chain.md §3.5
  // decision 1 — no two-stage local/State-wide split like powerGrid). Annual storageCapacity is
  // month-sliced here and shared across every cell in the same state processed by this call;
  // an un-adopted State's depots simply do not exist, so its pool is naturally 0 — no separate
  // technology-stage check is needed (§3.7).
  const cellStates = getWorldContext().pack.cells.state;
  const coldStorageCapacityByState = new Map<number, number>();
  for (const depot of getColdStorageDepots()) {
    if (!depot.active) continue;
    const monthly = depot.storageCapacity / 12;
    coldStorageCapacityByState.set(depot.stateId, (coldStorageCapacityByState.get(depot.stateId) ?? 0) + monthly);
  }

  // Paths depend only on the catalogue and known technology, which this call does not change.
  type FoodPath = { outputGoodId: number; inputPerOutput: number } | null;
  const pathsBySourceGood = new Map<number, { reservePath: FoodPath; commercialPath: FoodPath }>();
  const getPaths = (sourceGood: Good) => {
    let paths = pathsBySourceGood.get(sourceGood.i);
    if (!paths) {
      const reservePath = getCellFoodReservePath(sourceGood);
      paths = { reservePath, commercialPath: getCellFoodCommercialPath(sourceGood, reservePath) };
      pathsBySourceGood.set(sourceGood.i, paths);
    }
    return paths;
  };

  // Once per market and month: the market's people are counted over every cell.
  const cheesePerHeadByMarket = new Map<number, number>();
  const cheeseKilogramsPerHead = (market: Market): number => {
    let value = cheesePerHeadByMarket.get(market.i);
    if (value === undefined) {
      value = getMarketDairyDemandPerHead(market).cheeseKilograms;
      cheesePerHeadByMarket.set(market.i, value);
    }
    return value;
  };
  const reserves = getOrCreateCellFoodReserves();
  const freshGrapesSentByMarket = new Map<number, number>();
  const raisinsDriedByMarket = new Map<number, number>();
  for (const [cellId, cellEntries] of entriesByCell) {
    const residentWorkforce = getRuralCellPopulation(cellId);
    const inputs: CellFreshFoodInput[] = [];
    const marketBySourceGood = new Map<number, FreshFoodContribution>();
    const harvestedBySourceGood = new Map<number, number>();

    for (const entry of cellEntries) {
      const sourceGood = Goods.get(entry.goodId);
      const freshFoodProfile = sourceGood ? getFreshFoodProfile(sourceGood) : null;
      if (!sourceGood || !freshFoodProfile) continue;
      const { reservePath, commercialPath } = getPaths(sourceGood);
      const market = network.marketById[entry.marketId];
      if (!market) continue;
      const commercialGood = commercialPath ? Goods.get(commercialPath.outputGoodId) : undefined;
      const dairySettings = getMarketSettings();
      const exportDemandUnits =
        commercialGood?.name === "Cheese" && dairySettings.cellCheeseSale === "demandGap"
          ? getFoodProcessingProductionHeadroom(market, "Cheese", 0)
          : commercialGood?.name === "Cheese" && dairySettings.cellCheeseSale === "allMilk" && commercialPath
            ? // Milk sours within a day and is not carted to town: what the house does not drink becomes cheese.
              (entry.monthlyUnits[monthIndex] ?? 0) / commercialPath.inputPerOutput
            : commercialPath && commercialGood && isCellPressedDrink(commercialGood.name)
              ? Math.min(
                  getFoodProcessingProductionHeadroom(market, commercialGood.name, 0),
                  getOrchardMaterialCapacity(market, commercialGood, sourceGood.i)
                )
              : commercialPath
                ? getCellPreservedFoodExportDemand(market, commercialPath.outputGoodId, residentWorkforce)
                : 0;
      const householdDemandUnits = getCellFreshFoodHouseholdDemand(
        sourceGood,
        residentWorkforce,
        getWorldContext().populationRate
      );
      // The vintage dries the towns' raisins for the market before it presses the rest
      // (docs/plan/raisin-trade.md §3.1).
      const reserveGood = reservePath ? Goods.get(reservePath.outputGoodId) : undefined;
      const marketDriedPath =
        reservePath && reserveGood?.name === "Raisins" && commercialPath !== reservePath ? reservePath : null;
      const marketDriedDemandUnits = marketDriedPath
        ? Math.max(
            0,
            getFoodProcessingProductionHeadroom(market, "Raisins", 0) - (raisinsDriedByMarket.get(market.i) ?? 0)
          )
        : 0;
      inputs.push({
        sourceGoodId: sourceGood.i,
        harvestedUnits: entry.monthlyUnits[monthIndex] ?? 0,
        householdDemandUnits,
        maxFreshHouseholdShare: freshFoodProfile.maxFreshHouseholdShare,
        emergencyReserveDemandUnits: (market.foodLedger?.ruralFoodStressQuarters ?? 0) > 0 ? householdDemandUnits : 0,
        preservationLaborPerUnit: getCellFoodProcessingLabourPerUnit(
          sourceGood.name,
          freshFoodProfile.preservationLaborPerUnit,
          getWorldContext().populationRate
        ),
        reservePath,
        commercialPath,
        exportDemandUnits,
        marketDriedPath,
        marketDriedDemandUnits,
        // Food-preservation supplies are reserved ahead of all non-food work. A future local
        // disaster/siege system may set this false; the planner then records the sole valid spoilage path.
        preservationSuppliesAvailable: reservePath !== null && commercialPath !== null,
        // Farm families eat cheese of their own milk every month (docs/plan/dairy-supply-use.md §3.2).
        ownPreservedDemandUnits:
          reserveGood?.name === "Cheese" && dairySettings.ruralDairyUse === "eat" && reservePath
            ? Math.min(
                (Math.max(0, residentWorkforce) *
                  Math.max(1, getWorldContext().populationRate || 1) *
                  cheeseKilogramsPerHead(market)) /
                  12 /
                  KILOGRAMS_PER_CHEESE_LOT,
                // They sell the rest: the manors sold most of their cheese (dairy-supply-use.md §8).
                ((entry.monthlyUnits[monthIndex] ?? 0) * dairySettings.ruralCheeseEatShare) / reservePath.inputPerOutput
              )
            : 0,
        ownDrinkDemandUnits: getOwnDrinkDemand(commercialGood?.name, residentWorkforce, entry.monthlyUnits, monthIndex)
      });
      marketBySourceGood.set(sourceGood.i, entry);
      harvestedBySourceGood.set(sourceGood.i, entry.monthlyUnits[monthIndex] ?? 0);
    }

    if (!inputs.length) continue;
    const plan = planCellFoodRescue(inputs, reserves?.[cellId] ?? {}, residentWorkforce);
    if (reserves) reserves[cellId] = plan.nextReserve;

    for (const outcome of plan.outcomes) {
      const entry = marketBySourceGood.get(outcome.sourceGoodId);
      const sourceGood = Goods.get(outcome.sourceGoodId);
      const market = entry ? network.marketById[entry.marketId] : undefined;
      if (!entry || !sourceGood || !market) continue;

      // The planner deliberately leaves unhandled potential unproduced. H therefore records
      // only the actual harvest that was eaten, preserved, sold, or (only when supplies fail) spoiled.
      recordCumulativeCellFoodHarvest(sourceGood.i, outcome.producedUnits);
      const harvestedHere = harvestedBySourceGood.get(outcome.sourceGoodId) ?? 0;
      recordCellFoodHarvest(market, sourceGood.name, harvestedHere);
      // The cell's own food never enters the market pool; book what it harvested and ate, and what
      // it processed, so the annual balance closes (the reserve is read as a farm store).
      recordAnnualCellStoreFlow(cellId, sourceGood.i, "source", "ruralHarvest", outcome.producedUnits);
      recordAnnualCellStoreFlow(cellId, sourceGood.i, "sink", "householdFood", outcome.eatenFreshUnits);
      recordAnnualCellStoreFlow(
        cellId,
        sourceGood.i,
        "sink",
        "recipeInput",
        outcome.marketDriedInputUnits +
          outcome.exportOutputUnits * (getPaths(sourceGood).commercialPath?.inputPerOutput ?? 0)
      );
      // The vintage's fresh grapes the cell did not eat or press go to the market's towns, up to
      // their demand this month; what they leave spoils there (docs/plan/grape-season-and-wine-country.md).
      if (sourceGood.name === "Grapes") {
        const left = Math.max(0, harvestedHere - outcome.producedUnits);
        const wanted = Math.max(
          0,
          getMonthlyHouseholdDemand(market, "Grapes") - (freshGrapesSentByMarket.get(market.i) ?? 0)
        );
        const sent = Math.min(left, wanted);
        if (sent > 0) {
          freshGrapesSentByMarket.set(market.i, (freshGrapesSentByMarket.get(market.i) ?? 0) + sent);
          recordCumulativeCellFoodHarvest(sourceGood.i, sent);
          intake.addRuralOutput(entry.marketId, entry.collectionBurgId, sourceGood.i, sent);
        }
      }
      recordCellFoodHouseholdConsumption(market, sourceGood.name, outcome.eatenFreshUnits);
      const ownEaten = outcome.ownPreservedEatenUnits ?? 0;
      const ownPath = ownEaten > 0 ? getPaths(sourceGood).reservePath : null;
      if (ownPath) {
        const ownGood = Goods.get(ownPath.outputGoodId);
        recordFoodProcessingConsumption(market, sourceGood.name, ownEaten * ownPath.inputPerOutput);
        if (ownGood) recordCellFoodHouseholdConsumption(market, ownGood.name, ownEaten);
        recordAnnualCellStoreFlow(cellId, sourceGood.i, "sink", "recipeInput", ownEaten * ownPath.inputPerOutput);
        recordAnnualCellStoreFlow(cellId, ownGood?.i, "source", "ruralCraft", ownEaten);
        recordAnnualCellStoreFlow(cellId, ownGood?.i, "sink", "householdFood", ownEaten);
      }
      const ownDrunk = outcome.ownDrunkUnits ?? 0;
      const ownDrinkPath = ownDrunk > 0 ? getPaths(sourceGood).commercialPath : null;
      if (ownDrinkPath) {
        // Kept, casked and drunk on the holding: neither the market's stock and casks nor its demand sees it.
        const inputUnits = ownDrunk * ownDrinkPath.inputPerOutput;
        recordFoodProcessingConsumption(market, sourceGood.name, inputUnits);
        recordAnnualCellStoreFlow(cellId, sourceGood.i, "sink", "recipeInput", inputUnits);
        recordAnnualCellStoreFlow(cellId, ownDrinkPath.outputGoodId, "source", "ruralCraft", ownDrunk);
        recordAnnualCellStoreFlow(cellId, ownDrinkPath.outputGoodId, "sink", "householdFood", ownDrunk);
      }
      if (outcome.reserveInputUnits > 0) {
        recordFoodProcessingConsumption(market, sourceGood.name, outcome.reserveInputUnits);
      }
      const { reservePath, commercialPath } = getPaths(sourceGood);
      if (reservePath && outcome.reserveOutputUnits > 0) {
        recordCumulativeCellFoodReserveOutput(reservePath.outputGoodId, outcome.reserveOutputUnits);
      }
      if (outcome.spoiledForMissingSuppliesUnits > 0) {
        recordGoodFlow({
          direction: "sink",
          category: "spoilage",
          goodId: sourceGood.i,
          units: outcome.spoiledForMissingSuppliesUnits,
          marketId: market.i,
          burgId: entry.collectionBurgId || undefined
        });
      }

      // Cold-chain export: rescues the gap the planner otherwise leaves unrecorded
      // (harvestedUnits - producedUnits) as the raw sourceGood itself, no conversion recipe —
      // independent of whether a commercial (preserved-good) path/demand exists this month.
      // docs/plan/mechanical-refrigeration-and-cold-chain.md §3.6-3.7.
      const stateId = cellStates?.[cellId] ?? 0;
      const availableColdStorage = coldStorageCapacityByState.get(stateId) ?? 0;
      if (availableColdStorage > 0) {
        const harvested = harvestedBySourceGood.get(outcome.sourceGoodId) ?? 0;
        const chilled = getChilledFreshFoodExportUnits(harvested, outcome.producedUnits, availableColdStorage);
        if (chilled > 0) {
          intake.addRuralOutput(entry.marketId, entry.collectionBurgId, sourceGood.i, chilled);
          coldStorageCapacityByState.set(stateId, availableColdStorage - chilled);
        }
      }

      if (reservePath && outcome.marketDriedOutputUnits > 0) {
        raisinsDriedByMarket.set(market.i, (raisinsDriedByMarket.get(market.i) ?? 0) + outcome.marketDriedOutputUnits);
        recordFoodProcessingConsumption(market, sourceGood.name, outcome.marketDriedInputUnits);
        intake.addRuralOutput(
          entry.marketId,
          entry.collectionBurgId,
          reservePath.outputGoodId,
          outcome.marketDriedOutputUnits
        );
      }

      if (!commercialPath || outcome.exportOutputUnits <= 0) continue;
      recordFoodProcessingConsumption(
        market,
        sourceGood.name,
        outcome.exportOutputUnits * commercialPath.inputPerOutput
      );
      const commercialGood = Goods.get(commercialPath.outputGoodId);
      if (commercialGood && isCellPressedDrink(commercialGood.name)) {
        const recipe = commercialGood.recipes?.find(recipe => recipe[sourceGood.i] > 0);
        let replacementCasks = 0;
        const drawnInputs = new Map<Good, number>();
        for (const [id, amount] of Object.entries(recipe ?? {})) {
          const ingredient = Goods.get(+id);
          if (!ingredient || ingredient.i === sourceGood.i) continue;
          const units = amount * outcome.exportOutputUnits;
          // The plan was bounded by this shared market stock. Debit it immediately, before
          // another source cell or urban processor can claim the same repair material.
          setStock(
            market.goods[ingredient.i],
            ingredient.i,
            Math.max(0, market.goods[ingredient.i].stock - units),
            "processing.recipeInput"
          );
          recordGoodFlow({
            direction: "sink",
            category: "recipeInput",
            goodId: ingredient.i,
            units,
            marketId: market.i,
            relatedGoodId: commercialGood.i
          });
          drawnInputs.set(ingredient, (drawnInputs.get(ingredient) ?? 0) + units);
          if (ingredient.name === "Barrels") replacementCasks += units;
          // The pressing fills the market's empties first, and new casks for the rest.
          if (isReturnableDrink(commercialGood.name) && isDrinkContainer(ingredient.name)) {
            const circulation = ensureContainerCirculation(market);
            const draw = planContainerDraw(
              circulation,
              commercialGood.name,
              ingredient.name,
              outcome.exportOutputUnits,
              units
            );
            const extra = Math.min(draw.extra, Math.max(0, market.goods[ingredient.i].stock));
            if (extra > 0) {
              postStock(market.goods[ingredient.i], ingredient.i, -extra, "processing.recipeInput", null);
              drawnInputs.set(ingredient, (drawnInputs.get(ingredient) ?? 0) + extra);
              recordGoodFlow({
                direction: "sink",
                category: "recipeInput",
                goodId: ingredient.i,
                units: extra,
                marketId: market.i,
                relatedGoodId: commercialGood.i
              });
            }
            recordContainerFilling(circulation, commercialGood.name, ingredient.name, outcome.exportOutputUnits, {
              reused: draw.reused,
              extra
            });
          }
        }
        if (commercialGood.name === "Wine") recordWineCaskFilling(market, outcome.exportOutputUnits, replacementCasks);
        else if (isOrchardDrink(commercialGood.name))
          recordOrchardCaskFilling(market, commercialGood.name, outcome.exportOutputUnits, replacementCasks);
        intake.addRuralOutput(
          entry.marketId,
          entry.collectionBurgId,
          commercialPath.outputGoodId,
          outcome.exportOutputUnits
        );
        // The pressers buy the casks they filled, out of what the market paid them for the drink
        // (docs/plan/market-stock-draw-payments.md §3.5).
        for (const [ingredient, units] of drawnInputs)
          payForDrawnStock(market, ingredient, units, { kind: "rural", market }, "processing.recipeInput");
      } else
        intake.addRuralOutput(
          entry.marketId,
          entry.collectionBurgId,
          commercialPath.outputGoodId,
          outcome.exportOutputUnits
        );
      addCommercialRecipeByproducts(
        intake,
        entry.marketId,
        entry.collectionBurgId,
        sourceGood,
        commercialPath.outputGoodId,
        commercialPath.inputPerOutput,
        outcome.exportOutputUnits
      );
    }
  }
}

/**
 * Cell-local preservation can place recipe outputs (notably Grapes → Wine) directly into a
 * market. Mirror the generic manufacturing engine's m:n contract here so those direct outputs
 * also retain their residue instead of silently discarding it.
 */
export function addCommercialRecipeByproducts(
  intake: RuralIntake,
  marketId: number,
  collectionBurgId: number,
  sourceGood: Good,
  outputGoodId: number,
  sourceInputPerOutput: number,
  outputUnits: number
): void {
  const outputGood = Goods.get(outputGoodId);
  if (!outputGood) return;
  for (const byproduct of getCommercialRecipeByproducts(outputGood, sourceGood.i, sourceInputPerOutput, outputUnits)) {
    intake.addRuralOutput(marketId, collectionBurgId, byproduct.goodId, byproduct.units);
  }
}

export function getCellFoodReservePath(sourceGood: Good): { outputGoodId: number; inputPerOutput: number } | null {
  return getCellFoodPath(sourceGood, outputGood => isPreservedFoodGood(outputGood));
}

export function getCellFoodCommercialPath(
  sourceGood: Good,
  reservePath: { outputGoodId: number; inputPerOutput: number } | null
): { outputGoodId: number; inputPerOutput: number } | null {
  // Grapes exist primarily for wine. Raisins remain the source-cell reserve, while this tagged
  // commercial path sends every post-reserve grape lot toward Wine instead of treating raisins
  // as an unlimited export sink.
  const grapeWinePath = getCellFoodPath(sourceGood, outputGood => outputGood.tags.includes("grapeWine"));
  const orchardDrinkPath = getCellFoodPath(sourceGood, outputGood => outputGood.tags.includes("orchardDrink"));
  return grapeWinePath ?? orchardDrinkPath ?? reservePath;
}

export function getOrchardMaterialCapacity(market: Market, drink: Good, fruitId: number): number {
  const recipe = drink.recipes?.find(recipe => recipe[fruitId] > 0);
  if (!recipe) return 0;
  const inputCost = Object.entries(recipe).reduce((total, [id, amount]) => {
    const ingredient = Goods.get(+id);
    return total + amount * (market.goods[+id]?.price ?? ingredient?.value ?? 0);
  }, 0);
  if (!hasViableFoodProcessingMargin(drink.name, market.goods[drink.i]?.price ?? drink.value, inputCost, 0)) return 0;
  let capacity = Number.POSITIVE_INFINITY;
  for (const [id, amount] of Object.entries(recipe)) {
    if (+id === fruitId || !(amount > 0)) continue;
    const ingredient = Goods.get(+id);
    if (!ingredient || !isGoodEnabled(ingredient)) return 0;
    capacity = Math.min(capacity, Math.max(0, market.goods[+id]?.stock ?? 0) / amount);
    // The casks must come back to be filled again: the market's empties and its casks cap it.
    if (isReturnableDrink(drink.name) && isDrinkContainer(ingredient.name)) {
      capacity = Math.min(
        capacity,
        getContainerYieldCap(
          ensureContainerCirculation(market).empties[ingredient.name] ?? 0,
          Math.max(0, market.goods[+id]?.stock ?? 0),
          getContainerSetPerLot(drink.name, ingredient.name),
          amount,
          1
        )
      );
    }
  }
  return capacity;
}

export function getCellFoodPath(
  sourceGood: Good,
  acceptsOutput: (outputGood: Good) => boolean
): { outputGoodId: number; inputPerOutput: number } | null {
  let selected: { outputGoodId: number; inputPerOutput: number; value: number } | null = null;
  for (const outputGood of getGoods()) {
    if (!isGoodEnabled(outputGood) || !acceptsOutput(outputGood)) continue;
    for (const recipe of outputGood.recipes ?? []) {
      const inputPerOutput = recipe[sourceGood.i];
      if (!inputPerOutput || inputPerOutput <= 0) continue;
      if (!selected || outputGood.value > selected.value) {
        selected = { outputGoodId: outputGood.i, inputPerOutput, value: outputGood.value };
      }
    }
  }
  return selected ? { outputGoodId: selected.outputGoodId, inputPerOutput: selected.inputPerOutput } : null;
}

/**
 * Commercial food is deliberately modest: safety reserves are filled first, then a price signal
 * may request a small export batch. This prevents a cell from assigning its whole population to
 * preservation while still allowing Cheese, Raisins and preserved meat/fish into the market.
 */
export function getCellPreservedFoodExportDemand(market: Market, goodId: number, residentWorkforce: number): number {
  const good = Goods.get(goodId);
  if (!good || residentWorkforce <= 0) return 0;
  const marketGood = getMarketGood(market, good);
  const pricePressure = Math.max(0, (marketGood.price || good.value) / Math.max(good.value, 0.001) - 0.75);
  return residentWorkforce * 0.1 * Math.min(1, pricePressure);
}
