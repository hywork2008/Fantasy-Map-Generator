import { getTownHarvestHelperDays } from "@/extensions/economy/context/agriculture";
import {
  getBurgProductionRecords,
  getSimulationMonth,
  getWorldContext,
  setBurgProductionRecords
} from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postBurgCash } from "../accounts";
import { PEAK_MONTH_WORK_MULTIPLIER, WORKABLE_DAYS_PER_ADULT_PER_MONTH } from "../agriculturalLandUse";
import { isBrewedDrink } from "../brewedDrinks";
import { drawCraftCredit, recordCraftIncome } from "../craftCredit";
import { laborPointsForLots } from "../craftDemandCalibration";
import { smoothCraftWorkers } from "../craftEmployment";
import { observeCraftMoney } from "../craftMoneyObserver";
import { peopleToPoints } from "../craftScale";
import { getCraftWorkforce } from "../craftWorkforce";
import { Goods, isGoodEnabled } from "../goods-generator";
import { CRAFT_KNOWLEDGE_DOMAINS, type CraftKnowledgeDomain, getCraftDomainForGood } from "../guildKnowledgeTypes";
import { GUILD_PROFIT_SHARE, GuildTreasury } from "../guildTreasury";
import { livestockFeedMonth } from "../livestockFeedState";
import { getCraftSaleToll } from "../markets/tradeTerms";
import { Markets } from "../markets-generator";
import { millersForSacks } from "../millCapacity";
import { expectedWorkerPoints, OCCUPATIONAL_CALIBRATION, type OccupationalPool } from "../occupationalCalibration";
import type { SlaughterResult } from "../slaughter";
import { isSmithingWorkshopProductGood } from "../smithingProductProgram";
import { SmithingWorkshopAccounting } from "../smithingWorkshopLedger";
import { hasPhysicalTextileRecipe } from "../textileRecipeContracts";
import {
  getDrinkSellingWorkPoints,
  getShoeShopWorkPoints,
  getTownBreadWorkPoints,
  getTownMendingWorkPoints
} from "../tradeServiceWork";
import { recordUrbanCraftCapacity } from "../urbanCraftCapacity";
import { advanceViticultureAllocationShares } from "../viticultureAllocation";
import { hasPhysicalWoodRecipe } from "../woodRecipeContracts";
import { recordBurgShelf } from "./householdPurchases";
import { burgProductionEndObserver } from "./productionObservers";
import { isMfgRecord } from "./productionRecords";
import type { ProductionStages } from "./productionStages";
import type { BurgProductionState, ProductionCycle } from "./productionTypes";
import { craftDomainKey, getExpectedWorkerArgs, runWorkerLoop } from "./workerLoop";

/**
 * Population points of a town's adults out in the fields and meadows this month, which its
 * workshops cannot employ (docs/plan/urban-harvest-help.md). Helpers work a peak month's days.
 */
export function getHarvestHelperPoints(burgId: number): number {
  const days = getTownHarvestHelperDays()[burgId * 12 + livestockFeedMonth() - 1] ?? 0;
  if (!(days > 0)) return 0;
  const people = days / (WORKABLE_DAYS_PER_ADULT_PER_MONTH * PEAK_MONTH_WORK_MULTIPLIER);
  return (
    people / (Math.max(1, getWorldContext().populationRate || 1) * Math.max(1e-9, getWorldContext().urbanization ?? 1))
  );
}

/** A step of PRODUCTION_CYCLE_STEPS. */
export function produceForBurg(stages: ProductionStages, burg: Burg, cycle: ProductionCycle): void {
  if (!burg.i || burg.removed || !burg.market) return;
  const market = Markets.get(burg.market);
  if (!market) return;

  const state = stages.createBurgProductionState(
    burg,
    market,
    cycle.index,
    cycle.strategicLaborMarketById.get(market.i),
    cycle.constructionOperationByBurg.get(burg.i),
    Math.max(
      0,
      getCraftWorkforce(burg, cycle.basicWorkersByBurg.get(burg.i) ?? 0, cycle.childLabourEquivalent) -
        (cycle.saltWorkersByBurg.get(burg.i) ?? 0) -
        getHarvestHelperPoints(burg.i)
    )
  );
  // Book credit tides the workshops over the months the purse is low (craftCredit.ts).
  const creditDrawn = drawCraftCredit(burg);
  const treasuryAtStart = burg.treasury ?? 0;
  const startLots = burgProductionEndObserver ? new Map(state.remainingCalibratedLots) : null;
  const craftWorkersUsed = runWorkerLoop(stages, cycle.index, state);
  if (burgProductionEndObserver && startLots) {
    const calibratedTargets = new Map<number, readonly [number, number, number, number]>();
    for (const [goodId, lots] of startLots) {
      const [floor, reserve] = state.calibratedTargetTrace?.get(goodId) ?? [lots, 1];
      calibratedTargets.set(goodId, [lots, floor, reserve, state.orderedCalibratedLots.get(goodId) ?? 0]);
    }
    const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
    const expectedArgs = getExpectedWorkerArgs(state, populationRate);
    const expectedByPool = new Map<OccupationalPool, number>();
    for (const row of OCCUPATIONAL_CALIBRATION)
      if (row.guildDomain) expectedByPool.set(row.pool, expectedWorkerPoints({ ...expectedArgs, row }));
    burgProductionEndObserver({
      burgId: burg.i ?? 0,
      marketId: market.i,
      workforce: state.workforce,
      used: craftWorkersUsed.total,
      creditDrawn,
      treasuryAtStart,
      treasury: burg.treasury ?? 0,
      remainingCalibratedLots: state.remainingCalibratedLots,
      calibratedTargets,
      expectedByPool,
      villageShoemakerUsed: craftWorkersUsed.village,
      diagnostics: state.productionDiagnostics
    });
  }
  recordUrbanCraftCapacity(
    burg.i,
    market.i,
    state.workforce,
    craftWorkersUsed.total,
    craftWorkersUsed.byDomain.get("textiles") ?? 0,
    getEconomyCalibrationState().applyCalibration,
    state.productionDiagnostics
  );
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  cycle.craftObservationsByBurg.set(burg.i, {
    priorTotal: cycle.craftWorkersByBurg.get(burg.i) ?? 0,
    observedTotal: craftWorkersUsed.total,
    priorByDomain: new Map(
      CRAFT_KNOWLEDGE_DOMAINS.map(domain => [
        domain,
        cycle.craftDomainWorkersByKey.get(craftDomainKey(burg.i!, domain)) ?? 0
      ])
    ),
    observedByDomain: new Map(craftWorkersUsed.byDomain)
  });
  cycle.craftWorkersByBurg.set(
    burg.i,
    smoothCraftWorkers(cycle.craftWorkersByBurg.get(burg.i) ?? 0, craftWorkersUsed.total, populationRate)
  );
  for (const domain of CRAFT_KNOWLEDGE_DOMAINS) {
    const key = craftDomainKey(burg.i, domain);
    const observed = craftWorkersUsed.byDomain.get(domain) ?? 0;
    const smoothed = smoothCraftWorkers(cycle.craftDomainWorkersByKey.get(key) ?? 0, observed, populationRate);
    cycle.craftDomainWorkersByKey.set(key, smoothed);
  }
  // Phase 5 (docs/plan/biome-goods-producer-ecosystem.md §9.4): advances Wine/Raisins' smoothed
  // allocation shares from this cycle's market snapshot, read back next cycle by
  // getViticultureAllocationMultiplier() in makeProductionDecision() — same one-cycle-lag timing
  // as the craft employment smoothing above.
  advanceViticultureAllocationShares(burg.i, market);

  const phaseRevenue = sellInventoryToMarket(state, cycle.saleBudgetByBurg);
  postBurgCash(burg, phaseRevenue, "craft.sales");
  recordCraftIncome(burg.i, phaseRevenue);
  burg.product = rn(Math.max(0, phaseRevenue - state.ingredientCosts), 2);
  // Gives a treasury=0 Burg with no local resource a recovery chance even without new product
  // this cycle, drawing only from its own domain guilds' accumulated capital (docs/plan/
  // burg-treasury-equilibrium.md §3.2).
  GuildTreasury.payoutStrugglingBurg(burg);
  // The fraternities spend what they hold beyond their working capital in the town (docs/plan/guild-spending.md).
  GuildTreasury.spendGuildSurplus(burg);
  // The guild master lives on their own workshop's earnings (docs/plan/guild-master-workshop.md).
  recordCraftIncome(burg.i, -GuildTreasury.settleWorkshopEarnings(burg));

  setBurgProductionRecords(burg, state.records);
}

/**
 * Adds craft work done outside the worker loop — private tailoring commissions, and the
 * butchers', tanners' and bakers' work on what the town ate and the hides it took in
 * (docs/plan/urban-craft-staffing.md §6.4) — to a Burg's observed craft workers this cycle.
 * @internal A step of PRODUCTION_CYCLE_STEPS.
 */
export function recordServiceEmployment(
  cycle: ProductionCycle,
  burgId: number,
  domain: CraftKnowledgeDomain,
  points: number
): void {
  const observation = cycle.craftObservationsByBurg.get(burgId);
  if (!observation || !(points > 0)) return;
  observation.observedTotal += points;
  observation.observedByDomain.set(domain, (observation.observedByDomain.get(domain) ?? 0) + points);
  const rate = Math.max(1, getWorldContext().populationRate || 1);
  cycle.craftWorkersByBurg.set(burgId, smoothCraftWorkers(observation.priorTotal, observation.observedTotal, rate));
  cycle.craftDomainWorkersByKey.set(
    craftDomainKey(burgId, domain),
    smoothCraftWorkers(observation.priorByDomain.get(domain) ?? 0, observation.observedByDomain.get(domain) ?? 0, rate)
  );
}

/**
 * The victualling and leather trades' work on the month's carcasses and bread (§6.4), and the
 * selling and mending that make no Good (docs/plan/labor-per-good.md §10 L4). The butchers dress
 * and sell the Meat the town bought; the tanners work the hides its market took in, shared by the
 * market's towns by people; the bakers bake the bread the town ate and sell that of the mills'
 * flour; the alewives and coopers sell the ale and casks the town made; the shoemakers keep shop; the old-clothes dealers,
 * menders and cobblers work on what the townspeople wear out (tradeServiceWork.ts).
 * @internal A step of PRODUCTION_CYCLE_STEPS.
 */
export function recordCarcassAndBreadWork(
  stages: ProductionStages,
  cycle: ProductionCycle,
  slaughter: SlaughterResult
): void {
  if (!getEconomyCalibrationState().applyCalibration) return;
  const rate = Math.max(1, getWorldContext().populationRate || 1);
  for (const [burgId, wains] of slaughter.meatBoughtByBurg)
    recordServiceEmployment(cycle, burgId, "victualling", laborPointsForLots("Meat", wains, rate));

  for (const burg of cycle.sortedBurgs) {
    if (!burg.i || burg.removed || !burg.market) continue;
    const market = Markets.get(burg.market);
    const hides = slaughter.leatherByMarket.get(burg.market) ?? 0;
    const marketPopulation = stages.getUrbanPopulationOfMarket(burg.market);
    if (hides > 0 && marketPopulation > 0) {
      const share = rn(burg.population || 0, 2) / marketPopulation;
      recordServiceEmployment(cycle, burg.i, "leather", laborPointsForLots("Leather", hides * share, rate));
    }
    const diet = market?.foodLedger?.monthlyConsumption?.dietByBurg?.[burg.i];
    recordServiceEmployment(cycle, burg.i, "baking", getTownBreadWorkPoints(diet, rate));
    let beerLots = 0;
    let barrelLots = 0;
    for (const record of getBurgProductionRecords(burg)) {
      if (!isMfgRecord(record)) continue;
      const name = Goods.get(record.goodId)?.name;
      if (name && isBrewedDrink(name)) beerLots += record.units;
      else if (name === "Barrels") barrelLots += record.units;
    }
    const selling = getDrinkSellingWorkPoints(beerLots, barrelLots, rate);
    recordServiceEmployment(cycle, burg.i, "brewing", selling.brewing);
    recordServiceEmployment(cycle, burg.i, "woodworking", selling.cooperage);
    const mending = getTownMendingWorkPoints(rn(burg.population || 0, 2), rate);
    recordServiceEmployment(cycle, burg.i, "textiles", mending.textiles);
    recordServiceEmployment(cycle, burg.i, "leather", mending.leather);
    recordServiceEmployment(cycle, burg.i, "leather", getShoeShopWorkPoints(rn(burg.population || 0, 2), rate));
    // The millers work what the town's mills ground this month; their guild is the bakers'
    // (occupationalCalibration.ts `milling`, grain-milling-methods.md §4.6).
    const milling = market?.foodLedger?.monthlyMilling;
    const sacks = milling?.month === getSimulationMonth() ? (milling.sacksByBurg[burg.i] ?? 0) : 0;
    if (sacks > 0) recordServiceEmployment(cycle, burg.i, "baking", peopleToPoints(millersForSacks(sacks), rate));
  }
}

export function sellInventoryToMarket(
  state: BurgProductionState,
  saleBudgetByBurg: ReadonlyMap<number, number>
): number {
  let phaseRevenue = 0;
  const taxRate = getCraftSaleToll(state.burg);
  let remainingBudget = saleBudgetByBurg.get(state.burg.i!) ?? 0;
  // What the market's cash cannot buy it holds on consignment instead of the town losing it
  // (docs/plan/market-goods-settlement.md §2.2).
  const consign = getMarketSettings().craftSalePayment === "consignment";

  for (const goodIdStr in state.inventory) {
    const goodId = +goodIdStr;
    const units = state.inventory[goodId];
    if (units <= 0) continue;

    const good = Goods.get(goodId);
    if (!good || !isGoodEnabled(good)) {
      recordBurgShelf("burgShelfUnsold", goodId, units, state.market.i, state.burg.i);
      continue;
    }
    const exactUnits = hasPhysicalWoodRecipe(good.name) || hasPhysicalTextileRecipe(good.name);
    const deal = Markets.sell({
      burg: state.burg,
      good,
      units,
      taxRate,
      budget: remainingBudget,
      exactUnits
    });
    const consigned = consign
      ? Markets.consign({ burg: state.burg, good, units: units - (deal?.units ?? 0), exactUnits })
      : 0;
    if (consigned > 0) observeCraftMoney({ kind: "consigned", burgId: state.burg.i ?? 0, goodId, units: consigned });
    recordBurgShelf("burgShelfUnsold", goodId, units - (deal?.units ?? 0) - consigned, state.market.i, state.burg.i);
    if (!deal) continue;

    remainingBudget = rn(Math.max(0, remainingBudget - deal.units * deal.price), 2);

    const grossRevenue = deal.units * deal.price;
    const taxAmount = deal.tax ?? grossRevenue * taxRate;
    const revenue = grossRevenue - taxAmount;

    // Craft-domain manufactured goods split their after-tax MARGIN (not gross revenue) between
    // the domain guild's own treasury and the Burg's — private-industry vs. public-city wealth
    // (docs/plan/burg-treasury-equilibrium.md §3.1). Margin, not revenue, is what "value-added"
    // means: crediting gross revenue made a cheap-input/high-markup good (e.g. Paper off ~1-value
    // Hemp) the guild's best earner purely through sale volume, independent of how much profit it
    // actually turned. costBasis is this cycle's average local ingredient cost for the good,
    // captured alongside its price in initializeMarketPrices() (markets/priceInitialization.ts). Goods with
    // no guild domain (local-resource bonuses, unmapped goods) stay entirely burg.treasury, as before.
    const domain = state.burg.i ? getCraftDomainForGood(good.name) : null;
    let guildShare = 0;
    if (domain && revenue > 0) {
      const unitCost = state.market.goods[goodId]?.costBasis ?? 0;
      const margin = Math.max(0, revenue - unitCost * deal.units);
      guildShare = rn(margin * GUILD_PROFIT_SHARE, 2);
      GuildTreasury.creditGuildTreasury(state.burg.i!, domain, guildShare, "guild.profitShare");
      GuildTreasury.recordWorkshopMargin(state.burg.i!, domain, margin);
      phaseRevenue += revenue - guildShare;
    } else {
      phaseRevenue += revenue;
    }
    observeCraftMoney({
      kind: "sale",
      burgId: state.burg.i ?? 0,
      goodId,
      units: deal.units,
      revenue,
      guildShare
    });
    if (state.burg.i && isSmithingWorkshopProductGood(good.name)) {
      SmithingWorkshopAccounting.recordSale(state.burg.i, good.i, deal.units, revenue, guildShare);
    }
    state.records.push({ dealId: deal.i });
  }

  return phaseRevenue;
}
