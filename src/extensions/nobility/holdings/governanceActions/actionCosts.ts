/** What an action costs, and a holding's yearly rent. */

import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { nominal } from "@/extensions/economy/generators/moneyScale";
import { rn } from "@/extensions/hostUtils";
import { getWorldContext } from "@/extensions/nobility/nobilityContext";
import { getHolderGovernanceModifiers } from "../governance";
import type { NobleHolding } from "../types";
import { getHoldingCellIds, getHoldingShareOnCell } from "./holdingCells";
import { getHolderCharacter } from "./holdingSurroundings";
import { clamp } from "./numbers";

function estimateCellScale(cellId: number | undefined): number {
  if (cellId === undefined) return 1;
  const pop = Math.max(0, getWorldContext().pack.cells.pop?.[cellId] ?? 1);
  // Standard cell around pop=2..4 scales gently in [0.75, 2.5].
  return clamp(0.65 + pop * 0.15, 0.75, 2.5);
}

export function scaleActionCost(baseCost: number, holding: NobleHolding, targetCellId?: number): number {
  if (!(baseCost > 0)) return 0;
  const holder = getHolderCharacter(holding);
  const { projectCostMultiplier } = getHolderGovernanceModifiers(holder);
  const cellScale = estimateCellScale(targetCellId);
  const moneyScale = isEconomyContextReady() ? nominal(1) : 1;
  return rn(Math.max(1, baseCost * cellScale * projectCostMultiplier * moneyScale), 2);
}

export function estimateHoldingAnnualRent(holding: NobleHolding): number {
  const cellIds = getHoldingCellIds(holding);
  let popSum = 0;
  const { pack } = getWorldContext();
  for (const cellId of cellIds) {
    const bp = getHoldingShareOnCell(holding, cellId);
    popSum += Math.max(0, pack.cells.pop?.[cellId] ?? 0) * (bp / 10_000);
  }
  const moneyScale = isEconomyContextReady() ? nominal(1) : 1;
  return rn(Math.max(10 * moneyScale, popSum * 6 * moneyScale), 2);
}
