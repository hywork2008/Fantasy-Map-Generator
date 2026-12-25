/** The cell and the town that an action works on. */

import {
  getFieldDrainage,
  getFloodProtection,
  getIrrigationDevelopment,
  isEconomyContextReady
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { getHoldingGovernance, getWorldContext } from "@/extensions/nobility/nobilityContext";
import type { GovernanceActionId } from "../governanceTypes";
import type { NobleHolding } from "../types";
import { getHoldingCellIds } from "./holdingCells";
import { getLiveBurgsForHolding } from "./holdingSurroundings";

/** Infrastructure caps reached by completed projects (see projects.ts). */
export const FLOOD_PROTECTION_CAP = 0.85;
export const DEVELOPMENT_CAP = 1;

export function pickTargetCell(
  holding: NobleHolding,
  actionId: GovernanceActionId,
  preferredCellId?: number
): number | undefined {
  const cellIds = getHoldingCellIds(holding);
  if (!cellIds.length) return undefined;
  if (preferredCellId !== undefined && cellIds.includes(preferredCellId)) return preferredCellId;
  const { pack } = getWorldContext();
  const cells = pack.cells;
  const headroom = getCellHeadroom(holding, actionId);
  if (headroom) {
    // Most room left first, then the most populous cell: repeat investments spread over the holding
    // instead of piling onto its first cell.
    const ranked = cellIds
      .filter(c => actionId !== "build_levee" || (cells.fl?.[c] ?? 0) > 0 || (cells.r?.[c] ?? 0) > 0)
      .map(c => ({ c, room: headroom(c) }))
      .filter(e => e.room > 1e-6)
      .sort((a, b) => b.room - a.room || (cells.pop?.[b.c] ?? 0) - (cells.pop?.[a.c] ?? 0) || a.c - b.c);
    if (ranked[0]) return ranked[0].c;
    if (actionId === "build_levee") {
      return cellIds.find(c => (cells.fl?.[c] ?? 0) > 0 || (cells.r?.[c] ?? 0) > 0) ?? cellIds[0];
    }
    return cellIds[0];
  }
  if (actionId === "chartered_assart" || actionId === "forced_reclamation") {
    const minForest = actionId === "chartered_assart" ? 0.25 : 0.2;
    const forested = cellIds
      .filter(c => (cells.forestStock?.[c] ?? cells.forestCover?.[c] ?? 0) >= minForest)
      .sort(
        (a, b) =>
          (cells.forestStock?.[b] ?? cells.forestCover?.[b] ?? 0) -
            (cells.forestStock?.[a] ?? cells.forestCover?.[a] ?? 0) || a - b
      );
    return forested[0] ?? cellIds[0];
  }
  if (actionId === "urban_sanitation_roads" || actionId === "grant_market_charter") {
    const burg = getLiveBurgsForHolding(holding)[0];
    return burg?.cell ?? cellIds[0];
  }
  return cellIds[0];
}

/**
 * Room left on a cell for a cell-improving action, or null when the action does not improve cells.
 * Reads the holding's recorded floors and the live economy column, like projects.ts.
 */
export function getCellHeadroom(
  holding: NobleHolding,
  actionId: GovernanceActionId
): ((cellId: number) => number) | null {
  const floors = getHoldingGovernance(holding.id)?.cellInfrastructureFloors;
  const ready = isEconomyContextReady();
  const floor = (cellId: number) => floors?.[String(cellId)];
  switch (actionId) {
    case "build_levee": {
      const live = ready ? getFloodProtection() : undefined;
      return c => FLOOD_PROTECTION_CAP - Math.max(floor(c)?.floodProtection ?? 0, live?.[c] ?? 0);
    }
    case "build_irrigation": {
      const live = ready ? getIrrigationDevelopment() : undefined;
      return c => DEVELOPMENT_CAP - Math.max(floor(c)?.irrigationDevelopment ?? 0, live?.[c] ?? 0);
    }
    case "dig_drainage": {
      const live = ready ? getFieldDrainage() : undefined;
      return c => DEVELOPMENT_CAP - Math.max(floor(c)?.fieldDrainage ?? 0, live?.[c] ?? 0);
    }
    default:
      return null;
  }
}

export function pickTargetBurg(holding: NobleHolding, preferredBurgId?: number): Burg | undefined {
  const burgs = getLiveBurgsForHolding(holding);
  if (!burgs.length) return undefined;
  if (preferredBurgId !== undefined) {
    const match = burgs.find(b => b.i === preferredBurgId);
    if (match) return match;
  }
  return burgs[0];
}
