import {
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { DEBUG, ERROR, rn } from "@/extensions/hostUtils";
import { getMechanizedTextilesOutputMultiplier, getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getContainerReuseCost } from "@/simulation/containerReuseSettings";
import { postBurgCash } from "../accounts";
import { isBrewedDrink } from "../brewedDrinks";
import { getDiscontentLaborMultiplier } from "../burgDiscontent";
import { creditHouseholdWealth } from "../burgMarketLedgers";
import { getByproductAuxNeeds } from "../byproductAuxUses";
import { getYearlyWorksUse } from "../clothUse";
import { recordCraftSpend } from "../craftCredit";
import { getGoodDemandCalibration, laborPointsForLots } from "../craftDemandCalibration";
import { hasCraftMoneyObserver, observeCraftMoney } from "../craftMoneyObserver";
import { getCurryingTallow } from "../curryingTallow";
import { isReturnedCaskDrink } from "../foodLots";
import {
  ensureContainerCirculation,
  getFoodProcessingProductionHeadroom,
  recordBeerCaskFilling,
  recordFoodMarketIntake,
  recordFoodProcessingConsumption,
  recordOrchardCaskFilling,
  recordWineCaskFilling
} from "../foodProcessingLedger";
import { type Good, Goods } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM, STATE_TECHNOLOGY_GATED_GOODS } from "../goodTechnologyUnlocks";
import { getGuildBonus } from "../guildKnowledge";
import { getCraftDomainForGood } from "../guildKnowledgeTypes";
import { getPurchasableUnits } from "../marketPurchases";
import { Markets } from "../markets-generator";
import type { Deal } from "../marketTypes";
import { getModifiers } from "../production-utils";
import { type ProductionConstraint, recordProductionDiagnostic } from "../productionDiagnostics";
import type { MfgRecord, ProductionRecipeEntry } from "../productionRecordTypes";
import { getContainerYieldCap, planContainerDraw, recordContainerFilling } from "../returnableContainers";
import { isSmithingWorkshopProductGood } from "../smithingProductProgram";
import { SmithingWorkshopAccounting } from "../smithingWorkshopLedger";
import { setStock } from "../stockMoves";
import { getManufactureWageRate } from "../strategicLaborMarkets";
import { getSubsistenceWage } from "../subsistenceWage";
import { getBlanketProductionHeadroom, getGarmentProductionHeadroom } from "../textileDemand";
import { HOUSEHOLD_GARMENT_NAMES, hasPhysicalTextileRecipe } from "../textileRecipeContracts";
import { getFeltTownToolStock, getTownToolOutputMultiplier } from "../townToolStock";
import { hasPhysicalWoodRecipe } from "../woodRecipeContracts";
import { addDemandCoverage } from "./demandCoverage";
import { getDrinkContainerUse, withNewContainers } from "./drinkContainers";
import { recordBurgShelf } from "./householdPurchases";
import { manufactureCapObserver } from "./productionObservers";
import type { BurgProductionState, ProductionDecision, ProductionIndex } from "./productionTypes";
import { getStockLimitedLots } from "./stockLimitedLots";

/** State-scoped technology availability for otherwise globally registered manufactured goods. */
export function isGoodManufacturableInState(good: Pick<Good, "name" | "requiredTechnology">, stateId: number): boolean {
  if (
    good.requiredTechnology &&
    !isTechnologyStageAtLeast(getTechnologyStage(good.requiredTechnology, stateId), GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM)
  ) {
    return false;
  }
  const stateGate = STATE_TECHNOLOGY_GATED_GOODS[good.name];
  return stateGate ? isTechnologyStageAtLeast(getTechnologyStage(stateGate.id, stateId), stateGate.minimum) : true;
}

/**
 * `laborBudget` is a population-point labor allocation, not a lot count. Prior to
 * docs/plan/craft-demand-calibration.md PR 3, this method assumed labor and yield were the same
 * quantity (`actualYield = Math.min(workerFraction, maxYield)`), which forced a low-labor-
 * intensity good like Barrels to produce hundreds of lots in a single step whenever a full 1.0
 * labor slice was offered. When `applyCalibration` is on, `laborBudget` is first converted to a
 * desired lot count via the good's authored `laborPointsPerLot` (craftDemandCalibration.ts) —
 * unmapped goods keep `laborPerLot = 1`, so `desiredLots` is numerically identical to the legacy
 * `workerFraction` for them. `laborUsed` reflects only the labor actually consumed by the final,
 * fully-capped `actualYield` — zero on every early-return path (nothing was actually
 * manufactured), never the full offered `laborBudget`.
 */
export function executeManufacture(
  state: BurgProductionState,
  index: ProductionIndex,
  decision: ProductionDecision,
  laborBudget: number
): { yieldLots: number; laborUsed: number; undoneLots?: number } {
  const { good, ingredients, byproducts, maxYield, ingredientCostPerUnit, smithingProgram } = decision.action;
  const cultureModifier = getModifiers(good, state.burg.cell);
  // The Burg's craft guild for this Good's domain (GuildKnowledge.settleAnnual()) applies as an
  // efficiency multiplier alongside culture — docs/plan/knowledge-guild-system.md §6, §9 Phase 2.
  const domain = getCraftDomainForGood(good.name);
  const guildBonus = domain && state.burg.i ? getGuildBonus(state.burg.i, domain) : 1;
  // Mechanized spinning/weaving (docs/plan/technology-development-roadmap.md §8) stacks on top of
  // the guild-technique bonus for the whole textiles domain (Cloth/Garments/Sails), not just Cloth
  // itself — mechanization improved the whole weaving trade, and Garments/Sails are woven from it.
  const technologyBonus =
    domain === "textiles" && state.burg.state ? getMechanizedTextilesOutputMultiplier(state.burg.state) : 1;
  const discontentMultiplier = getDiscontentLaborMultiplier(state.burg.discontent);
  // A short town tool stock makes every craft lot take more labour (iron-distribution.md §5 J-1.10 option F-town).
  const townToolMultiplier = getTownToolOutputMultiplier(getFeltTownToolStock(state.market.i, state.burg.state ?? 0));
  const outputMultiplier =
    townToolMultiplier *
    cultureModifier *
    guildBonus *
    technologyBonus *
    decision.laborProductivity *
    discontentMultiplier *
    (smithingProgram?.outputMultiplier ?? 1);
  const physicalRecipe = hasPhysicalWoodRecipe(good.name) || hasPhysicalTextileRecipe(good.name);
  // Observation only: the lots each cap left (setManufactureCapObserver).
  const caps = {
    labour: Number.NaN,
    target: maxYield,
    funds: Number.POSITIVE_INFINITY,
    materials: Number.NaN,
    laborPerLot: Number.NaN
  };
  const observeCaps = (made: number, reason: ProductionConstraint | null) =>
    manufactureCapObserver?.({
      burgId: state.burg.i ?? 0,
      marketId: state.market.i,
      goodId: good.i,
      ...caps,
      made,
      reason
    });
  const failed = (reason: ProductionConstraint) => {
    recordProductionDiagnostic(state.productionDiagnostics, "execution", good.i, [reason]);
    observeCaps(0, reason);
    return { yieldLots: 0, laborUsed: 0 };
  };
  if (!(outputMultiplier > 0)) return failed("productivity");
  if (laborBudget <= 0) return failed("domainCap");
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  const baseLaborPerLot = applyCalibration ? Math.max(1e-9, laborPointsForLots(good.name, 1, populationRate)) : 1;
  const laborPerLot = baseLaborPerLot / (physicalRecipe ? outputMultiplier : 1);
  const desiredLots = laborBudget / laborPerLot;
  caps.labour = desiredLots;
  caps.laborPerLot = laborPerLot;
  // Work left undone earlier in the month by hungry or cold hands is offered here only to be taken off again below.
  const workCapacity = state.workCapacity ?? 1;
  const undone = workCapacity < 1 ? (state.undoneLots?.get(good.i) ?? 0) : 0;
  let actualYield = Math.min(desiredLots + undone, maxYield);
  // A State's military order is made on the town's own money and bought by the State from the market
  // when it draws the goods (docs/plan/market-stock-draw-payments.md §3.3).
  const availableFunds = state.burg.treasury ?? 0;
  const wageRate = getManufactureWageRate(state.strategicLaborMarket, good, getSubsistenceWage(state.market));
  const wageCostPerLot = laborPerLot * wageRate;

  if (HOUSEHOLD_GARMENT_NAMES.has(good.name)) {
    actualYield = Math.min(actualYield, getGarmentProductionHeadroom(state.market, state.inventory, good));
  }
  // Made for its own sake only: what a town makes on the way to another good is bounded by that good.
  if (decision.goalGoodId === good.i) actualYield = Math.min(actualYield, getStockLimitedLots(state, good));
  if (good.name === "Wool Blankets") {
    actualYield = Math.min(actualYield, getBlanketProductionHeadroom(state.market, state.inventory[good.i] || 0));
  }
  const foodHeadroom = getFoodProcessingProductionHeadroom(state.market, good.name, state.inventory[good.i] || 0);
  actualYield = Math.min(actualYield, foodHeadroom);
  // A good with neither a calibrated floor nor a ceiling of its own makes at most a lot a point
  // of labor offered, as it did when such a lot cost a whole point. Its real work time is far less
  // (craftDemandCalibration.ts), and with nothing else to stop it Tar and Spinning Wheels ran to
  // thousands of lots a month (urban-craft-staffing.md §10.2, §10.3). The sawyers stop at the beams of a year's works.
  if (
    applyCalibration &&
    !getGoodDemandCalibration(good.name) &&
    !Number.isFinite(foodHeadroom) &&
    getYearlyWorksUse(state.market, good) === undefined
  )
    actualYield = Math.min(actualYield, laborBudget + undone);

  // Cap production by what the Burg (or State military fund) can actually afford. Without this,
  // ingredient purchases below had no budget check (Markets.buy() defaults to an unlimited budget)
  // and a Burg could keep manufacturing at a loss indefinitely, sinking burg.treasury unboundedly
  // negative — mirrors the budget cap fillDemandFromMarket already applies to demand-fulfillment
  // purchases. L2 Phase 1 adds wages to the same cap so labor-intensive goods stop where labor
  // is expensive and the purse is empty (docs/plan/economy-coupling-audit.md L2).
  const costPerLot = ingredientCostPerUnit + wageCostPerLot;
  if (costPerLot > 0) {
    const affordableYield = Math.max(0, availableFunds) / costPerLot;
    caps.funds = affordableYield;
    actualYield = Math.min(actualYield, affordableYield);
  }
  // A cask goes out full and must come back before it is filled again: the market's empties and
  // the casks it can buy cap the filling (returnableContainers.ts).
  const containerUse = getDrinkContainerUse(good, ingredients);
  const filledPerLot = physicalRecipe ? 1 : outputMultiplier;
  if (containerUse && actualYield > 0.001) {
    const containerGood = Goods.get(containerUse.goodId);
    const purchasable =
      (state.inventory[containerUse.goodId] || 0) +
      (containerGood ? getPurchasableUnits(state.market, containerGood) : 0);
    actualYield = Math.min(
      actualYield,
      getContainerYieldCap(
        ensureContainerCirculation(state.market).empties[containerUse.container] ?? 0,
        purchasable,
        containerUse.setPerLot,
        containerUse.replacementPerLot,
        filledPerLot
      )
    );
    if (actualYield <= 0.001) return failed("materials");
  }
  let execIngredients = containerUse
    ? withNewContainers(ingredients, containerUse, state.market, actualYield, filledPerLot)
    : ingredients;
  // The decision may be several steps old (a sticky goal), and the shelves have moved since: an
  // earlier step took the Barrels it counted. Every purchase below takes stock at once, so a
  // later ingredient that could not be bought left the earlier ones taken and unpaid for — the
  // brewers' grain vanished with the casks they could not get (urban-craft-staffing.md §10.12).
  // Size the batch to the inputs and purse there are now, before the first purchase.
  if (!physicalRecipe && actualYield > 0.001) {
    for (const ingredient of execIngredients) {
      if (!(ingredient.amount > 0)) continue;
      const ingredientGood = Goods.get(ingredient.goodId);
      const purchasable = ingredientGood ? getPurchasableUnits(state.market, ingredientGood) : 0;
      actualYield = Math.min(
        actualYield,
        ((state.inventory[ingredient.goodId] || 0) + purchasable) / ingredient.amount
      );
    }
    const freshCost = (lots: number): number =>
      lots * wageCostPerLot +
      execIngredients.reduce((total, ingredient) => {
        const fromMarket = Math.max(0, lots * ingredient.amount - (state.inventory[ingredient.goodId] || 0));
        return total + fromMarket * Markets.quoteMarket(state.market, ingredient.goodId, state.burg.i).buyPrice;
      }, 0);
    caps.materials = actualYield;
    const cost = freshCost(actualYield);
    if (cost > Math.max(0, availableFunds) && cost > 0) actualYield *= Math.max(0, availableFunds) / cost;
    if (actualYield <= 0.001) return failed(cost > 0 && !(availableFunds > 0) ? "funds" : "materials");
  }
  if (actualYield <= 0.001)
    return failed(costPerLot > 0 && availableFunds / costPerLot <= 0.001 ? "funds" : "outputTarget");
  let undoneLots = 0;
  if (workCapacity < 1) {
    const offered = Math.max(0, actualYield - undone);
    actualYield = offered * workCapacity;
    undoneLots = offered - actualYield;
    state.undoneLots?.set(good.i, undone + undoneLots);
    if (actualYield <= 0.001) return failed("productivity");
  }
  const laborUsed = actualYield * laborPerLot;
  observeCaps(actualYield, null);

  // Physical recipes improve work speed, never create material through an output bonus.
  const produced = physicalRecipe ? actualYield : rn(actualYield * outputMultiplier, 2);
  if (!produced) return failed("outputTarget");

  if (containerUse)
    execIngredients = withNewContainers(ingredients, containerUse, state.market, actualYield, filledPerLot);
  // Plan all ingredient sourcing first; bail out before mutating state if any market buy fails.
  type Plan = { ingredientId: number; amount: number; fromInventory: number; deal: Deal | null };
  const plans: Plan[] = [];
  // Validate all physical inputs with fresh customer quotes before the first purchase.
  if (physicalRecipe) {
    let requiredBudget = 0;
    for (const ingredient of execIngredients) {
      const amount = Math.max(0, actualYield * ingredient.amount - (state.inventory[ingredient.goodId] || 0));
      const quote = Markets.quoteMarket(state.market, ingredient.goodId, state.burg.i);
      if (amount > quote.stock + 1e-9) return failed("materials");
      requiredBudget += amount * quote.buyPrice;
    }
    if (requiredBudget + laborUsed * wageRate > Math.max(0, availableFunds) + 1e-9) return failed("funds");
  }
  let remainingBudget = Math.max(0, availableFunds);
  for (const ingredient of execIngredients) {
    const ingredientId = ingredient.goodId;
    const amount = actualYield * ingredient.amount;
    const fromInventory = Math.min(state.inventory[ingredientId] || 0, amount);
    const fromMarket = Math.max(0, amount - fromInventory);

    let deal: Deal | null = null;
    if (fromMarket > (physicalRecipe ? 1e-12 : 0.01)) {
      deal = Markets.buy({
        burg: state.burg,
        good: Goods.get(ingredientId)!,
        units: fromMarket,
        exactUnits: physicalRecipe,
        budget: remainingBudget,
        flow: { category: "recipeInput", guildDomain: domain, relatedGoodId: good.i }
      });
      if (!deal || deal.units < fromMarket - (physicalRecipe ? 1e-9 : 0.01)) {
        // Null deal: no stock or no budget left at all. Partial deal: budget ran out mid-purchase
        // (the affordableYield cap above is an estimate and can drift from execution-time prices).
        // Either way, bail out before producing more than the ingredients actually paid for.
        const message = `Failed to acquire ${rn(fromMarket, 2)} units of ${Goods.get(ingredientId)?.name} from market for production of ${good.name}`;
        ERROR && console.error(message);
        return failed("procurementFailed");
      }
      remainingBudget = Math.max(0, remainingBudget - deal.units * deal.price);
    }
    plans.push({ ingredientId, amount, fromInventory, deal });
  }
  // Curriers stuff the leather of shoes, leather goods and harness with tallow; it is bought as
  // far as the market has it and the purse allows, and never stops the work (docs/plan/currying-tallow.md).
  const dressing = getCurryingTallow(good.name, execIngredients, actualYield);
  if (dressing && remainingBudget > 1e-9) {
    const deal = Markets.buy({
      burg: state.burg,
      good: dressing.tallow,
      units: dressing.units,
      budget: remainingBudget,
      flow: { category: "recipeInput", guildDomain: domain, relatedGoodId: good.i }
    });
    if (deal && deal.units > 0) {
      remainingBudget = Math.max(0, remainingBudget - deal.units * deal.price);
      plans.push({ ingredientId: dressing.tallow.i, amount: deal.units, fromInventory: 0, deal });
    }
  }
  // Historical auxiliary byproduct uses (fulling Soap for woolens, bellows Leather for forges/smelters):
  // bought as far as stock and remaining budget allow, and never stop the primary craft.
  for (const aux of getByproductAuxNeeds(good.name, actualYield)) {
    if (!(remainingBudget > 1e-9)) break;
    const deal = Markets.buy({
      burg: state.burg,
      good: aux.good,
      units: aux.units,
      budget: remainingBudget,
      flow: { category: "recipeInput", guildDomain: domain, relatedGoodId: good.i }
    });
    if (deal && deal.units > 0) {
      remainingBudget = Math.max(0, remainingBudget - deal.units * deal.price);
      plans.push({ ingredientId: aux.good.i, amount: deal.units, fromInventory: 0, deal });
    }
  }

  const recipe: ProductionRecipeEntry[] = [];
  let materialCost = 0;
  for (const { ingredientId, amount, fromInventory, deal } of plans) {
    if (deal) {
      state.records.push({ dealId: deal.i });
      const marketCost = deal.units * deal.price;
      materialCost += marketCost;
      state.ingredientCosts += marketCost;
      postBurgCash(state.burg, -marketCost, "craft.ingredients", physicalRecipe ? null : 2);
      recordCraftSpend(state.burg.i, marketCost);
    }
    recipe.push({ goodId: ingredientId, units: physicalRecipe ? amount : rn(amount, 2) });

    const ingredient = Goods.get(ingredientId);
    if (ingredient) recordFoodProcessingConsumption(state.market, ingredient.name, amount);

    state.inventory[ingredientId] = Math.max(0, (state.inventory[ingredientId] || 0) - fromInventory);
    recordBurgShelf("burgShelfUse", ingredientId, fromInventory, state.market.i, state.burg.i, good.i);
    addDemandCoverage(state.demandCoverage, ingredientId, -fromInventory, index.demandCoverageByGood);
  }

  const wageBill = rn(laborUsed * wageRate, 2);
  if (wageBill > 0) {
    postBurgCash(state.burg, -wageBill, "craft.wages");
    recordCraftSpend(state.burg.i, wageBill);
    creditHouseholdWealth(state.burg.i, wageBill, "craft.wages");
  }

  state.inventory[good.i] = (state.inventory[good.i] || 0) + produced;
  recordBurgShelf("burgShelfMade", good.i, produced, state.market.i, state.burg.i);

  const producedByproducts: ProductionRecipeEntry[] = [];
  for (const byproduct of byproducts) {
    // Byproducts follow consumed input (actualYield), not master/guild-enhanced sale output.
    const units = physicalRecipe ? actualYield * byproduct.amount : rn(actualYield * byproduct.amount, 2);
    if (units <= 0) continue;
    const byproductGood = Goods.get(byproduct.goodId);
    if (!byproductGood) continue;
    depositByproductInMarket(state, byproductGood, units, physicalRecipe);
    producedByproducts.push({ goodId: byproduct.goodId, units });
  }

  let reuseBill = 0;
  if (containerUse) {
    const circulation = ensureContainerCirculation(state.market);
    const filledLots = actualYield * filledPerLot;
    const draw = planContainerDraw(
      circulation,
      containerUse.drink,
      containerUse.container,
      filledLots,
      actualYield * containerUse.replacementPerLot
    );
    recordContainerFilling(circulation, containerUse.drink, containerUse.container, filledLots, draw);
    // Washing and mending the empties is the brewer's work, paid to the town's households.
    reuseBill = rn(draw.reused * (Goods.get(containerUse.goodId)?.value ?? 0) * getContainerReuseCost(), 2);
    if (reuseBill > 0) {
      postBurgCash(state.burg, -reuseBill, "craft.reuse");
      recordCraftSpend(state.burg.i, reuseBill);
      creditHouseholdWealth(state.burg.i, reuseBill, "craft.reuse");
    }
  }
  if (good.name === "Wine" || isBrewedDrink(good.name) || isReturnedCaskDrink(good.name)) {
    const barrelIngredient = ingredients.find(ingredient => Goods.get(ingredient.goodId)?.name === "Barrels");
    const replacementCasks = produced * (barrelIngredient?.amount ?? 0);
    if (good.name === "Wine") recordWineCaskFilling(state.market, produced, replacementCasks);
    else if (isReturnedCaskDrink(good.name))
      recordOrchardCaskFilling(state.market, good.name, produced, replacementCasks);
    else recordBeerCaskFilling(state.market, produced, replacementCasks);
  }

  addDemandCoverage(state.demandCoverage, good.i, produced, index.demandCoverageByGood);
  if (hasCraftMoneyObserver()) {
    observeCraftMoney({
      kind: "make",
      burgId: state.burg.i ?? 0,
      goodId: good.i,
      units: produced,
      materialCost,
      wages: wageBill,
      reuse: reuseBill
    });
  }

  const record: MfgRecord = { goodId: good.i, units: produced, recipe };
  if (producedByproducts.length) record.byproducts = producedByproducts;
  if (cultureModifier !== 1) record.cultureModifier = cultureModifier;
  if (smithingProgram) record.smithingProgram = smithingProgram;
  if (DEBUG.production) record.candidates = decision.candidates;
  state.records.push(record);

  if (state.burg.i && isSmithingWorkshopProductGood(good.name)) {
    SmithingWorkshopAccounting.recordProduction({
      burgId: state.burg.i,
      goodId: good.i,
      materials: recipe,
      materialCost,
      unitsProduced: produced,
      masterCharacterId: smithingProgram?.masterCharacterId ?? null
    });
  }

  recordProductionDiagnostic(state.productionDiagnostics, "execution", good.i, [], {
    outputLots: produced,
    laborPoints: laborUsed,
    wagesPaid: wageBill,
    materialCost
  });
  return { yieldLots: produced, laborUsed, undoneLots: undoneLots * filledPerLot };
}

/** Places unavoidable manufacturing residue directly into the local market, without a sale. */
export function depositByproductInMarket(
  state: Pick<BurgProductionState, "burg" | "market">,
  good: Good,
  units: number,
  exactUnits = false
): void {
  const marketGood = state.market.goods[good.i] ?? { stock: 0, price: good.value };
  state.market.goods[good.i] = marketGood;
  setStock(
    marketGood,
    good.i,
    exactUnits ? marketGood.stock + units : rn(marketGood.stock + units, 2),
    "production.byproduct"
  );
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: good.i,
    units,
    marketId: state.market.i,
    burgId: state.burg.i
  });
  recordFoodMarketIntake(state.market, good.name, units);

  const marketIntake = getOrCreateCumulativeGoodsSales();
  if (marketIntake) marketIntake[good.i] = rn((marketIntake[good.i] ?? 0) + units, 2);
  const marketProduction = getOrCreateMarketGoodProductionTotals();
  if (marketProduction) {
    const key = `${state.market.i}:${good.i}`;
    marketProduction[key] = rn((marketProduction[key] ?? 0) + units, 2);
  }
}
