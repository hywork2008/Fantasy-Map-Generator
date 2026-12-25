import type { WorldContext } from "@/context/worldContext";
import type { LegacyMutationOutcome } from "./commit";

/** Cell ownership columns that are edited as a single atomic command. */
export type CellAssignmentField = "state" | "province" | "culture" | "religion";

export interface CellAssignment {
  readonly cellId: number;
  readonly entityId: number;
}

export interface AssignCellsRequest {
  readonly field: CellAssignmentField;
  /**
   * A brush may visit one cell more than once. The final entry for a cell wins,
   * so callers can pass their collected edits without a separate de-dup pass.
   */
  readonly assignments: readonly CellAssignment[];
}

export interface AssignCellsCommand {
  readonly type: "cells.assign";
  readonly payload: AssignCellsRequest;
}

export function assignCells(
  world: WorldContext,
  request: AssignCellsRequest
): LegacyMutationOutcome<{ changedCellIds: readonly number[] }> {
  const cells = world.pack.cells;
  const column = cells[request.field];
  if (!column || typeof column.length !== "number") {
    throw new Error(`cells.assign could not find the ${request.field} column`);
  }

  const finalAssignments = new Map<number, number>();
  for (const { cellId, entityId } of request.assignments) {
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= column.length) {
      throw new Error(`cells.assign received invalid cell ${cellId}`);
    }
    assertAssignmentTarget(world, request.field, entityId);
    if (request.field === "province" && entityId !== 0) {
      const province = world.pack.provinces[entityId];
      if (cells.state[cellId] !== province.state) {
        throw new Error(`cells.assign cannot assign cell ${cellId} to a province from another state`);
      }
    }
    finalAssignments.set(cellId, entityId);
  }

  const changedCellIds: number[] = [];
  let burgChanged = false;
  for (const [cellId, entityId] of finalAssignments) {
    if (column[cellId] === entityId) continue;
    column[cellId] = entityId;
    changedCellIds.push(cellId);

    // A burg inherits its cell's state and culture in the legacy data model.
    // Keeping that invariant in the command avoids a post-commit controller write.
    const burgId = cells.burg[cellId];
    if (!burgId) continue;
    const burg = world.pack.burgs[burgId];
    if (!burg) continue;
    if (request.field === "state" && burg.state !== entityId) {
      burg.state = entityId;
      burgChanged = true;
    }
    if (request.field === "culture" && burg.culture !== entityId) {
      burg.culture = entityId;
      burgChanged = true;
    }
  }

  return {
    result: { changedCellIds },
    topics: changedCellIds.length ? ["map.politics", ...(burgChanged ? (["map.settlements"] as const) : [])] : []
  };
}

function assertAssignmentTarget(world: WorldContext, field: CellAssignmentField, entityId: number): void {
  if (!Number.isInteger(entityId) || entityId < 0) {
    throw new Error(`cells.assign received invalid ${field} id ${entityId}`);
  }
  if (entityId === 0) return;

  const entities =
    field === "state"
      ? world.pack.states
      : field === "province"
        ? world.pack.provinces
        : field === "culture"
          ? world.pack.cultures
          : world.pack.religions;
  const entity = entities[entityId];
  if (!entity || entity.removed) {
    throw new Error(`cells.assign could not find active ${field} ${entityId}`);
  }
}
