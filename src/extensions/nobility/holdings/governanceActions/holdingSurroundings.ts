/** The holder, state, markets and towns of a holding. */

import type { Character } from "@/extensions/characters/characterTypes";
import { getMarketCellColumn, getMarkets, isEconomyContextReady } from "@/extensions/economy/economyContext";
import type { Market } from "@/extensions/economy/generators/marketTypes";
import type { Burg } from "@/extensions/hostTypes";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import { findLivingCharacter } from "../characterLookup";
import type { DisasterStageLike } from "../governanceTypes";
import type { NobleHolding } from "../types";
import { getHoldingCellIds } from "./holdingCells";
import { clamp } from "./numbers";

export function getHolderCharacter(holding: NobleHolding): Character | undefined {
  return findLivingCharacter(holding.holderCharacterId);
}

export function getDisasterStageForHolding(holding: NobleHolding): DisasterStageLike {
  const state = getWorldContext().pack.states?.[holding.stateId];
  return ((state as { droughtStage?: DisasterStageLike } | undefined)?.droughtStage ?? "calm") as DisasterStageLike;
}

export function findMarketForCell(cellId: number): Market | undefined {
  if (!isEconomyContextReady()) return undefined;
  const column = getMarketCellColumn();
  const marketId = column[cellId];
  if (!marketId) return undefined;
  return getMarkets().find(m => m.i === marketId);
}

export function findPrimaryMarketForHolding(holding: NobleHolding): Market | undefined {
  if (!isEconomyContextReady()) return undefined;
  for (const burgId of holding.burgIds) {
    const burg = getWorldContext().pack.burgs?.[burgId] as Burg | undefined;
    if (burg?.i && !burg.removed && burg.market) {
      const market = getMarkets().find(m => m.i === burg.market);
      if (market) return market;
    }
  }
  for (const cellId of getHoldingCellIds(holding)) {
    const market = findMarketForCell(cellId);
    if (market) return market;
  }
  return undefined;
}

export function getLiveBurgsForHolding(holding: NobleHolding): Burg[] {
  const { pack } = getWorldContext();
  const burgs: Burg[] = [];
  for (const burgId of holding.burgIds) {
    const burg = pack.burgs?.[burgId] as Burg | undefined;
    if (burg?.i && !burg.removed) burgs.push(burg);
  }
  return burgs;
}

/** Moves the public security of every town of the holding, up to `max`; a town without a value counts as 50. */
export function changeBurgSecurity(holding: NobleHolding, delta: number, max: number): void {
  for (const burg of getLiveBurgsForHolding(holding)) {
    const sec =
      typeof (burg as { security?: number }).security === "number" ? (burg as { security?: number }).security! : 50;
    (burg as { security?: number }).security = clamp(sec + delta, 0, max);
  }
}
