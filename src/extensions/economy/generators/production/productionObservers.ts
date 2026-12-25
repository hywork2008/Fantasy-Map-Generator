/** Read-only measurement seams of the production cycle, for audits. */

import type { OccupationalPool } from "../occupationalCalibration";
import type { ProductionConstraint, ProductionCycleDiagnostic } from "../productionDiagnostics";

/** A manufacture's lots after each cap (executeManufacture), for observation; `materials` is NaN where not checked. */
export interface ManufactureCapEvent {
  burgId: number;
  marketId: number;
  goodId: number;
  /** Lots the labour offered makes. */
  labour: number;
  /** Lots the action allows (the calibrated target left, the recipe's yield). */
  target: number;
  /** Lots the town's purse pays at the planned cost; infinite with no cost. */
  funds: number;
  /** Lots the market's inputs allow, before the fresh cost check. */
  materials: number;
  /** Lots made (0 when it failed). */
  made: number;
  /** Labour points a lot took (NaN when it failed before the labour was known). */
  laborPerLot: number;
  reason: ProductionConstraint | null;
}

export let manufactureCapObserver: ((event: ManufactureCapEvent) => void) | null = null;

/** A town's month of production at its end, for observation. */
export interface BurgProductionEndEvent {
  burgId: number;
  marketId: number;
  /** Craft workforce and the points used, in labour points. */
  workforce: number;
  used: number;
  /** Craft credit the town drew before production (drawCraftCredit). */
  creditDrawn: number;
  /** The town's treasury when production began, after the credit. */
  treasuryAtStart: number;
  /** The town's treasury after the month's production. */
  treasury: number;
  /** Calibrated lots still unmade, by good id. Read only. */
  remainingCalibratedLots: ReadonlyMap<number, number>;
  /** The calibrated lots the month began with, by good id: [lots, the authored floor before the reserve, reserve factor, ordered lots]. */
  calibratedTargets: ReadonlyMap<number, readonly [number, number, number, number]>;
  /** The urban table's expected craft workers (population points), by pool; guild crafts only. */
  expectedByPool: ReadonlyMap<OccupationalPool, number>;
  /** The village shoemakers' labour points (farm people, outside `workforce` and `used`). */
  villageShoemakerUsed: number;
  /** The month's planning and execution diagnostics. Read only. */
  diagnostics: ProductionCycleDiagnostic | undefined;
}

export let burgProductionEndObserver: ((event: BurgProductionEndEvent) => void) | null = null;

/** Observation only (docs/analytics): sees each town's month of production at its end. */
export function setBurgProductionEndObserver(observer: ((event: BurgProductionEndEvent) => void) | null): void {
  burgProductionEndObserver = observer;
}

/** Observation only (docs/analytics): sees each manufacture's caps. */
export function setManufactureCapObserver(observer: ((event: ManufactureCapEvent) => void) | null): void {
  manufactureCapObserver = observer;
}

/** One feasible goal of a ranking step, as the ranking saw it (measurement only). */
export interface RankedGoal {
  goodId: number;
  /** Projected gain of the step less its market cost. */
  projectedGain: number;
  /** The ranking key: gain per output lot for physical textiles, per worker point otherwise. */
  normalizedGain: number;
  workersNeeded: number;
  marketCost: number;
}

export type ProductionRankingObserver = (step: {
  burgId: number;
  phase: RankingPhase;
  /** The Burg's steps already spent when this phase began. */
  phaseStartStep: number;
  workersLeft: number;
  goals: RankedGoal[];
  chosen: number | null;
}) => void;

export let rankingObserver: ProductionRankingObserver | null = null;

/** The worker-loop phase now ranking, for the observer only. */
export let rankingPhase: RankingPhase = "profit";

export let rankingPhaseStartStep = 0;

/** Notes the phase the worker loop ranks in, and the steps spent before it. */
export function beginRankingPhase(phase: RankingPhase, step: number): void {
  rankingPhase = phase;
  rankingPhaseStartStep = step;
}

export type RankingPhase = "priority" | "local" | "strategic" | "profit";

/** Read-only measurement seam for audits; never set by the simulation itself. */
export function setProductionRankingObserver(observer: ProductionRankingObserver | null): void {
  rankingObserver = observer;
}
