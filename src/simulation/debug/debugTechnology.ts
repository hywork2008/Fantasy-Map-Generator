/**
 * Technology debug commands (docs/plan/simulation-debug-commands.md §5.1). A stage can be set
 * up or down, but the prerequisite rule of the annual evaluator (every prerequisite of a node
 * above `locked` is `adopted` or more) always holds afterwards (§3.2): raising pulls the
 * prerequisites up to `adopted`, lowering below `adopted` locks every node built on it.
 */

import { simulationContext } from "../../context/simulationContext";
import { worldContext } from "../../context/worldContext";
import { getActiveTechnologyDefinitions } from "../../generators/technologyDefinitions";
import { currentTechnologyWorldGates, getTechnologyState } from "../../generators/technologyProgress";
import {
  isTechnologyStageAtLeast,
  progressKey,
  TECHNOLOGY_STAGES,
  type TechnologyDefinition,
  type TechnologyProgress,
  type TechnologyStage,
  technologyStageRank
} from "../../generators/technologyTypes";

export interface TechnologyStageChange {
  stateId: number;
  technologyId: string;
  from: TechnologyStage;
  to: TechnologyStage;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function debugPayload(payload: unknown, command: string): Record<string, unknown> {
  if (!isRecord(payload)) throw new Error(`${command} needs an object payload`);
  return payload;
}

/** A live political state (not Neutrals, not removed). */
export function checkedStateId(value: unknown): number {
  const state = Number.isInteger(value) ? worldContext.pack?.states?.[value as number] : undefined;
  if (!state || !(value as number) || state.removed) throw new Error(`No live state ${String(value)}`);
  return value as number;
}

export function checkedShare(value: unknown, name: string): number {
  if (typeof value !== "number" || !(value >= 0 && value <= 1)) throw new Error(`${name} must be a number 0..1`);
  return value;
}

function checkedYear(value: unknown): number {
  if (value === undefined) return simulationContext.currentYear;
  if (!Number.isInteger(value)) throw new Error("year must be a whole number");
  return value as number;
}

function checkedStage(value: unknown): TechnologyStage {
  if (!TECHNOLOGY_STAGES.includes(value as TechnologyStage))
    throw new Error(`stage must be one of ${TECHNOLOGY_STAGES.join(", ")}`);
  return value as TechnologyStage;
}

/** The technology graph of this world's settings, state-scoped nodes only. */
function activeGraph(): ReadonlyMap<string, TechnologyDefinition> {
  return new Map(
    getActiveTechnologyDefinitions(currentTechnologyWorldGates())
      .filter(def => def.scope === "state")
      .map(def => [def.id, def])
  );
}

function checkedTechnology(value: unknown, graph: ReadonlyMap<string, TechnologyDefinition>): TechnologyDefinition {
  const def = typeof value === "string" ? graph.get(value) : undefined;
  if (!def) throw new Error(`No technology ${String(value)} in this world's technology graph`);
  return def;
}

/** Rows of one state, created (locked) where missing; new rows replace the progress array once. */
class StateRows {
  private readonly byKey: Map<string, TechnologyProgress>;
  private readonly added: TechnologyProgress[] = [];

  constructor(readonly stateId: number) {
    this.byKey = new Map(
      getTechnologyState().progress.map(row => [progressKey(row.technologyId, row.scope, row.ownerId), row])
    );
  }

  stageOf(technologyId: string): TechnologyStage {
    return this.byKey.get(progressKey(technologyId, "state", this.stateId))?.stage ?? "locked";
  }

  row(technologyId: string): TechnologyProgress {
    const key = progressKey(technologyId, "state", this.stateId);
    let row = this.byKey.get(key);
    if (!row) {
      row = { technologyId, scope: "state", ownerId: this.stateId, stage: "locked", diffusion: 0 };
      this.byKey.set(key, row);
      this.added.push(row);
    }
    return row;
  }

  existing(technologyId: string): TechnologyProgress | undefined {
    return this.byKey.get(progressKey(technologyId, "state", this.stateId));
  }

  commit(): void {
    if (!this.added.length) return;
    const tech = getTechnologyState();
    // The stage index is cached by array identity; a new array rebuilds it.
    tech.progress = [...tech.progress, ...this.added];
  }
}

/**
 * Writes one row's stage. Raising fills the year of the new stage (and any missing earlier
 * one); lowering clears the later years and `supersededYear` (§5.1). Diffusion is 1 at
 * `diffused` and starts again at 0 on entering `adopted` or anything below it.
 */
function writeStage(row: TechnologyProgress, stage: TechnologyStage, year: number): boolean {
  const from = row.stage;
  if (from === stage) return false;
  const rank = technologyStageRank(stage);
  const yearFields = [
    ["discoveredYear", 1],
    ["demonstratedYear", 2],
    ["adoptedYear", 3]
  ] as const;
  for (const [field, fieldRank] of yearFields) {
    if (rank < fieldRank) delete row[field];
    else if (fieldRank === Math.min(rank, 3) || row[field] === undefined) row[field] = year;
  }
  if (rank < technologyStageRank(from)) delete row.supersededYear;
  if (stage === "locked") delete row.abandonment;
  row.diffusion = stage === "diffused" ? 1 : 0;
  row.stage = stage;
  return true;
}

/**
 * Sets one state's stage of one technology with the §3.2 cascade. Returns every row whose stage
 * changed, the requested one first.
 */
function setStateStage(
  rows: StateRows,
  def: TechnologyDefinition,
  stage: TechnologyStage,
  year: number,
  graph: ReadonlyMap<string, TechnologyDefinition>
): TechnologyStageChange[] {
  const changes: TechnologyStageChange[] = [];
  const set = (technologyId: string, to: TechnologyStage) => {
    const row = rows.row(technologyId);
    const from = row.stage;
    if (writeStage(row, to, year)) changes.push({ stateId: rows.stateId, technologyId, from, to });
  };

  set(def.id, stage);

  if (stage !== "locked") {
    // Every prerequisite, and theirs, at least adopted.
    const seen = new Set<string>();
    const raise = (node: TechnologyDefinition) => {
      for (const id of node.prerequisites) {
        if (seen.has(id)) continue;
        seen.add(id);
        const prerequisite = graph.get(id);
        if (!prerequisite) throw new Error(`Prerequisite ${id} of ${node.id} is not in this world's technology graph`);
        raise(prerequisite);
        if (!isTechnologyStageAtLeast(rows.stageOf(id), "adopted")) set(id, "adopted");
      }
    };
    raise(def);
  }

  if (!isTechnologyStageAtLeast(stage, "adopted")) {
    // Every node built on this one, and on those, back to locked.
    const lowered = [def.id];
    while (lowered.length) {
      const id = lowered.pop()!;
      for (const dependent of graph.values()) {
        if (!dependent.prerequisites.includes(id) || rows.stageOf(dependent.id) === "locked") continue;
        set(dependent.id, "locked");
        lowered.push(dependent.id);
      }
    }
  }

  // A successor lowered below its minimum: the replacement never happened in this world (§5.1).
  const changed = new Set(changes.map(change => change.technologyId));
  for (const node of graph.values()) {
    if (!node.supersededBy?.some(gate => changed.has(gate.id))) continue;
    const row = rows.existing(node.id);
    if (row?.supersededYear === undefined) continue;
    if (node.supersededBy.some(gate => isTechnologyStageAtLeast(rows.stageOf(gate.id), gate.minimum))) continue;
    delete row.supersededYear;
    delete row.abandonment;
  }
  return changes;
}

function liveStateIds(): number[] {
  return (worldContext.pack?.states ?? []).filter(state => state?.i && !state.removed).map(state => state.i as number);
}

/** `debug.technology.setStage`. */
export function debugSetTechnologyStage(payload: unknown) {
  const input = debugPayload(payload, "debug.technology.setStage");
  const stateId = checkedStateId(input.stateId);
  const graph = activeGraph();
  const def = checkedTechnology(input.technologyId, graph);
  const stage = checkedStage(input.stage);
  const year = checkedYear(input.year);
  const rows = new StateRows(stateId);
  const changes = setStateStage(rows, def, stage, year, graph);
  rows.commit();
  return { changed: changes.length > 0, result: { id: stateId, technologyId: def.id, stage, changes } };
}

/** `debug.technology.setWorld`: the same stage in every live state. */
export function debugSetWorldTechnologyStage(payload: unknown) {
  const input = debugPayload(payload, "debug.technology.setWorld");
  const graph = activeGraph();
  const def = checkedTechnology(input.technologyId, graph);
  const stage = checkedStage(input.stage);
  const year = checkedYear(input.year);
  const changes: TechnologyStageChange[] = [];
  for (const stateId of liveStateIds()) {
    const rows = new StateRows(stateId);
    changes.push(...setStateStage(rows, def, stage, year, graph));
    rows.commit();
  }
  return { changed: changes.length > 0, result: { id: def.id, stage, changes } };
}

/**
 * `debug.technology.setDiffusion`: adopted or diffused nodes only. The stage follows the
 * evaluator's rule (diffusion 1 is `diffused`, below 1 is `adopted`); no cascade is needed.
 */
export function debugSetTechnologyDiffusion(payload: unknown) {
  const input = debugPayload(payload, "debug.technology.setDiffusion");
  const stateId = checkedStateId(input.stateId);
  const def = checkedTechnology(input.technologyId, activeGraph());
  const diffusion = checkedShare(input.diffusion, "diffusion");
  const row = new StateRows(stateId).existing(def.id);
  if (!row || !isTechnologyStageAtLeast(row.stage, "adopted"))
    throw new Error(`${def.id} is not adopted in state ${stateId}; set its stage first`);
  const stage: TechnologyStage = diffusion >= 1 ? "diffused" : "adopted";
  const changed = row.diffusion !== diffusion || row.stage !== stage;
  row.diffusion = diffusion;
  row.stage = stage;
  return { changed, result: { id: stateId, technologyId: def.id, stage, diffusion } };
}

/** `debug.technology.setAbandonment`: erroneous / wrongButUseful nodes above locked only. */
export function debugSetTechnologyAbandonment(payload: unknown) {
  const input = debugPayload(payload, "debug.technology.setAbandonment");
  const stateId = checkedStateId(input.stateId);
  const def = checkedTechnology(input.technologyId, activeGraph());
  const abandonment = checkedShare(input.abandonment, "abandonment");
  if (def.validity !== "erroneous" && def.validity !== "wrongButUseful")
    throw new Error(`${def.id} is not erroneous knowledge`);
  const row = new StateRows(stateId).existing(def.id);
  if (!row || row.stage === "locked") throw new Error(`${def.id} is locked in state ${stateId}`);
  const changed = (row.abandonment ?? 0) !== abandonment;
  row.abandonment = abandonment;
  return { changed, result: { id: stateId, technologyId: def.id, abandonment } };
}
