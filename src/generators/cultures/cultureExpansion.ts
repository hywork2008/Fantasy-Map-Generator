import FlatQueue from "flatqueue";
import type { WorldContext } from "@/context/worldContext";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { PackedGraph } from "@/types/PackedGraph";
import { createExpansionCosts } from "./expansionCosts";

/** Spreads every unlocked culture from its center, the cheapest cells first. */
export function expandCultures(pack: PackedGraph, { biomesData }: WorldContext): void {
  const { cells, cultures } = pack;

  const queue = new FlatQueue<{ cellId: number; cultureId: number; priority: number }>();
  const cost: number[] = [];

  const neutralRate = generationRequestStore.getState().neutralRate;
  const maxExpansionCost = cells.i.length * 0.6 * neutralRate; // limit cost for culture growth

  const hasLocked = cultures.some(c => !c.removed && c.lock);
  clearUnlockedCells(pack, hasLocked);

  for (const culture of cultures) {
    if (!culture.i || culture.removed || culture.lock) continue;
    // The center keeps its culture even when no expansion returns to it (a one-cell islet
    // surrounded by sea). Its cost stays unset, so a cheaper path may still overwrite it as before.
    if (cells.s[culture.center!] > 0) cells.culture[culture.center!] = culture.i;
    queue.push({ cellId: culture.center!, cultureId: culture.i, priority: 0 }, 0);
  }

  const { getBiomeCost, getHeightCost, getRiverCost, getTypeCost } = createExpansionCosts(pack, biomesData);

  while (queue.length) {
    const { cellId, priority, cultureId } = queue.pop()!;
    const { type, expansionism } = cultures[cultureId];
    const sourceBiome = cells.biomeCode[cellId];

    cells.c[cellId].forEach(neibCellId => {
      if (hasLocked) {
        const neibCultureId = cells.culture[neibCellId];
        if (neibCultureId && cultures[neibCultureId].lock) return; // do not overwrite cell of locked culture
      }

      const targetBiome = cells.biomeCode[neibCellId];
      const biomeCost = getBiomeCost(cultureId, targetBiome, type as string);
      const biomeChangeCost = sourceBiome === targetBiome ? 0 : 20; // penalty on biome change
      const heightCost = getHeightCost(neibCellId, cells.h[neibCellId], type as string);
      const riverCost = getRiverCost(cells.r[neibCellId], neibCellId, type as string);
      const typeCost = getTypeCost(cells.t[neibCellId], type as string);
      const cellCost = (biomeCost + biomeChangeCost + heightCost + riverCost + typeCost) / (expansionism as number);
      const totalCost = priority + cellCost;

      if (totalCost > maxExpansionCost) return;

      if (!cost[neibCellId] || totalCost < cost[neibCellId]) {
        // Culture describes the people and landscape of suitable land, not
        // only its currently settled population. Frontier cells keep their
        // cultural identity even when the Settlement Pattern leaves pop = 0.
        if (cells.s[neibCellId] > 0) cells.culture[neibCellId] = cultureId;
        cost[neibCellId] = totalCost;
        queue.push({ cellId: neibCellId, cultureId, priority: totalCost }, totalCost);
      }
    });
  }
}

/** Removes the culture from all cells except those of locked cultures. */
function clearUnlockedCells({ cells, cultures }: PackedGraph, hasLocked: boolean): void {
  if (hasLocked) {
    for (const cellId of cells.i) {
      const culture = cultures[cells.culture[cellId]];
      if (culture.lock) continue;
      cells.culture[cellId] = 0;
    }
  } else {
    cells.culture = new Uint16Array(cells.i.length);
  }
}
