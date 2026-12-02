import {
  FRONTIER_INVESTMENTS,
  FRONTIER_STAGE,
  type FrontierDisaster,
  type FrontierProject,
  type FrontierProjectStatus,
  type FrontierStateGovernance,
  type SimulationContext
} from "../context/simulationContext";
import type { WorldContext } from "../context/worldContext";
import { setStateCash } from "../extensions/economy/generators/accounts";
import { getWorldMoneyScale } from "../utils/moneyScale";
import type { RNGService } from "../utils/probabilityUtils";
import { getCellPrecipitation, getCellWaterAccess, getWellCapacityBonus } from "./cellWaterAccess";
import { getCellSubsistenceCapacity } from "./subsistenceCapacity";

const INVESTMENT_COST = 6;

/** Pays public money to a State's own people; returns the amount placed. */
export type FrontierSpendingPayee = (stateId: number, amount: number) => number;
let spendingPayee: FrontierSpendingPayee | null = null;

/**
 * Lets the Economy extension receive what frontier works and settlement cost: wages for the
 * labourers, carters and garrison, and the grain and timber bought for the settlers
 * (docs/plan/money-supply-mint.md §4.2). Without a payee the money leaves the economy, as before.
 */
export function setFrontierSpendingPayee(payee: FrontierSpendingPayee | null): void {
  spendingPayee = payee;
}

/** Takes up to `amount` from the treasury and pays it to the State's people. Returns what was spent. */
export function spendFrontierTreasury(state: { i: number; treasury?: number }, amount: number): number {
  const before = state.treasury ?? 0;
  const after = setStateCash(state, Math.max(0, before - Math.max(0, amount)), "frontier.spend");
  const spent = Math.max(0, before - after);
  if (spent > 0) spendingPayee?.(state.i, spent);
  return spent;
}
const EMERGENCY_RELIEF_COST = 3;

export interface FrontierSupportAssessment {
  readonly canSupport: boolean;
  readonly upkeep: number;
  readonly food: number;
  readonly disaster?: FrontierDisaster;
  readonly recoveryCost: number;
  readonly failureReasons: readonly string[];
}

export function getFrontierGovernance(simulation: SimulationContext, stateId: number): FrontierStateGovernance {
  const existing = simulation.frontier.governanceByState[stateId];
  if (existing) return existing;
  const governance: FrontierStateGovernance = {
    policy: "balanced",
    investments: { granary: 0, well: 0, road: 0, fort: 0, sanitation: 0 },
    lastEvaluatedYear: null,
    reliefSpent: 0
  };
  simulation.frontier.governanceByState[stateId] = governance;
  return governance;
}

/**
 * Demographic modifiers provided by state sanitation infrastructure.
 * Reduces child mortality and boosts net natural growth rate.
 */
export function getSanitationDemographicMultipliers(sanitationLevel: number): {
  childMortalityMultiplier: number;
  growthRateMultiplier: number;
} {
  const level = Math.max(0, sanitationLevel);
  const childMortalityMultiplier = Math.max(0.6, 1 - level * 0.08);
  const growthRateMultiplier = Math.min(1.25, 1 + level * 0.05);
  return { childMortalityMultiplier, growthRateMultiplier };
}

/**
 * Applies a visible, annual public-works choice. The host owns the effects;
 * Nobility merely selects the policy and calls this helper when it is enabled.
 */
export function advanceFrontierGovernance(
  world: WorldContext,
  simulation: SimulationContext,
  rng: RNGService
): boolean {
  if (simulation.currentMonth !== 1 || simulation.currentDay !== 1) return false;
  let changed = false;
  const k = getWorldMoneyScale(world);
  for (const state of world.pack.states ?? []) {
    if (!state?.i || state.removed) continue;
    const governance = getFrontierGovernance(simulation, state.i);
    if (governance.lastEvaluatedYear === simulation.currentYear) continue;
    governance.lastEvaluatedYear = simulation.currentYear;
    governance.policy = choosePolicy(world, simulation, state.i);
    const investment = chooseInvestment(world, simulation, state.i, governance.policy, rng);
    if (investment) {
      const currentLevel = governance.investments[investment] ?? 0;
      const cost = k * Math.min(80, INVESTMENT_COST * (1 + currentLevel * 2));
      if ((state.treasury ?? 0) >= cost + 12 * k) {
        spendFrontierTreasury(state, cost);
        governance.investments[investment]++;
      }
    }
    // Wealthy states can fund an additional public works project if treasury is high
    if ((state.treasury ?? 0) >= 150 * k) {
      const secondInvestment = chooseInvestment(world, simulation, state.i, governance.policy, rng);
      if (secondInvestment) {
        const secondLevel = governance.investments[secondInvestment] ?? 0;
        const secondCost = k * Math.min(80, INVESTMENT_COST * (1 + secondLevel * 2));
        if ((state.treasury ?? 0) >= secondCost + 50 * k) {
          spendFrontierTreasury(state, secondCost);
          governance.investments[secondInvestment]++;
        }
      }
    }
    changed = true;
  }
  return changed;
}

export function assessFrontierSupport(
  world: WorldContext,
  simulation: SimulationContext,
  project: FrontierProject,
  priorBudget: number,
  rng: RNGService
): FrontierSupportAssessment {
  const { cells, states } = world.pack;
  const state = states[project.stateId];
  const governance = getFrontierGovernance(simulation, project.stateId);
  const population = cells.pop[project.cellId] ?? 0;
  const water = getCellWaterAccess(cells, project.cellId, getCellPrecipitation(world, project.cellId));
  const capacity = getCellSubsistenceCapacity(cells, project.cellId);
  const supportCapacity = capacity * (1 + getWellCapacityBonus(water, governance.investments.well));
  const danger = cells.danger[project.cellId] ?? 0;
  const disaster = rollDisaster(cells, project.cellId, population, capacity, danger, governance, rng, water.canDigWell);
  const k = getWorldMoneyScale(world);
  const recoveryCost = disaster
    ? k * Math.max(1, EMERGENCY_RELIEF_COST - mitigationFor(disaster, governance, water.canDigWell))
    : 0;
  const baseUpkeep = project.origin === "seaborne" ? 2 : 1;
  const upkeep = k * Math.max(0, baseUpkeep - Math.min(baseUpkeep, governance.investments.road));
  const food = Math.max(0, 1 - Math.min(1, governance.investments.granary));
  const failureReasons: string[] = [];

  if (!state || state.removed) failureReasons.push("The sponsoring state no longer exists");
  // Judge the calendar-boundary reserve, not the post-economy cash remaining
  // after same-tick taxes and department upkeep.
  if (priorBudget < 12 * k + upkeep + recoveryCost)
    failureReasons.push("The state lacks its protected frontier reserve");
  if (supportCapacity < population * 1.2) failureReasons.push("Local food capacity is too low for the settlement");
  if (danger > 150 + governance.investments.fort * 12)
    failureReasons.push("Local danger exceeds the fort and patrol cover");
  if (disaster && recoveryCost > 0 && priorBudget < 12 * k + upkeep + recoveryCost) {
    failureReasons.push(`${formatDisaster(disaster)} recovery cannot be funded`);
  }

  return { canSupport: failureReasons.length === 0, upkeep, food, disaster, recoveryCost, failureReasons };
}

export function statusForProject(
  project: FrontierProject,
  assessment: FrontierSupportAssessment | null,
  year: number
): FrontierProjectStatus {
  if (!assessment) {
    return project.lastStatus ?? { year, outcome: "paused", failureReasons: [], recoveryCost: 0 };
  }
  return {
    year,
    outcome: assessment.canSupport ? "maintained" : "paused",
    failureReasons: assessment.failureReasons,
    disaster: assessment.disaster,
    recoveryCost: assessment.recoveryCost
  };
}

export function formatDisaster(disaster: FrontierDisaster): string {
  return { drought: "Drought", flood: "Flood", epidemic: "Epidemic", bandits: "Bandit raids" }[disaster];
}

function choosePolicy(
  world: WorldContext,
  simulation: SimulationContext,
  stateId: number
): FrontierStateGovernance["policy"] {
  const projects = Object.values(simulation.frontier.projects).filter(project => project.stateId === stateId);
  const hasRecoveryNeed = projects.some(
    project => project.lastStatus?.failureReasons.length || project.lastStatus?.disaster
  );
  if (hasRecoveryNeed) return "recovery";
  const hasOutpost = projects.some(project => project.stage === FRONTIER_STAGE.outpost);
  if (hasOutpost) return "defense";
  const state = world.pack.states[stateId];
  return (state?.treasury ?? 0) >= 30 * getWorldMoneyScale(world) ? "expansion" : "balanced";
}

function chooseInvestment(
  world: WorldContext,
  simulation: SimulationContext,
  stateId: number,
  policy: FrontierStateGovernance["policy"],
  rng: RNGService
): (typeof FRONTIER_INVESTMENTS)[number] | null {
  const projects = Object.values(simulation.frontier.projects).filter(project => project.stateId === stateId);
  if (!projects.length && policy !== "expansion") return null;
  const governance = getFrontierGovernance(simulation, stateId);
  const firstProject = projects[0];
  const cells = world.pack.cells;
  if (firstProject) {
    const cellId = firstProject.cellId;
    if ((cells.danger[cellId] ?? 0) > 100) return "fort";
    if ((cells.fl?.[cellId] ?? 0) >= 100) return "road";
    if ((cells.s[cellId] ?? 0) < 30) return "well";
    if ((cells.pop[cellId] ?? 0) > getCellSubsistenceCapacity(cells, cellId) * 0.8) return "sanitation";
  }
  const candidates = FRONTIER_INVESTMENTS.filter(
    key => governance.investments[key] === Math.min(...FRONTIER_INVESTMENTS.map(k => governance.investments[k]))
  );
  return candidates[Math.floor(rng.rand() * candidates.length)] ?? null;
}

function rollDisaster(
  cells: WorldContext["pack"]["cells"],
  cellId: number,
  population: number,
  capacity: number,
  danger: number,
  governance: FrontierStateGovernance,
  rng: RNGService,
  canDigWell = false
): FrontierDisaster | undefined {
  const wellLevel = governance.investments.well + (canDigWell ? 1 : 0);
  const risks: Array<{ disaster: FrontierDisaster; risk: number }> = [
    { disaster: "drought", risk: ((cells.s[cellId] ?? 0) < 30 ? 0.12 : 0.025) - wellLevel * 0.02 },
    { disaster: "flood", risk: ((cells.fl?.[cellId] ?? 0) >= 100 ? 0.12 : 0.015) - governance.investments.road * 0.01 },
    {
      disaster: "epidemic",
      risk: (population > capacity * 0.8 ? 0.1 : 0.015) - governance.investments.sanitation * 0.02
    },
    { disaster: "bandits", risk: Math.max(0, danger - governance.investments.fort * 18) / 1500 }
  ];
  const totalRisk = risks.reduce((sum, item) => sum + Math.max(0, item.risk), 0);
  const roll = rng.rand();
  if (roll >= totalRisk) return undefined;
  let cursor = 0;
  for (const item of risks) {
    cursor += Math.max(0, item.risk);
    if (roll < cursor) return item.disaster;
  }
  return undefined;
}

function mitigationFor(disaster: FrontierDisaster, governance: FrontierStateGovernance, canDigWell = false): number {
  const wellLevel = governance.investments.well + (canDigWell ? 1 : 0);
  switch (disaster) {
    case "drought":
      return wellLevel + governance.investments.granary;
    case "flood":
      return governance.investments.road;
    case "epidemic":
      return governance.investments.sanitation + wellLevel;
    case "bandits":
      return governance.investments.fort;
  }
}
