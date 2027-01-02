import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn, TIME } from "@/extensions/hostUtils";
import type { ConstructionOperation } from "./constructionEmployment";
import type { Good } from "./goods-generator";
import type { CraftKnowledgeDomain } from "./guildKnowledgeTypes";
import type { Market } from "./marketTypes";
import { produceForBurg, recordCarcassAndBreadWork, recordServiceEmployment } from "./production/burgProduction";
import { createBurgProductionState } from "./production/burgProductionState";
import { fillBurgsDemand } from "./production/householdPurchases";
import { executeManufacture } from "./production/manufacture";
import { newProductionCycleContext, PRODUCTION_CYCLE_STEPS } from "./production/productionCycle";
import { buildProductionIndex } from "./production/productionIndex";
import {
  buildImmediateManufactureCandidate,
  makeProductionDecision,
  planGoodAction
} from "./production/productionPlanning";
import { getBurgProduction } from "./production/productionRecords";
import type { ProductionStages } from "./production/productionStages";
import type {
  BurgProductionState,
  DemandEffect,
  GoalActionPlan,
  IncrementalProductionOptions,
  PlannedAction,
  ProductionCycle,
  ProductionDecision,
  ProductionIndex,
  Recipe
} from "./production/productionTypes";
import { getVillageShoemakerLots, getVillageShoemakerPoints } from "./production/workerLoop";
import type { ProductionConstraint } from "./productionDiagnostics";
import type { ProductionCandidate } from "./productionRecordTypes";
import { runSettlementSteps, runSettlementStepsIncrementally } from "./settlementSteps";
import type { SlaughterResult } from "./slaughter";
import type { LaborMarket } from "./strategicLaborMarkets";
import { withTextileDemandCycleCache } from "./textileDemand";
// Registers the towns' Charcoal floor from the forged goods' recipes (docs/plan/arms-stockpile.md §9.5 option S2).
import "./forgeCharcoalFloor";
// Registers the brick the towns' builders lay as the brickmakers' floor.
import "./townBrickFloor";

export class ProductionModule implements ProductionStages {
  /** Burg population points per market, counted once a production cycle. */
  private urbanPopulationByMarket: Map<number, number> | null = null;

  /** "market:good" → this cycle's household-drink container floor (§12 item 20). */
  readonly householdContainerLots = new Map<string, number>();

  private get worldContext() {
    return getWorldContext();
  }

  produce(): void {
    withTextileDemandCycleCache(() => {
      TIME && console.time("generateProduction");
      try {
        runSettlementSteps(PRODUCTION_CYCLE_STEPS, newProductionCycleContext(this));
      } finally {
        TIME && console.timeEnd("generateProduction");
      }
    });
  }

  /**
   * The same production cycle as produce() — the same PRODUCTION_CYCLE_STEPS — but releases the main thread
   * between burg batches and through global trade and caravan spawning, so a newly generated map remains
   * interactive while economy data is prepared. Logs each step's wall time. The textile demand cache that
   * produce() holds for the whole cycle is held for each synchronous step and each burg batch only.
   */
  async produceIncrementally({
    isCancelled = () => false,
    onProgress = () => undefined,
    frameBudgetMs = 8,
    skipGlobalTrade = false
  }: IncrementalProductionOptions = {}): Promise<boolean> {
    TIME && console.time("generateProduction");
    try {
      return await runSettlementStepsIncrementally(
        PRODUCTION_CYCLE_STEPS,
        newProductionCycleContext(this, {
          trace: true,
          isCancelled,
          onProgress,
          frameBudgetMs,
          skipGlobalTrade,
          aroundSyncStep: withTextileDemandCycleCache
        })
      );
    } finally {
      TIME && console.timeEnd("generateProduction");
    }
  }

  /** Clears the per-cycle caches (the first of PRODUCTION_CYCLE_STEPS). */
  resetCycleCaches(): void {
    this.urbanPopulationByMarket = null;
    this.householdContainerLots.clear();
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  produceForBurg(burg: Burg, cycle: ProductionCycle): void {
    produceForBurg(this, burg, cycle);
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  recordServiceEmployment(cycle: ProductionCycle, burgId: number, domain: CraftKnowledgeDomain, points: number): void {
    recordServiceEmployment(cycle, burgId, domain, points);
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  recordCarcassAndBreadWork(cycle: ProductionCycle, slaughter: SlaughterResult): void {
    recordCarcassAndBreadWork(this, cycle, slaughter);
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  fillBurgsDemand(sortedBurgs: Burg[], index: ProductionIndex): void {
    fillBurgsDemand(sortedBurgs, index);
  }

  /** @internal A step of PRODUCTION_CYCLE_STEPS. */
  buildProductionIndex(goods: Good[]): ProductionIndex {
    return buildProductionIndex(goods);
  }

  createBurgProductionState(
    burg: Burg,
    market: Market,
    index: ProductionIndex,
    strategicLaborMarket: LaborMarket | undefined,
    constructionOperation: ConstructionOperation | undefined,
    workforce: number
  ): BurgProductionState {
    return createBurgProductionState(this, burg, market, index, strategicLaborMarket, constructionOperation, workforce);
  }

  getUrbanPopulationOfMarket(marketId: number): number {
    if (!this.urbanPopulationByMarket) {
      this.urbanPopulationByMarket = new Map();
      for (const burg of this.worldContext.pack.burgs) {
        if (!burg?.i || burg.removed || !burg.market) continue;
        const total = this.urbanPopulationByMarket.get(burg.market) ?? 0;
        this.urbanPopulationByMarket.set(burg.market, total + rn(burg.population || 0, 2));
      }
    }
    return this.urbanPopulationByMarket.get(marketId) ?? 0;
  }

  getVillageShoemakerLots(state: BurgProductionState, good: Good): number {
    return getVillageShoemakerLots(state, good);
  }

  getVillageShoemakerPoints(state: BurgProductionState, populationRate: number): number {
    return getVillageShoemakerPoints(state, populationRate);
  }

  executeManufacture(
    state: BurgProductionState,
    index: ProductionIndex,
    decision: ProductionDecision,
    laborBudget: number
  ): { yieldLots: number; laborUsed: number; undoneLots?: number } {
    return executeManufacture(state, index, decision, laborBudget);
  }

  buildImmediateManufactureCandidate(
    state: BurgProductionState,
    recipe: Recipe,
    demandEffect: DemandEffect,
    units: number,
    goalGoodId?: number,
    constraints?: Set<ProductionConstraint>
  ): { action: PlannedAction; candidate: ProductionCandidate } | null {
    return buildImmediateManufactureCandidate(state, recipe, demandEffect, units, goalGoodId, constraints);
  }

  planGoodAction(
    index: ProductionIndex,
    state: BurgProductionState,
    good: Good,
    targetUnits: number,
    stepUnits: number,
    workersLeft: number,
    demandEffect: DemandEffect,
    path?: boolean[],
    constraints?: Set<ProductionConstraint>
  ): GoalActionPlan | null {
    return planGoodAction(
      this,
      index,
      state,
      good,
      targetUnits,
      stepUnits,
      workersLeft,
      demandEffect,
      path,
      constraints
    );
  }

  makeProductionDecision(
    index: ProductionIndex,
    state: BurgProductionState,
    demandTargets: number[],
    demandCoverage: number[],
    activeGoalGoodId: number | null,
    workersLeft: number,
    fraction: number,
    candidateGoods?: Good[]
  ): ProductionDecision | null {
    return makeProductionDecision(
      this,
      index,
      state,
      demandTargets,
      demandCoverage,
      activeGoalGoodId,
      workersLeft,
      fraction,
      candidateGoods
    );
  }

  getBurgProduction(burg: Burg): Record<number, number> {
    return getBurgProduction(burg);
  }
}

export const Production = new ProductionModule();
