import type { Burg } from "@/extensions/hostTypes";
import type { ConstructionOperation } from "../constructionEmployment";
import type { Good } from "../goods-generator";
import type { Market } from "../marketTypes";
import type { ProductionConstraint } from "../productionDiagnostics";
import type { ProductionCandidate } from "../productionRecordTypes";
import type { LaborMarket } from "../strategicLaborMarkets";
import type {
  BurgProductionState,
  DemandEffect,
  GoalActionPlan,
  PlannedAction,
  ProductionDecision,
  ProductionIndex,
  Recipe
} from "./productionTypes";

/**
 * The stages of a town's production that call each other through the module running the cycle, so that an audit or a
 * test can replace one of them on it (scripts/observeLinenProduction.mts).
 */
export interface ProductionStages {
  /** "market:good" → this cycle's household-drink container floor (§12 item 20). */
  readonly householdContainerLots: Map<string, number>;
  executeManufacture(
    state: BurgProductionState,
    index: ProductionIndex,
    decision: ProductionDecision,
    laborBudget: number
  ): { yieldLots: number; laborUsed: number; undoneLots?: number };
  makeProductionDecision(
    index: ProductionIndex,
    state: BurgProductionState,
    demandTargets: number[],
    demandCoverage: number[],
    activeGoalGoodId: number | null,
    workersLeft: number,
    fraction: number,
    candidateGoods?: Good[]
  ): ProductionDecision | null;
  buildImmediateManufactureCandidate(
    state: BurgProductionState,
    recipe: Recipe,
    demandEffect: DemandEffect,
    units: number,
    goalGoodId?: number,
    constraints?: Set<ProductionConstraint>
  ): { action: PlannedAction; candidate: ProductionCandidate } | null;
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
  ): GoalActionPlan | null;
  createBurgProductionState(
    burg: Burg,
    market: Market,
    index: ProductionIndex,
    strategicLaborMarket: LaborMarket | undefined,
    constructionOperation: ConstructionOperation | undefined,
    workforce: number
  ): BurgProductionState;
  getUrbanPopulationOfMarket(marketId: number): number;
  getVillageShoemakerLots(state: BurgProductionState, good: Good): number;
  getVillageShoemakerPoints(state: BurgProductionState, populationRate: number): number;
}
