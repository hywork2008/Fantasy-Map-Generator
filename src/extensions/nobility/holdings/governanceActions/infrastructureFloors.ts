/** Lasting floors that finished works set under the economy's yearly decay. */

import {
  getFieldDrainage,
  getFloodProtection,
  getIrrigationConveyanceEfficiency,
  getIrrigationDevelopment,
  isEconomyContextReady,
  setFieldDrainage,
  setFloodProtection,
  setIrrigationConveyanceEfficiency,
  setIrrigationDevelopment
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import {
  getHoldingGovernance,
  getHoldingsLedger,
  getWorldContext,
  hasNobilityContext
} from "@/extensions/nobility/nobilityContext";
import type { HoldingCellInfrastructureFloor, NobleHoldingGovernanceState } from "../governanceTypes";
import { clamp, round3 } from "./numbers";

export function recordCellFloor(
  gov: NobleHoldingGovernanceState,
  cellId: number,
  patch: Partial<HoldingCellInfrastructureFloor>
): NobleHoldingGovernanceState {
  const key = String(cellId);
  const prevFloors = gov.cellInfrastructureFloors ?? {};
  const prev = prevFloors[key] ?? {};
  const next: HoldingCellInfrastructureFloor = { ...prev };
  if (patch.floodProtection !== undefined) {
    next.floodProtection = round3(Math.max(prev.floodProtection ?? 0, clamp(patch.floodProtection, 0, 0.85)));
  }
  if (patch.irrigationDevelopment !== undefined) {
    next.irrigationDevelopment = round3(
      Math.max(prev.irrigationDevelopment ?? 0, clamp(patch.irrigationDevelopment, 0, 1))
    );
  }
  if (patch.irrigationConveyanceEfficiency !== undefined) {
    next.irrigationConveyanceEfficiency = round3(
      Math.max(prev.irrigationConveyanceEfficiency ?? 0, clamp(patch.irrigationConveyanceEfficiency, 0, 1))
    );
  }
  if (patch.fieldDrainage !== undefined) {
    next.fieldDrainage = round3(Math.max(prev.fieldDrainage ?? 0, clamp(patch.fieldDrainage, 0, 1)));
  }
  return {
    ...gov,
    cellInfrastructureFloors: {
      ...prevFloors,
      [key]: next
    }
  };
}

export function recordBurgSanitationFloor(
  gov: NobleHoldingGovernanceState,
  burgId: number,
  floor: number
): NobleHoldingGovernanceState {
  const key = String(burgId);
  const prevFloors = gov.burgSanitationFloors ?? {};
  const nextFloor = round3(Math.max(prevFloors[key] ?? 0, clamp(floor, 0, 100)));
  return {
    ...gov,
    burgSanitationFloors: {
      ...prevFloors,
      [key]: nextFloor
    }
  };
}

/** Lifts one economy column to the recorded floors; writes it back only when a cell rose. */
function raiseColumn(
  floors: ReadonlyMap<number, number>,
  cellCount: number,
  read: () => Float32Array,
  write: (next: Float32Array) => void
): boolean {
  if (!floors.size) return false;
  const current = read();
  const next = current.length === cellCount ? current.slice() : new Float32Array(cellCount);
  let changed = false;
  for (const [cellId, floor] of floors) {
    if ((next[cellId] ?? 0) < floor) {
      next[cellId] = floor;
      changed = true;
    }
  }
  if (changed) write(next);
  return changed;
}

/**
 * Re-applies persistent cell infrastructure floors across all active holdings using max()
 * composition so annual AgTech EWMA decay does not wipe out lord investments and overlapping
 * investments never stack past physical caps (§4 Economy contract #1).
 */
export function applyHoldingInfrastructureFloors(): boolean {
  if (!hasNobilityContext() || !isEconomyContextReady()) return false;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  const cellCount = getWorldContext().pack.cells?.i?.length ?? 0;
  if (!cellCount) return false;

  const maxFlood = new Map<number, number>();
  const maxIrr = new Map<number, number>();
  const maxConv = new Map<number, number>();
  const maxDrain = new Map<number, number>();

  for (const holding of holdings) {
    const gov = getHoldingGovernance(holding.id);
    if (!gov?.cellInfrastructureFloors) continue;
    for (const [cellKey, floor] of Object.entries(gov.cellInfrastructureFloors)) {
      const cellId = Number(cellKey);
      if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount) continue;
      if (floor.floodProtection !== undefined) {
        maxFlood.set(cellId, Math.max(maxFlood.get(cellId) ?? 0, floor.floodProtection));
      }
      if (floor.irrigationDevelopment !== undefined) {
        maxIrr.set(cellId, Math.max(maxIrr.get(cellId) ?? 0, floor.irrigationDevelopment));
      }
      if (floor.irrigationConveyanceEfficiency !== undefined) {
        maxConv.set(cellId, Math.max(maxConv.get(cellId) ?? 0, floor.irrigationConveyanceEfficiency));
      }
      if (floor.fieldDrainage !== undefined) {
        maxDrain.set(cellId, Math.max(maxDrain.get(cellId) ?? 0, floor.fieldDrainage));
      }
    }
  }

  // Every column is raised, whatever the ones before it did.
  const raised = [
    raiseColumn(maxFlood, cellCount, getFloodProtection, setFloodProtection),
    raiseColumn(maxIrr, cellCount, getIrrigationDevelopment, setIrrigationDevelopment),
    raiseColumn(maxConv, cellCount, getIrrigationConveyanceEfficiency, setIrrigationConveyanceEfficiency),
    raiseColumn(maxDrain, cellCount, getFieldDrainage, setFieldDrainage)
  ];
  return raised.includes(true);
}

/**
 * Re-applies persistent per-burg sanitation floors using max() composition right after UrbanWater.settleAnnual().
 */
export function applyHoldingSanitationFloors(): boolean {
  if (!hasNobilityContext()) return false;
  const holdings = getHoldingsLedger().filter(h => h.retiredYear === undefined && h.holderKind !== "crown");
  if (!holdings.length) return false;

  const maxSanitation = new Map<number, number>();
  for (const holding of holdings) {
    const gov = getHoldingGovernance(holding.id);
    if (!gov?.burgSanitationFloors) continue;
    for (const [burgKey, floor] of Object.entries(gov.burgSanitationFloors)) {
      const burgId = Number(burgKey);
      if (!Number.isInteger(burgId) || burgId <= 0) continue;
      maxSanitation.set(burgId, Math.max(maxSanitation.get(burgId) ?? 0, floor));
    }
  }
  if (!maxSanitation.size) return false;

  const burgs = getWorldContext().pack.burgs ?? [];
  let changed = false;
  for (const [burgId, floor] of maxSanitation) {
    const burg = burgs[burgId] as Burg | undefined;
    if (!burg?.i || burg.removed) continue;
    if ((burg.sanitation ?? 0) < floor) {
      burg.sanitation = floor;
      changed = true;
    }
  }
  return changed;
}
