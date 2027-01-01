import { getGoods, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { getTechnologyStage } from "@/generators/technologyProgress";
import { isTechnologyStageAtLeast } from "@/generators/technologyTypes";
import { getCraftEmploymentScale } from "@/simulation/craftSettings";
import { CELL_FOOD_PRESERVATION_LABOR_SHARE } from "../cellFoodRescue";
import { domainShare, laborPointsForLots } from "../craftDemandCalibration";
import { laborPeople, peopleToPoints } from "../craftScale";
import { getMarketPriceLevel } from "../currencySufficiency";
import { isMadeToOrder } from "../firearmSupply";
import {
  getMarketBuyerFactor,
  getRuralChandlerPeople,
  getRuralShoemakerPeople,
  isCountrysideGood
} from "../footwearDemand";
import { type Good, Goods } from "../goods-generator";
import {
  type CraftDomainEmploymentRecord,
  type CraftKnowledgeDomain,
  getCraftDomainForGood
} from "../guildKnowledgeTypes";
import { Markets } from "../markets-generator";
import {
  type ExpectedWorkerArgs,
  expectedDomainWorkerPoints,
  getOccupationalRowForGood
} from "../occupationalCalibration";
import { recordProductionDiagnostic } from "../productionDiagnostics";
import { getStrategicLaborAllocationWeight } from "../strategicProductionDemand";
import { HOUSEHOLD_GARMENT_NAMES, hasPhysicalTextileRecipe } from "../textileRecipeContracts";
import { getShoeMakingShare } from "../tradeServiceWork";
import { TransportAssetOrders } from "../transportAssetOrders";
import { SMITH_REPAIR_SHARE } from "./burgProductionState";
import { beginRankingPhase } from "./productionObservers";
import type { ProductionStages } from "./productionStages";
import type { BurgProductionState, CraftWorkerUsage, ProductionDecision, ProductionIndex } from "./productionTypes";
import { getYearlyWorksLots } from "./stockLimitedLots";

/**
 * Guaranteed labor share for goods with outstanding Metallurg/strategic-procurement demand
 * (state armories' Arms/Muskets/Harnesses/Artillery/Arrows/Bullets orders, Shipbuilding's
 * material orders) — see runWorkerLoop()'s "Phase 1b" for the starvation bug this fixes. Same
 * 15% share as CELL_FOOD_PRESERVATION_LABOR_SHARE, kept as its own constant because the two
 * carve-outs protect different things and are free to diverge later.
 */
export const STRATEGIC_PRIORITY_LABOR_SHARE = 0.15;

/**
 * Lots an attempt of the local stage plans at most. The plan only asks whether the good can be made and what is to be
 * prepared for it: it fails unless the shelves hold the inputs of all it plans, while executeManufacture() sizes the
 * batch to the shelves, the purse and the lots left. Planned whole, a town's glass waited for a full lot's potash
 * (docs/analytics/weaver-craft-cap-20261229.md §3).
 */
export const LOCAL_STAGE_PLAN_LOTS = 0.1;

/** Planning attempts the local stage gives one good in a cycle. */
export const LOCAL_STAGE_ATTEMPTS_PER_GOOD = 4;

/**
 * Returns how many of the Burg's population points were engaged manufacturing recipe-based
 * Goods this cycle (docs/plan/urban-employment-demand.md §3.7), both as a Burg-wide total (the
 * pre-existing `basicEmploymentDemand` signal) and broken down by craft-guild domain
 * (docs/plan/knowledge-guild-system.md §9 Phase 2).
 *
 * Two phases (2026-08-07, docs/plan/fauna-biome-realism.md §3 Phase M): perishable-preserving
 * goods and their direct craft ingredients (`index.priorityGoods` — Wine, Preserved food, Cheese,
 * Stockfish, Raisins, plus e.g. Barrels for Wine as of 2026-08-08, docs/temp/0807-alcoholic.md) get
 * first claim on this cycle's craft labour, ahead of the normal profit-ranked loop over every
 * productive Good. Root cause this fixes: `getDemandFocus()`/`getDemandEffect()` only ever boost
 * a Good that covers the single most-underserved demand category, and rural Grain alone routinely
 * saturates the "food" target — so food-only Goods (Cheese included) never receive a demand boost
 * and lose every ranked comparison to whichever non-food category currently has real shortage,
 * even when Milk/Grapes/Fish sit unprocessed in the market and would spoil. The ingredient half of
 * the set fixes the same problem one step down the chain: without it, a preservation good could win
 * this priority queue every cycle and still never produce anything, because a shared craft
 * ingredient like Barrels (also consumed by Beer/Liquor) never accumulates stock — it still has to
 * out-rank higher-margin luxury goods in Phase 2 on every cycle to get made at all. Both phases still
 * reuse `makeProductionDecision()`'s existing `projectedGain <= 0` guard (see there), so this
 * never forces a manufacturing loss — it only removes these goods from having to *out-rank*
 * unrelated categories to get a turn at all.
 */
export function runWorkerLoop(
  stages: ProductionStages,
  index: ProductionIndex,
  state: BurgProductionState
): CraftWorkerUsage {
  state.productionDiagnostics = { rows: [], steps: 0, maxSteps: Math.max(0, Math.ceil(state.population)) };
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  const burgId = state.burg.i;
  const reservedTransportWork = burgId
    ? TransportAssetOrders.consumePlannedWork(burgId, state.workforce)
    : { total: 0, byDomain: new Map<CraftKnowledgeDomain, number>() };
  let workersUsed = reservedTransportWork.total;
  // The village shoemakers' labour: farm people, not the town's workforce.
  let villageWorkersUsed = 0;
  const byDomain = new Map<CraftDomainEmploymentRecord["domain"], number>();
  // Key Decision 10 (docs/plan/craft-demand-calibration.md): transport-asset construction labor
  // still draws down the Burg's population-point production budget (reservedTransportWork.total,
  // above), but is no longer counted as guild-craft practitioner labor once applyCalibration is
  // on — carts/wagons/barges are excluded from CraftDomainEmploymentRecord entirely.
  if (!applyCalibration) {
    for (const [domain, workers] of reservedTransportWork.byDomain) byDomain.set(domain, workers);
  }

  // Goods that produced zero output this cycle (ingredient/treasury shortfall) are dropped from
  // candidate lists for the rest of this call so a single stuck good cannot be re-selected every
  // step (docs/plan/craft-demand-calibration.md §3.5). Only populated when applyCalibration is on.
  const skippedGoodIds = new Set<number>();

  // Cap iterations to ceil(population) so floating-point leftovers cannot spin. Steps stay counted
  // on all the Burg's people, not its workforce: a step is an attempt, and a small town whose
  // workforce is under one point still tries its preserving, ordered and ranked work.
  const maxSteps = Math.max(0, Math.ceil(state.population));
  let step = 0;
  // Under calibration an attempt that spent no labor skips its goal and gives its step back, so a
  // small town's few steps are left for the work it can do (port-freight-queue-and-warehouses.md
  // §10.23). At most once a good, so the give-back cannot spin either.
  let failedStepsLeft = index.productiveGoods.length;
  const giveBackFailedStep = (decision: ProductionDecision): void => {
    skipFailedGoal(state, decision, skippedGoodIds);
    if (failedStepsLeft <= 0) return;
    failedStepsLeft--;
    step--;
  };

  // Phase 1: preservation goods and their direct craft ingredients only. This protects the rare
  // case of fresh cargo already in a Burg's market, but is intentionally capped: food safety is a
  // bounded reserve target, not permission to move the entire urban workforce away from valuable
  // construction, military, or luxury work. Cell-local fresh harvests use cellFoodRescue instead.
  beginRankingPhase("priority", step);
  if (index.priorityGoods.length) {
    state.activeGoalGoodId = null;
    const priorityWorkCap = state.workforce * CELL_FOOD_PRESERVATION_LABOR_SHARE;
    let priorityWorkUsed = 0;
    for (; step < maxSteps && priorityWorkUsed < priorityWorkCap - 1e-9; step++) {
      const workersLeft = Math.min(state.workforce - workersUsed, priorityWorkCap - priorityWorkUsed);
      const workerFraction = Math.min(1, workersLeft);
      if (workerFraction <= 1e-9) break;

      const priorityCandidates = skippedGoodIds.size
        ? index.priorityGoods.filter(good => !skippedGoodIds.has(good.i))
        : index.priorityGoods;
      if (!priorityCandidates.length) break;

      const decision = stages.makeProductionDecision(
        index,
        state,
        state.demandTargets,
        state.demandCoverage,
        state.activeGoalGoodId,
        workersLeft,
        workerFraction,
        priorityCandidates
      );
      if (!decision) break; // No more affordable/available preserving work this cycle.
      state.activeGoalGoodId = decision.goalGoodId;

      const laborBudget =
        applyCalibration && state.remainingCalibratedLots.has(decision.action.good.i)
          ? getCalibratedLaborBudget(state, decision.action.good, workersLeft, populationRate)
          : workerFraction;
      const { yieldLots, laborUsed, undoneLots = 0 } = stages.executeManufacture(state, index, decision, laborBudget);
      const spent = applyCalibration ? laborUsed : workerFraction;
      settleCalibratedProduction(
        state,
        decision.action.good.i,
        yieldLots + undoneLots,
        laborUsed,
        applyCalibration,
        skippedGoodIds
      );
      workersUsed += spent;
      priorityWorkUsed += spent;
      if (applyCalibration && laborUsed <= 1e-9) giveBackFailedStep(decision);

      const domain = getCraftDomainForGood(decision.action.good.name);
      if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + spent);
    }
  }

  // Phase 1a, the local stage (docs/plan/urban-craft-staffing.md §6.2): before the orders and the
  // profit ranking, each guild good with a calibrated floor gets workshop labor up to the town's
  // own monthly need, bounded by the town's hands alone: the need already sets the labor, and a limit
  // from the urban table set the crafts of one row against each other (weaver-craft-cap-20261229.md).
  // Ranked by profit alone, a town's shoemakers and coopers lost every step to whatever paid best
  // (§2.2). A good whose materials or margin fail is left, its reason in the planning diagnostics.
  beginRankingPhase("local", step);
  if (applyCalibration) {
    const spend = (domain: CraftKnowledgeDomain | null, labor: number) => {
      workersUsed += labor;
      if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + labor);
    };

    // The towns' Charcoal comes first, so the smiths after it find their fuel in the market
    // (docs/plan/arms-stockpile.md §9.5 option S2). Charcoal has no guild row: burning it was the colliers'
    // work in the woods, outside the town crafts, so its labor counts for no guild domain.
    const localGoods: { good: Good; guildCraft: boolean }[] = [];
    const charcoal = index.productiveGoods.find(good => good.name === "Charcoal");
    if (charcoal) localGoods.push({ good: charcoal, guildCraft: false });
    // The glaziers come after the soap boilers: the towns' Potash is burned for the soap alone (floorFromSoapPotash).
    const glass = index.productiveGoods.filter(good => good.name === "Glass");
    for (const good of [...index.productiveGoods.filter(good => !glass.includes(good)), ...glass])
      if (getOccupationalRowForGood(good.name)) localGoods.push({ good, guildCraft: true });
    // The brickmakers' floor is what the builders lay (townBrickFloor.ts). They come last: the potters need the same
    // Clay for the households' ware.
    const brick = index.productiveGoods.find(good => good.name === "Brick");
    if (brick) localGoods.push({ good: brick, guildCraft: false });

    // One good's local attempts, up to `lotsLeft()` of the good itself. The stage spends none of
    // the Burg's steps: a step is a population point of work, and a town of 3,000 people with
    // three of them had no step left for its shoemakers after its first goods (2101: 391 of 400
    // towns hit the step limit). Its own bound is a few attempts a good, for an ingredient or two
    // before the good itself. With a `crew`, the good itself is made with the crew's labour, not
    // the town's (the village shoemakers); its ingredients are still the town's work. False when
    // an attempt found no materials or margin, or spent no labour.
    const runLocalAttempts = (
      good: Good,
      guildCraft: boolean,
      lotsLeft: () => number,
      crew?: { left: number }
    ): boolean => {
      const laborPerLot = laborPointsForLots(good.name, 1, populationRate);
      for (let attempt = 0; attempt < LOCAL_STAGE_ATTEMPTS_PER_GOOD; attempt++) {
        if (lotsLeft() <= 0.001) break;
        const townLeft = state.workforce - workersUsed;
        const workersLeft = crew ? crew.left : townLeft;
        if (workersLeft <= 1e-9) break;
        // The planner counts a textile in its real labor and any other good in lots.
        const planLots = Math.min(lotsLeft(), LOCAL_STAGE_PLAN_LOTS);
        const planSize = Math.min(workersLeft, hasPhysicalTextileRecipe(good.name) ? planLots * laborPerLot : planLots);

        const decision = stages.makeProductionDecision(
          index,
          state,
          state.demandTargets,
          state.demandCoverage,
          state.activeGoalGoodId,
          workersLeft,
          planSize,
          [good]
        );
        if (!decision) return false; // No materials or no margin this cycle.
        state.activeGoalGoodId = decision.goalGoodId;

        const actionGood = decision.action.good;
        const byCrew = crew != null && actionGood.i === good.i;
        let laborBudget = byCrew
          ? crew.left
          : state.remainingCalibratedLots.has(actionGood.i)
            ? getCalibratedLaborBudget(state, actionGood, townLeft, populationRate)
            : Math.min(1, townLeft);
        // The town's own need only; its orders are made in phase 1b and phase 2.
        if (actionGood.i === good.i) laborBudget = Math.min(laborBudget, lotsLeft() * laborPerLot);
        const { yieldLots, laborUsed, undoneLots = 0 } = stages.executeManufacture(state, index, decision, laborBudget);
        // A failure here is the town's purse or margin, not the State's: phase 1b's state-funded
        // orders and phase 2 still try the good, so it is not skipped for the rest of the cycle.
        const localSkips = new Set<number>();
        settleCalibratedProduction(state, actionGood.i, yieldLots + undoneLots, laborUsed, true, localSkips);
        if (byCrew) {
          crew.left -= laborUsed;
          villageWorkersUsed += laborUsed;
        } else if (guildCraft) spend(getCraftDomainForGood(actionGood.name), laborUsed);
        else workersUsed += laborUsed;
        // A good whose whole target, orders included, is made is done for the cycle.
        if ((state.remainingCalibratedLots.get(actionGood.i) ?? 1) <= 0.001) skippedGoodIds.add(actionGood.i);
        if (laborUsed <= 1e-9) return false;
        if (localSkips.has(good.i)) break;
      }
      return true;
    };

    const failedGoodIds = new Set<number>();
    for (const { good, guildCraft } of localGoods) {
      state.activeGoalGoodId = null;
      // The farm families' share of the market's shoes is the village shoemakers' work; the town's
      // shoemakers make the townsfolk's (docs/plan/labor-per-good.md §8 item 3).
      const villageLots = stages.getVillageShoemakerLots(state, good);
      if (!runLocalAttempts(good, guildCraft, () => getLocalCalibratedLots(state, good.i) - villageLots))
        failedGoodIds.add(good.i);
      if (villageLots > 0.001) {
        const start = getLocalCalibratedLots(state, good.i);
        const crew = { left: stages.getVillageShoemakerPoints(state, populationRate) };
        state.activeGoalGoodId = null;
        runLocalAttempts(
          good,
          guildCraft,
          () =>
            Math.min(
              villageLots - (start - getLocalCalibratedLots(state, good.i)),
              getLocalCalibratedLots(state, good.i)
            ),
          crew
        );
      }
    }

    // The sawyers cut the beams of the year's works (stockLimitedLots.ts). They follow the crafts that take the same Wood.
    const timber = index.productiveGoods.find(good => good.name === "Timber");
    const timberLots = timber ? getYearlyWorksLots(state, timber) : 0;
    if (timber && timberLots > 0.001) {
      const start = state.inventory[timber.i] || 0;
      state.activeGoalGoodId = null;
      runLocalAttempts(timber, true, () => timberLots - ((state.inventory[timber.i] || 0) - start));
    }

    // Repair (§3 decision 4): the smiths mend a share of the Tools the town could not forge. It
    // makes no Good; the townsfolk pay the smiths, who are townsfolk too, so no purse changes.
    const tools = index.productiveGoods.find(good => good.name === "Tools");
    if (tools && failedGoodIds.has(tools.i)) {
      const repairLabor = Math.min(
        getLocalCalibratedLots(state, tools.i) * laborPointsForLots(tools.name, 1, populationRate) * SMITH_REPAIR_SHARE,
        state.workforce - workersUsed
      );
      if (repairLabor > 1e-9) spend("metallurgy", repairLabor);
    }
  }

  // Phase 1b: goods with outstanding Metallurg/strategic-procurement demand (state armories'
  // Arms/Muskets/Harnesses/Artillery/Arrows/Bullets orders, Shipbuilding's material orders) get
  // their own guaranteed labor share too, split proportionally to each good's own outstanding
  // backlog. The allocation caps each backlog's weight before splitting this reserve, so an
  // oversized Tools queue cannot absorb the firearm goods' share. Each good is planned via a
  // single-candidate makeProductionDecision call — never
  // ranked against its siblings — which is the actual fix: Phase 2's single-winner-per-step
  // ranking always favors whichever tracked good has the best intrinsic profit margin (e.g.
  // Muskets, ~370% margin over its Iron/Charcoal/Wood cost) and starves every other one
  // completely (e.g. Bullets, ~100% margin) even when both are individually profitable and
  // materials are abundant. Confirmed via a direct production run: Bullets' normalizedGain
  // stayed positive but ~18x below Muskets', so Bullets never won a single Phase-2 iteration
  // across 3 simulated months. getStrategicDemandMultiplier()'s own boost caps at 4.5x, which
  // cannot close an 18x margin gap either — the fix has to stop pitting these goods against each
  // other for the same production slot, not just nudge the ranking further.
  beginRankingPhase("strategic", step);
  if (state.strategicDemandByGood.size) {
    const strategicGoods = index.productiveGoods.filter(good => state.strategicDemandByGood.has(good.i));
    const totalStrategicWeight = strategicGoods.reduce((total, good) => {
      const demand = state.strategicDemandByGood.get(good.i);
      return total + (demand ? getStrategicLaborAllocationWeight(demand) : 0);
    }, 0);
    if (strategicGoods.length && totalStrategicWeight > 0) {
      const strategicWorkCap = state.workforce * STRATEGIC_PRIORITY_LABOR_SHARE;
      let strategicWorkUsed = 0;

      for (const good of strategicGoods) {
        if (step >= maxSteps || strategicWorkUsed >= strategicWorkCap - 1e-9) break;
        if (skippedGoodIds.has(good.i)) continue;
        const demand = state.strategicDemandByGood.get(good.i);
        if (!demand) continue;
        const strategicWeight = getStrategicLaborAllocationWeight(demand);
        const share = Math.min(
          strategicWorkCap * (strategicWeight / totalStrategicWeight),
          strategicWorkCap - strategicWorkUsed
        );
        let shareUsed = 0;
        // The reserve makes the backlog, not the good's whole calibrated month: a supply market
        // whose orders were all but met made its full Arms floor here every month and heaped it up
        // (port-freight-queue-and-warehouses.md §10.31). Phase 2 may still make more for profit.
        let madeLots = 0;
        state.activeGoalGoodId = null;

        for (; step < maxSteps && shareUsed < share - 1e-9 && madeLots < demand.outstandingUnits - 1e-9; step++) {
          const workersLeft = Math.min(state.workforce - workersUsed, share - shareUsed);
          const workerFraction = Math.min(1, workersLeft);
          if (workerFraction <= 1e-9) break;

          const decision = stages.makeProductionDecision(
            index,
            state,
            state.demandTargets,
            state.demandCoverage,
            state.activeGoalGoodId,
            workersLeft,
            workerFraction,
            [good]
          );
          if (!decision) break; // Not profitable (or infeasible) this cycle — move to the next good.
          state.activeGoalGoodId = decision.goalGoodId;

          const laborBudget =
            applyCalibration && state.remainingCalibratedLots.has(decision.action.good.i)
              ? getCalibratedLaborBudget(state, decision.action.good, workersLeft, populationRate)
              : workerFraction;
          const {
            yieldLots,
            laborUsed,
            undoneLots = 0
          } = stages.executeManufacture(state, index, decision, laborBudget);
          const spent = applyCalibration ? laborUsed : workerFraction;
          settleCalibratedProduction(
            state,
            decision.action.good.i,
            yieldLots + undoneLots,
            laborUsed,
            applyCalibration,
            skippedGoodIds
          );
          workersUsed += spent;
          strategicWorkUsed += spent;
          shareUsed += spent;
          if (decision.action.good.i === good.i) madeLots += yieldLots;

          const domain = getCraftDomainForGood(decision.action.good.name);
          if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + spent);
          if ((applyCalibration && laborUsed <= 1e-9) || skippedGoodIds.has(good.i)) {
            // This good is stuck or done; move to the next. A break skips the loop's step++, so
            // only a batch that did work is counted.
            if (laborUsed > 1e-9) step++;
            break;
          }
        }
        if (madeLots >= demand.outstandingUnits - 1e-9) state.strategicDemandByGood.delete(good.i);
      }
    }
  }

  // Phase 2: the normal profit-ranked loop over every productive Good, for whatever labour
  // phases 1/1b didn't use. Fresh sticky/active-goal state so the earlier phases' picks don't
  // bias phase 2's full-candidate ranking.
  beginRankingPhase("profit", step);
  state.activeGoalGoodId = null;
  // Full good-ranking is O(productiveGoods); re-rank every few worker-units instead of
  // every unit. Output stays close when a burg's best craft is stable across a stretch.
  const reevalEvery = 4;
  let stickyDecision: ProductionDecision | null = null;
  for (; step < maxSteps; step++) {
    const workersLeft = state.workforce - workersUsed;
    const workerFraction = Math.min(1, workersLeft);
    if (workerFraction <= 1e-9) break;

    if (!stickyDecision || step % reevalEvery === 0) {
      const priceLevel = state.market ? getMarketPriceLevel(state.market) : 1;
      const phase2Candidates = index.productiveGoods.filter(good => {
        if (skippedGoodIds.has(good.i)) return false;
        // No order, no work: ranked, each of them would win a step only to make nothing.
        if (isMadeToOrder(good.name) && (state.remainingCalibratedLots.get(good.i) ?? 1) <= 0.001) return false;
        // Suppress overproduction of uncalibrated manufactured goods sitting in surplus at depressed
        // prices (priceRatio <= 0.5 and stock >= 2), where the 0.25 markup floor would otherwise
        // keep Phase 2 manufacturing them forever.
        if (state.market?.goods && !state.remainingCalibratedLots.has(good.i)) {
          const marketGood = state.market.goods[good.i];
          const stock = marketGood?.stock ?? 0;
          const base = good.value * priceLevel;
          const priceRatio = base > 0 && marketGood?.price ? marketGood.price / base : 1;
          if (priceRatio <= 0.5 && stock >= 2) return false;
        }
        return true;
      });
      stickyDecision = stages.makeProductionDecision(
        index,
        state,
        state.demandTargets,
        state.demandCoverage,
        state.activeGoalGoodId,
        workersLeft,
        workerFraction,
        phase2Candidates
      );
      if (!stickyDecision) break;
      state.activeGoalGoodId = stickyDecision.goalGoodId;
    }

    const chosenGood = stickyDecision.action.good;
    const laborBudget =
      applyCalibration && state.remainingCalibratedLots.has(chosenGood.i)
        ? getCalibratedLaborBudget(state, chosenGood, workersLeft, populationRate)
        : workerFraction;
    const {
      yieldLots,
      laborUsed,
      undoneLots = 0
    } = stages.executeManufacture(state, index, stickyDecision, laborBudget);
    const spent = applyCalibration ? laborUsed : workerFraction;
    settleCalibratedProduction(
      state,
      chosenGood.i,
      yieldLots + undoneLots,
      laborUsed,
      applyCalibration,
      skippedGoodIds
    );
    workersUsed += spent;
    if (applyCalibration && laborUsed <= 1e-9) giveBackFailedStep(stickyDecision);
    // A stuck good (zero output this attempt) must not keep winning the sticky slot — force a
    // fresh ranking next step so a different good gets a turn (docs/plan/craft-demand-calibration.md §3.5).
    if (skippedGoodIds.has(chosenGood.i)) stickyDecision = null;

    const domain = getCraftDomainForGood(chosenGood.name);
    if (domain) byDomain.set(domain, (byDomain.get(domain) ?? 0) + spent);
  }

  state.productionDiagnostics.steps = step;
  recordProductionDiagnostic(
    state.productionDiagnostics,
    "loop",
    null,
    step >= maxSteps ? ["stepLimit"] : workersUsed >= state.workforce - 1e-9 ? ["otherWork"] : []
  );
  return { total: workersUsed, byDomain, village: villageWorkersUsed };
}

/**
 * Labor budget (population points) offered to executeManufacture() for a good with a calibrated
 * monthly lot target (docs/plan/craft-demand-calibration.md §3.5). Bounded by whatever labor the
 * calling phase still has left, this good's remaining calibrated lots for the cycle (converted to
 * labor via its authored laborPointsPerLot), and — for guild-mapped goods — a domain-wide labor
 * cap so one good cannot absorb its whole domain's expected labor in a single batch. The cap is
 * the labor of the authored floor alone, so an order on top of the floor (cartwrights', the
 * State's) adds its own labor to it: capped at the floor, an order was cut into floor-sized
 * batches that spent the Burg's ceil(population) steps, leaving a small town's later goods and
 * phase 2 without a step (port-freight-queue-and-warehouses.md §10.23).
 */
export function getCalibratedLaborBudget(
  state: BurgProductionState,
  good: Good,
  workersLeft: number,
  populationRate: number
): number {
  const remainingLots = state.remainingCalibratedLots.get(good.i) ?? 0;
  const laborPerLot = Math.max(1e-9, laborPointsForLots(good.name, 1, populationRate));
  let cap = workersLeft;

  const domain = getCraftDomainForGood(good.name);
  if (domain) {
    const expected = expectedDomainWorkerPoints({ ...getExpectedWorkerArgs(state, populationRate), domain });
    const orderedLabor = (state.orderedCalibratedLots.get(good.i) ?? 0) * laborPerLot;
    cap = Math.min(cap, expected * domainShare(good.name, Boolean(state.burg.port)) + orderedLabor);
  }

  return Math.max(0, Math.min(cap, remainingLots * laborPerLot));
}

/** The Burg's inputs to the urban occupational table (occupationalCalibration.ts). */
export function getExpectedWorkerArgs(
  state: BurgProductionState,
  populationRate: number
): ExpectedWorkerArgs & { populationRate: number } {
  const stateId = state.burg.state || 0;
  const people = laborPeople(state.population, populationRate);
  const market = state.burg.market ? Markets.get(state.burg.market) : undefined;
  return {
    laborPeople: people,
    ruralChandlerPeople: getRuralChandlerPeople(people, market),
    populationRate,
    port: Boolean(state.burg.port),
    capital: Boolean(state.burg.capital),
    hasQuarry: false,
    period: getWorldContext().options.historicalPeriod,
    technologyAdopted: id => isTechnologyStageAtLeast(getTechnologyStage(id, stateId), "adopted"),
    employmentScale: getCraftEmploymentScale()
  };
}

/**
 * The farm families' share of a town's Boots lots this cycle, which the village shoemakers make
 * (docs/plan/labor-per-good.md §8 item 3). Zero for other goods and when only the towns buy.
 */
export function getVillageShoemakerLots(state: BurgProductionState, good: Good): number {
  if (good.name !== "Boots" || !isCountrysideGood(good.name)) return 0;
  const ruralShare = 1 - 1 / getMarketBuyerFactor(state.market);
  return Math.max(0, getLocalCalibratedLots(state, good.i) * ruralShare);
}

/** The village shoemakers' making counted in a town (`ruralShoemakersPerThousand`), less their shop time, in labour points. */
export function getVillageShoemakerPoints(state: BurgProductionState, populationRate: number): number {
  const people = getRuralShoemakerPeople(laborPeople(state.population, populationRate), state.market);
  return peopleToPoints(people * getShoeMakingShare(), populationRate);
}

/** A good's calibrated lots left this cycle for the town's own use, net of the orders on top of it. */
export function getLocalCalibratedLots(state: BurgProductionState, goodId: number): number {
  const remaining = state.remainingCalibratedLots.get(goodId) ?? 0;
  return Math.max(0, remaining - (state.orderedCalibratedLots.get(goodId) ?? 0));
}

/**
 * After an attempt that spent no labor, skips its goal as well as the good it tried to make (an
 * ingredient, when preparing): planning the goal again picks the same failing step. The goal is
 * no longer the active one either, which makeProductionDecision() plans even outside its
 * candidates.
 */
export function skipFailedGoal(
  state: BurgProductionState,
  decision: ProductionDecision,
  skippedGoodIds: Set<number>
): void {
  skippedGoodIds.add(decision.action.good.i);
  if (decision.goalGoodId !== null) skippedGoodIds.add(decision.goalGoodId);
  state.activeGoalGoodId = null;
}

/**
 * Decrements this cycle's remaining calibrated-lot target by what was actually produced, and
 * marks a good "skipped" for the rest of this runWorkerLoop() call when it produced nothing this
 * attempt (ingredient/treasury shortfall) — see the required test in
 * docs/plan/craft-demand-calibration.md §3.5: a good that plans positive lots but fails its
 * ingredient buy must not be re-selected every remaining step of the same cycle.
 */
export function settleCalibratedProduction(
  state: BurgProductionState,
  goodId: number,
  /** The lots made, and those hungry or cold hands left undone: neither is still to be made this month. */
  yieldLots: number,
  laborUsed: number,
  applyCalibration: boolean,
  skippedGoodIds: Set<number>
): void {
  if (!applyCalibration) return;
  const remaining = state.remainingCalibratedLots.get(goodId);
  const left = remaining == null ? null : Math.max(0, remaining - yieldLots);
  if (left != null) state.remainingCalibratedLots.set(goodId, left);
  // Both basic wardrobe products draw down the same household replacement ceiling.
  const good = Goods.get(goodId);
  if (good && HOUSEHOLD_GARMENT_NAMES.has(good.name) && yieldLots > 0) {
    for (const peer of getGoods()) {
      if (peer.i === goodId || !HOUSEHOLD_GARMENT_NAMES.has(peer.name)) continue;
      const peerRemaining = state.remainingCalibratedLots.get(peer.i);
      if (peerRemaining == null) continue;
      const peerLeft = Math.max(0, peerRemaining - yieldLots);
      state.remainingCalibratedLots.set(peer.i, peerLeft);
      if (peerLeft <= 0.001) skippedGoodIds.add(peer.i);
    }
  }
  // A good whose target is met is done too: another attempt only spends a step to make nothing
  // (executeManufacture() drops batches of 0.001 lot or less), which a small town cannot spare
  // (port-freight-queue-and-warehouses.md §10.23).
  if (laborUsed <= 1e-9 || (left != null && left <= 0.001)) skippedGoodIds.add(goodId);
}

/** `${burgId}:${domain}` key into craftDomainWorkersByKey / craftDomainEmploymentRecords. */
export function craftDomainKey(burgId: number, domain: CraftDomainEmploymentRecord["domain"]): string {
  return `${burgId}:${domain}`;
}

export function parseCraftDomainKey(key: string): [number, CraftDomainEmploymentRecord["domain"]] {
  const [burgIdStr, domain] = key.split(":");
  return [+burgIdStr, domain as CraftDomainEmploymentRecord["domain"]];
}
