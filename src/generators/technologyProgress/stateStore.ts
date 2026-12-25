import { simulationContext } from "@/context/simulationContext";
import {
  createEmptyTechnologySimulationState,
  type TechnologyProgress,
  type TechnologySimulationState
} from "../technologyTypes";

export function ensureTechnologyState(): TechnologySimulationState {
  if (!simulationContext.technology || typeof simulationContext.technology !== "object") {
    simulationContext.technology = createEmptyTechnologySimulationState();
  }
  const tech = simulationContext.technology;
  if (!Array.isArray(tech.progress)) tech.progress = [];
  if (tech.lastEvaluatedYear !== null && typeof tech.lastEvaluatedYear !== "number") {
    tech.lastEvaluatedYear = null;
  }
  return tech;
}

export function resetTechnologyProgress(): void {
  simulationContext.technology = createEmptyTechnologySimulationState();
}

/** Test helper: replace progress rows. */
export function setTechnologyProgressForTests(progress: TechnologyProgress[]): void {
  const tech = ensureTechnologyState();
  tech.progress = progress;
  tech.lastEvaluatedYear = null;
}
