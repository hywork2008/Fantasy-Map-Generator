import type { LegacyMutationOutcome } from "./commit";

/** Delta-based compatibility command for the current synchronous simulation engine. */
export interface AdvanceSimulationRequest {
  readonly deltaYears: number;
  readonly deltaMonths: number;
  readonly deltaDays: number;
}

export interface AdvanceSimulationCommand {
  readonly type: "simulation.advance";
  readonly payload: AdvanceSimulationRequest;
}

export type SimulationAdvanceHandler = (request: AdvanceSimulationRequest) => LegacyMutationOutcome<void>;

/** Result of one successful canonical calendar-day step. */
export interface SimulationStepResult {
  readonly tickCount: number;
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Optional stride for one `simulation.stepDay` dispatch. Absent means exactly one day. */
export interface StepDayRequest {
  /** Calendar days this single step covers. Must be a positive integer; defaults to 1. */
  readonly days: number;
}

/**
 * Target simulation step command (unite-data-and-map §6). It advances exactly one calendar day
 * from the live clock unless a `days` stride is supplied — Advance Time's history mode steps a
 * whole month at a time so a decades-long run costs 12 ticks a year rather than 365
 * (docs/plan/advance-time-history-mode.md §4).
 */
export interface StepDayCommand {
  readonly type: "simulation.stepDay";
  readonly payload?: StepDayRequest;
}

export type SimulationStepDayHandler = (request?: StepDayRequest) => LegacyMutationOutcome<SimulationStepResult>;
