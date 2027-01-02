/** What the parts of a production cycle hand to each other. */

import type { Burg } from "@/extensions/hostTypes";
import type { ConstructionOperation } from "../constructionEmployment";
import type { DemandCategory, Good } from "../goods-generator";
import type { CraftDomainEmploymentRecord, CraftKnowledgeDomain } from "../guildKnowledgeTypes";
import type { Market } from "../marketTypes";
import type { ProductionCycleDiagnostic } from "../productionDiagnostics";
import type { Ingredient, ProductionCandidate, ProductionRecord } from "../productionRecordTypes";
import type { DrinkContainer, ReturnableDrink } from "../returnableContainers";
import type { SmithingProductProgram } from "../smithingProductProgram";
import type { LaborMarket } from "../strategicLaborMarkets";
import type { StrategicProductionDemand } from "../strategicProductionDemand";

export type DrinkContainerUse = {
  drink: ReturnableDrink;
  container: DrinkContainer;
  goodId: number;
  /** Container units a recipe lot buys: the trip's loss. */
  replacementPerLot: number;
  /** Container units one filled lot takes. */
  setPerLot: number;
};

export type PlannedAction = {
  good: Good;
  ingredients: Ingredient[];
  byproducts: Ingredient[];
  maxYield: number;
  /** Estimated market cost per unit yielded, used to cap actualYield by the Burg's treasury at execution time. */
  ingredientCostPerUnit: number;
  /** Direct master supervision for the initial forged-goods vertical slice. */
  smithingProgram: SmithingProductProgram | null;
};

export type Recipe = { good: Good; ingredients: Ingredient[]; byproducts: Ingredient[]; requiredTechnology?: string };

export type ProductionIndex = {
  goods: Good[];
  demandCoverageByGood: number[][];
  demandGoodsByCategory: DemandGoodCandidate[][];
  /** buildDemandTargetScale: the part of each category's per-head target the category purchases fill. */
  demandTargetScale: number[];
  recipesByOutput: Recipe[][];
  productiveGoods: Good[];
  /**
   * Food-tagged productiveGoods whose recipe consumes at least one `freshFood`-tagged ingredient
   * (Fish/Game/Milk/Shellfish/Grapes) — Wine, Preserved food, Cheese, Stockfish, Raisins as of
   * 2026-08-07 (docs/plan/fauna-biome-realism.md §3 Phase M) — plus, as of 2026-08-08
   * (docs/temp/0807-alcoholic.md), any other productiveGood that is a *hard* dependency of one of
   * those: an ingredient appearing in *every* recipe alternative of that preservation good, not merely
   * some of them (e.g. Barrels, the only recipe Wine has). A good used in only some alternatives
   * (Cheese's Rennet/Ash/Vinegar/Salt coagulant choices) is deliberately excluded — Cheese was designed
   * so no single one of those bottlenecks it, and giving one first-claim priority anyway let it win
   * every Phase-1 ranking step against Cheese itself with nothing capping its output to what Cheese
   * actually consumes (see buildProductionIndex()'s inline correction note for the observed effect).
   * Given first claim on craft labour in runWorkerLoop() ahead of the normal profit-ranked loop — see
   * that function's doc-comment for why.
   */
  priorityGoods: Good[];
  minWorkersByGood: number[];
};

export type ProductionCycle = {
  index: ProductionIndex;
  craftObservationsByBurg: Map<
    number,
    {
      priorTotal: number;
      observedTotal: number;
      priorByDomain: Map<CraftKnowledgeDomain, number>;
      observedByDomain: Map<CraftKnowledgeDomain, number>;
    }
  >;
  sortedBurgs: Burg[];
  strategicLaborMarketById: ReadonlyMap<number, LaborMarket>;
  constructionOperationByBurg: ReadonlyMap<number, ConstructionOperation>;
  /** Smoothed craft/manufacturing worker figure per Burg (docs/plan/urban-employment-demand.md §3.7), mutated in place as each Burg is produced and persisted once the cycle finishes. */
  craftWorkersByBurg: Map<number, number>;
  /** Same as craftWorkersByBurg, but keyed by `craftDomainKey(burgId, domain)` (docs/plan/knowledge-guild-system.md §9 Phase 2). */
  craftDomainWorkersByKey: Map<string, number>;
  /** Market cash reserved for each Burg's own sales before production order begins. */
  saleBudgetByBurg: ReadonlyMap<number, number>;
  /** Population points each Burg gives to its basic industries (craftWorkforce.ts). */
  basicWorkersByBurg: ReadonlyMap<number, number>;
  /** Current-cycle salt crews already charged against the same craft workforce. */
  saltWorkersByBurg: ReadonlyMap<number, number>;
  /** A child's work as a share of an adult's in this map's historical period. */
  childLabourEquivalent: number;
};

export type CraftWorkerUsage = {
  total: number;
  byDomain: Map<CraftDomainEmploymentRecord["domain"], number>;
  /** The village shoemakers' labour points, outside the town's workforce. */
  village: number;
};

export type IncrementalProductionOptions = {
  isCancelled?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
  frameBudgetMs?: number;
  /**
   * Skips global trade matching and caravan spawning for this cycle (Markets.runGlobalTrade /
   * Caravans.spawnFromDeals — the data the Trade layer/animation draws from). Used only by the
   * initial "Preparing economy" Map Ready task when the user has opted to defer trade-route
   * generation until requested; the "economy.production.settle" / regenerate commands never set
   * this, so Advance Time and manual regeneration always compute trade normally.
   */
  skipGlobalTrade?: boolean;
};

export type BurgProductionState = {
  burg: Burg;
  market: Market;
  /** All the Burg's people, children and elders too: what its households buy and its trades number. */
  population: number;
  /**
   * Population points its workshops can employ: adults, and children at their period's share,
   * less its basic industries (craftWorkforce.ts, docs/plan/child-labour-history.md §5).
   */
  workforce: number;
  /**
   * The part of their usual work the craftsmen manage this month (getTownWorkCapacity, bodyReserve.ts), and by good id
   * the lots they would have made and did not. The work stays undone for the month: materials and orders left over by a
   * hungry weaver are not taken up by the town's idle, who do not know the trade.
   */
  workCapacity?: number;
  undoneLots?: Map<number, number>;
  demandTargets: number[];
  inventory: number[];
  demandCoverage: number[];
  records: ProductionRecord[];
  ingredientCosts: number;
  productionDiagnostics?: ProductionCycleDiagnostic;
  activeGoalGoodId: number | null;
  /** Resolved once per Burg so production candidate ranking does not repeatedly scan characters. */
  smithingProgramByGood: ReadonlyMap<string, SmithingProductProgram>;
  /** Phase 1b drops a good once this cycle's work has covered its backlog. */
  strategicDemandByGood: Map<number, StrategicProductionDemand>;
  strategicLaborMarket: LaborMarket | undefined;
  /**
   * This cycle's remaining calibrated monthly lot target, by goodId, for every good with a
   * demand calibration row (craftDemandCalibration.ts). Empty when applyCalibration is off.
   * A good absent from this map has no calibrated cap — runWorkerLoop() falls back to its
   * pre-PR-3 behavior for it (docs/plan/craft-demand-calibration.md §3.5).
   */
  remainingCalibratedLots: Map<number, number>;
  /** The part of remainingCalibratedLots' seed that is ordered work on top of the authored floor. */
  orderedCalibratedLots: ReadonlyMap<number, number>;
  /** Observation only (setBurgProductionEndObserver): good id → [floor lots before the reserve, reserve factor]. */
  calibratedTargetTrace?: ReadonlyMap<number, readonly [number, number]>;
};

export type DemandEffect = { multiplier: number; category: DemandCategory | null };

export type DemandFocus = { category: DemandCategory; categoryIndex: number; shortage: number };

export type DemandGoodCandidate = { good: Good; goodId: number; coverageWeight: number };

export type ProductionDecision = {
  action: PlannedAction;
  candidates: ProductionCandidate[];
  goalGoodId: number | null;
  laborProductivity: number;
};

export type GoalActionPlan = {
  goalGoodId: number;
  workersNeeded: number;
  marketCost: number;
  projectedGain: number;
  normalizedGain: number;
  action: PlannedAction;
  candidate: ProductionCandidate;
};
