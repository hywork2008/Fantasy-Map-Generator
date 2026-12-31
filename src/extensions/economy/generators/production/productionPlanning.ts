import { getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { DEBUG, rn } from "@/extensions/hostUtils";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getContainerReuseCost } from "@/simulation/containerReuseSettings";
import { laborPointsForLots } from "../craftDemandCalibration";
import { orderByDyeTurn } from "../dyeColours";
import { hasViableFoodProcessingMargin } from "../foodProcessingEconomics";
import { ensureContainerCirculation } from "../foodProcessingLedger";
import { hasForestTarKilns } from "../forestTarKilns";
import { type Good, Goods } from "../goods-generator";
import { isLuxuryValueDemandEnabled, luxuryTierWeights } from "../luxuryDemand";
import { getCraftSaleToll } from "../markets/tradeTerms";
import { Markets } from "../markets-generator";
import { getModifiers } from "../production-utils";
import { type ProductionConstraint, recordProductionDiagnostic } from "../productionDiagnostics";
import type { ProductionCandidate } from "../productionRecordTypes";
import { CONTAINER_PROFILES, getContainerYieldCap, planContainerDraw } from "../returnableContainers";
import { getStrategicLaborProductivity, getStrategicOccupation } from "../strategicLaborMarkets";
import { getStrategicDemandMultiplier } from "../strategicProductionDemand";
import {
  getAffordableTextileDemand,
  getBlanketProductionHeadroom,
  getGarmentProductionHeadroom,
  getMarketBlanketDemandProfile,
  getMarketTextileDemandProfile,
  withTextileOrdersCache
} from "../textileDemand";
import { HOUSEHOLD_GARMENT_NAMES, hasPhysicalTextileRecipe } from "../textileRecipeContracts";
import { getViticultureAllocationMultiplier } from "../viticultureAllocation";
import { hasPhysicalWoodRecipe } from "../woodRecipeContracts";
import { getDemandEffect, getDemandFocus } from "./demandCoverage";
import { getDrinkContainerUse } from "./drinkContainers";
import { isGoodManufacturableInState } from "./manufacture";
import { type RankedGoal, rankingObserver, rankingPhase, rankingPhaseStartStep } from "./productionObservers";
import type { ProductionStages } from "./productionStages";
import type {
  BurgProductionState,
  DemandEffect,
  GoalActionPlan,
  PlannedAction,
  ProductionDecision,
  ProductionIndex,
  Recipe
} from "./productionTypes";
import { getStockLimitedLots } from "./stockLimitedLots";

export function buildImmediateManufactureCandidate(
  state: BurgProductionState,
  recipe: Recipe,
  demandEffect: DemandEffect,
  units: number,
  goalGoodId?: number,
  constraints?: Set<ProductionConstraint>
): { action: PlannedAction; candidate: ProductionCandidate } | null {
  let maxYield = Infinity;
  let marketCostTotal = 0;

  for (const ingredient of recipe.ingredients) {
    const quote = Markets.quoteMarket(state.market, ingredient.goodId);
    const inventoryAvailable = state.inventory[ingredient.goodId] || 0;
    const marketAvailable = quote.stock || 0;
    const totalAvailable = inventoryAvailable + marketAvailable;
    if (totalAvailable < ingredient.amount * units - 0.001) {
      constraints?.add("materials");
      return null;
    }
    maxYield = Math.min(maxYield, totalAvailable / ingredient.amount);
  }

  // Casks must come back to be filled again: the market's empties and the casks it holds cap the
  // filling. Each empty refilled costs its washing, and a new cask beyond the recipe's replacement
  // its share of the trip's loss, as it comes back for later fillings (returnableContainers.ts).
  const containerUse = getDrinkContainerUse(recipe.good, recipe.ingredients);
  if (containerUse) {
    const quote = Markets.quoteMarket(state.market, containerUse.goodId);
    maxYield = Math.min(
      maxYield,
      getContainerYieldCap(
        ensureContainerCirculation(state.market).empties[containerUse.container] ?? 0,
        (state.inventory[containerUse.goodId] || 0) + (quote.stock || 0),
        containerUse.setPerLot,
        containerUse.replacementPerLot,
        1
      )
    );
    if (maxYield <= 0.001) {
      constraints?.add("materials");
      return null;
    }
  }

  if (!Number.isFinite(maxYield) || maxYield <= 0) {
    constraints?.add(!Number.isFinite(maxYield) ? "unboundedRecipeYield" : "nonPositiveRecipeYield");
    return null;
  }

  const actualUnits = Math.min(units, maxYield);
  if (containerUse) {
    const draw = planContainerDraw(
      ensureContainerCirculation(state.market),
      containerUse.drink,
      containerUse.container,
      actualUnits,
      actualUnits * containerUse.replacementPerLot
    );
    const containerGood = Goods.get(containerUse.goodId);
    const quote = Markets.quoteMarket(state.market, containerUse.goodId);
    marketCostTotal +=
      draw.reused * (containerGood?.value ?? 0) * getContainerReuseCost() +
      draw.extra * quote.buyPrice * CONTAINER_PROFILES[containerUse.container].lossPerTrip;
  }
  for (const ingredient of recipe.ingredients) {
    const quote = Markets.quoteMarket(state.market, ingredient.goodId);
    const inventoryAvailable = state.inventory[ingredient.goodId] || 0;
    const amountNeeded = actualUnits * ingredient.amount;
    const fromMarket = Math.max(0, amountNeeded - Math.min(inventoryAvailable, amountNeeded));
    marketCostTotal += fromMarket * quote.buyPrice;
  }

  const modifier = getModifiers(recipe.good, state.burg.cell);
  const smithingProgram = state.smithingProgramByGood.get(recipe.good.name) ?? null;
  const outQuote = Markets.quoteMarket(state.market, recipe.good.i);
  const sellValue =
    (outQuote.sellPrice || recipe.good.value) *
    (hasPhysicalWoodRecipe(recipe.good.name) || hasPhysicalTextileRecipe(recipe.good.name)
      ? 1
      : modifier * (smithingProgram?.outputMultiplier ?? 1));
  const ingredientCost = marketCostTotal / actualUnits;
  const salesTaxRate = getCraftSaleToll(state.burg);
  const postTaxSellValue = sellValue * (1 - salesTaxRate);
  if (!hasViableFoodProcessingMargin(recipe.good.name, sellValue, ingredientCost, salesTaxRate)) {
    constraints?.add("profitability");
    return null;
  }
  const projectedGain = (postTaxSellValue - ingredientCost) * demandEffect.multiplier;
  const score = projectedGain;

  return {
    action: {
      good: recipe.good,
      ingredients: recipe.ingredients,
      byproducts: recipe.byproducts,
      maxYield,
      ingredientCostPerUnit: ingredientCost,
      smithingProgram
    },
    candidate: {
      goodId: recipe.good.i,
      units: actualUnits,
      sellPrice: sellValue,
      ingredientCost,
      cultureModifier: modifier,
      demandCategory: demandEffect.category,
      demandMultiplier: demandEffect.multiplier,
      score,
      ingredients: recipe.ingredients,
      byproducts: recipe.byproducts,
      goalGoodId
    }
  };
}

export function planGoodAction(
  stages: ProductionStages,
  index: ProductionIndex,
  state: BurgProductionState,
  good: Good,
  targetUnits: number,
  stepUnits: number,
  workersLeft: number,
  demandEffect: DemandEffect,
  path: boolean[] = [],
  constraints?: Set<ProductionConstraint>
): GoalActionPlan | null {
  if (workersLeft <= 0 || targetUnits <= 0) {
    constraints?.add(workersLeft <= 0 ? "labor" : "outputTarget");
    return null;
  }
  if (path[good.i]) {
    constraints?.add("recipeCycle");
    return null;
  }
  // Neither for its own sake nor for a rope's missing tar: the market's kilns burn it (forest-tar-kilns.md §3.4).
  if (good.name === "Tar" && hasForestTarKilns(state.market)) {
    constraints?.add("forestSupplied");
    return null;
  }

  const physicalTextile = hasPhysicalTextileRecipe(good.name);
  const calibratedTextile = physicalTextile && getEconomyCalibrationState().applyCalibration;
  const laborFor = (input: Good, lots: number): number =>
    calibratedTextile && hasPhysicalTextileRecipe(input.name)
      ? laborPointsForLots(input.name, lots, Math.max(0, getWorldContext().populationRate ?? 0) || 1)
      : lots;
  const targetLabor = laborFor(good, targetUnits);
  path[good.i] = true;

  const modifier = getModifiers(good, state.burg.cell);
  const smithingProgram = state.smithingProgramByGood.get(good.name) ?? null;
  const sellQuote = Markets.quoteMarket(state.market, good.i);
  const sellValuePerUnit =
    (sellQuote.sellPrice || good.value) *
    (hasPhysicalWoodRecipe(good.name) || hasPhysicalTextileRecipe(good.name)
      ? 1
      : modifier * (smithingProgram?.outputMultiplier ?? 1));
  const totalProjectedGain = sellValuePerUnit * targetUnits * demandEffect.multiplier;

  const recipeList = index.recipesByOutput[good.i];
  if (!recipeList?.length) {
    constraints?.add("recipeUnavailable");
    path[good.i] = false;
    return null;
  }

  let bestPlan: GoalActionPlan | null = null;

  const { ordered, preferred } = orderByDyeTurn(state.market, recipeList, recipe =>
    recipe.ingredients.flatMap(ingredient => Goods.get(ingredient.goodId) ?? [])
  );
  for (const [recipeIndex, recipe] of ordered.entries()) {
    // The other dye only where no cloth of the colour whose turn it is can be made.
    if (recipeIndex >= preferred && bestPlan) break;
    if (
      recipe.requiredTechnology &&
      !isTechnologyStageAtLeast(getTechnologyStage(recipe.requiredTechnology, state.burg.state || 0), "adopted")
    ) {
      constraints?.add("technology");
      continue;
    }
    const immediate = stages.buildImmediateManufactureCandidate(
      state,
      recipe,
      demandEffect,
      Math.min(stepUnits, targetUnits),
      good.i,
      constraints
    );
    if (immediate && targetLabor <= workersLeft + 0.001) {
      const perUnitNetGain = immediate.candidate.score;
      const immediateMarketCost = immediate.candidate.ingredientCost * immediate.candidate.units;
      const plan: GoalActionPlan = {
        goalGoodId: good.i,
        workersNeeded: targetLabor,
        marketCost: immediateMarketCost,
        projectedGain: perUnitNetGain * targetUnits,
        normalizedGain: perUnitNetGain,
        action: immediate.action,
        candidate: immediate.candidate
      };
      if (!bestPlan || plan.normalizedGain > bestPlan.normalizedGain + 0.001) bestPlan = plan;
      continue;
    }

    if (targetLabor > workersLeft + 0.001) constraints?.add("labor");
    let workersNeeded = targetLabor;
    let marketCost = 0;
    let feasible = true;
    let nextActionPlan: GoalActionPlan | null = null;

    for (const ingredient of recipe.ingredients) {
      const amountNeeded = targetUnits * ingredient.amount;
      let remaining = amountNeeded;

      const quote = Markets.quoteMarket(state.market, ingredient.goodId);
      const fromInventory = Math.min(remaining, state.inventory[ingredient.goodId] || 0);
      remaining -= fromInventory;

      const fromMarket = Math.min(remaining, quote.stock);
      remaining -= fromMarket;
      marketCost += fromMarket * quote.buyPrice;

      if (remaining <= 0.001) continue;

      const ingredientGood = Goods.get(ingredient.goodId);
      if (!ingredientGood) {
        constraints?.add("recipeUnavailable");
        feasible = false;
        break;
      }

      const lowerBoundWorkers =
        calibratedTextile && hasPhysicalTextileRecipe(ingredientGood.name)
          ? laborFor(ingredientGood, remaining)
          : remaining * (index.minWorkersByGood[ingredient.goodId] ?? Infinity);
      if (workersNeeded + lowerBoundWorkers > workersLeft + 0.001) {
        constraints?.add("labor");
        feasible = false;
        break;
      }

      const subPlan = stages.planGoodAction(
        index,
        state,
        ingredientGood,
        remaining,
        stepUnits,
        physicalTextile ? workersLeft - workersNeeded : workersLeft - targetUnits,
        demandEffect,
        path,
        constraints
      );

      if (!subPlan) {
        feasible = false;
        break;
      }

      workersNeeded += physicalTextile ? subPlan.workersNeeded : lowerBoundWorkers;
      marketCost += subPlan.marketCost;

      if (!nextActionPlan || subPlan.normalizedGain > nextActionPlan.normalizedGain + 0.001) {
        nextActionPlan = subPlan;
      }
    }

    if (!feasible || !nextActionPlan || workersNeeded > workersLeft + 0.001) {
      if (feasible && !nextActionPlan) constraints?.add("noPreparationAction");
      if (workersNeeded > workersLeft + 0.001) constraints?.add("labor");
      continue;
    }

    const projectedGain = totalProjectedGain - marketCost;
    // Textile feasibility uses calibrated work, but ranking remains profit per output lot (§23).
    const normalizedGain = physicalTextile
      ? projectedGain / targetUnits
      : workersNeeded > 0
        ? projectedGain / workersNeeded
        : projectedGain;
    const action = nextActionPlan.action;
    const candidate: ProductionCandidate = {
      ...nextActionPlan.candidate,
      score: normalizedGain * Math.min(stepUnits, targetUnits),
      goalGoodId: good.i,
      isPreparation: nextActionPlan.goalGoodId !== good.i,
      gainPerWorker: normalizedGain,
      workersNeeded
    };

    const plan: GoalActionPlan = {
      goalGoodId: good.i,
      workersNeeded,
      marketCost,
      projectedGain,
      normalizedGain,
      action,
      candidate
    };
    if (!bestPlan || plan.normalizedGain > bestPlan.normalizedGain + 0.001) bestPlan = plan;
  }

  path[good.i] = false;
  return bestPlan;
}

/** Plans one decision; the market does not change while it is planned, so its textile orders are reckoned once. */
export function makeProductionDecision(
  stages: ProductionStages,
  index: ProductionIndex,
  state: BurgProductionState,
  demandTargets: number[],
  demandCoverage: number[],
  activeGoalGoodId: number | null,
  workersLeft: number,
  fraction: number,
  candidateGoods: Good[] = index.productiveGoods
): ProductionDecision | null {
  return withTextileOrdersCache(() =>
    planProductionDecision(
      stages,
      index,
      state,
      demandTargets,
      demandCoverage,
      activeGoalGoodId,
      workersLeft,
      fraction,
      candidateGoods
    )
  );
}

export function planProductionDecision(
  stages: ProductionStages,
  index: ProductionIndex,
  state: BurgProductionState,
  demandTargets: number[],
  demandCoverage: number[],
  activeGoalGoodId: number | null,
  workersLeft: number,
  fraction: number,
  candidateGoods: Good[]
): ProductionDecision | null {
  // Candidate list is only attached to production records when debug.production is on.
  const collectCandidates = Boolean(DEBUG.production);
  const candidates: ProductionCandidate[] = [];
  const demandFocus = getDemandFocus(demandTargets, demandCoverage);
  const luxuryWeights = isLuxuryValueDemandEnabled() ? luxuryTierWeights(state.burg) : null;

  // A merchant's order is made beyond the market's own demand (merchant-production-orders.md §2.3).
  const merchantOrderLots = (good: Good) =>
    state.market.merchantOrderLots?.[good.i] ? (state.orderedCalibratedLots.get(good.i) ?? 0) : 0;
  const planGoal = (
    good: Good,
    effect: DemandEffect,
    constraints?: Set<ProductionConstraint>
  ): GoalActionPlan | null => {
    let units = fraction;
    if (hasPhysicalTextileRecipe(good.name)) {
      if (getEconomyCalibrationState().applyCalibration) {
        const perLot = Math.max(
          1e-9,
          laborPointsForLots(good.name, 1, Math.max(0, getWorldContext().populationRate ?? 0) || 1)
        );
        units = Math.min(fraction / perLot, state.remainingCalibratedLots.get(good.i) ?? Infinity);
      }
      if (HOUSEHOLD_GARMENT_NAMES.has(good.name))
        units = Math.min(
          units,
          getGarmentProductionHeadroom(state.market, state.inventory, good) + merchantOrderLots(good)
        );
    }
    const room = getStockLimitedLots(state, good);
    if (room <= 0) constraints?.add("excessStock");
    units = Math.min(units, room);
    if (good.name === "Wool Blankets")
      units = Math.min(
        units,
        getBlanketProductionHeadroom(state.market, state.inventory[good.i] || 0) + merchantOrderLots(good)
      );
    if (units <= 0 && (HOUSEHOLD_GARMENT_NAMES.has(good.name) || good.name === "Wool Blankets")) {
      const blankets = good.name === "Wool Blankets";
      const demand = blankets
        ? getMarketBlanketDemandProfile(state.market.i)
        : getMarketTextileDemandProfile(state.market.i);
      const headroom = blankets
        ? getBlanketProductionHeadroom(state.market, state.inventory[good.i] || 0)
        : getGarmentProductionHeadroom(state.market, state.inventory, good);
      if (headroom <= 0)
        constraints?.add(
          demand.monthlyDemand <= 0
            ? "noDemand"
            : getAffordableTextileDemand(state.market, blankets) <= 0
              ? "householdBudget"
              : "excessStock"
        );
    }
    return stages.planGoodAction(index, state, good, units, units, workersLeft, effect, [], constraints);
  };
  let chosenGoal: GoalActionPlan | null = null;
  let activeGoal: GoalActionPlan | null = null;
  const feasibleGoodIds: number[] = [];
  const observed: RankedGoal[] | null = rankingObserver ? [] : null;
  for (const good of candidateGoods) {
    if (!isGoodManufacturableInState(good, state.burg.state || 0)) {
      recordProductionDiagnostic(state.productionDiagnostics, "planning", good.i, ["technology"]);
      continue;
    }
    const populationDemandEffect = getDemandEffect(good, demandFocus, index.demandCoverageByGood, luxuryWeights);
    const strategicDemandMultiplier = getStrategicDemandMultiplier(
      state.strategicDemandByGood.get(good.i),
      demandFocus !== null
    );
    // Phase 5 (§9.4): 1 (no-op) for every good except Wine/Raisins — see viticultureAllocation.ts.
    const viticultureAllocationMultiplier = getViticultureAllocationMultiplier(good, state.burg.i ?? 0);
    const demandEffect: DemandEffect = {
      multiplier: populationDemandEffect.multiplier * strategicDemandMultiplier * viticultureAllocationMultiplier,
      category: populationDemandEffect.category
    };
    const constraints = new Set<ProductionConstraint>();
    const goalPlan = planGoal(good, demandEffect, constraints);
    if (!goalPlan || goalPlan.projectedGain <= 0) {
      if (goalPlan) {
        constraints.clear();
        constraints.add("profitability");
      }
      if (!constraints.size) constraints.add("unknown");
      recordProductionDiagnostic(state.productionDiagnostics, "planning", good.i, constraints);
      continue;
    }
    feasibleGoodIds.push(good.i);
    observed?.push(rankedGoal(good.i, goalPlan));
    if (collectCandidates) candidates.push(goalPlan.candidate);
    if (good.i === activeGoalGoodId) activeGoal = goalPlan;
    if (!chosenGoal || goalPlan.normalizedGain > chosenGoal.normalizedGain + 0.001) chosenGoal = goalPlan;
  }

  if (activeGoalGoodId !== null && chosenGoal && !activeGoal) {
    const activeGood = Goods.get(activeGoalGoodId);
    if (activeGood) {
      const populationDemandEffect = getDemandEffect(
        activeGood,
        demandFocus,
        index.demandCoverageByGood,
        luxuryWeights
      );
      const activeDemand: DemandEffect = {
        multiplier:
          populationDemandEffect.multiplier *
          getStrategicDemandMultiplier(state.strategicDemandByGood.get(activeGood.i), demandFocus !== null) *
          getViticultureAllocationMultiplier(activeGood, state.burg.i ?? 0),
        category: populationDemandEffect.category
      };
      activeGoal = planGoal(activeGood, activeDemand);
    }
  }

  if (activeGoal && chosenGoal && activeGoal.normalizedGain >= chosenGoal.normalizedGain) chosenGoal = activeGoal;
  if (observed && rankingObserver)
    rankingObserver({
      burgId: state.burg.i ?? 0,
      phase: rankingPhase,
      phaseStartStep: rankingPhaseStartStep,
      workersLeft,
      goals: observed,
      chosen: chosenGoal?.goalGoodId ?? null
    });
  for (const goodId of feasibleGoodIds)
    recordProductionDiagnostic(
      state.productionDiagnostics,
      "planning",
      goodId,
      goodId === chosenGoal?.goalGoodId ? [] : ["ranking"]
    );
  if (!chosenGoal) return null;

  const goalGood = Goods.get(chosenGoal.goalGoodId);
  const appliesStrategicLabor = goalGood && state.strategicDemandByGood.has(goalGood.i);
  const laborProductivity = appliesStrategicLabor
    ? getStrategicLaborProductivity(state.strategicLaborMarket, getStrategicOccupation(goalGood))
    : 1;

  return { action: chosenGoal.action, candidates, goalGoodId: chosenGoal.goalGoodId, laborProductivity };
}

export function rankedGoal(goodId: number, plan: GoalActionPlan): RankedGoal {
  return {
    goodId,
    projectedGain: rn(plan.projectedGain, 4),
    normalizedGain: rn(plan.normalizedGain, 4),
    workersNeeded: rn(plan.workersNeeded, 4),
    marketCost: rn(plan.marketCost, 4)
  };
}
