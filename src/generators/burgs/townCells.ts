import type { Quadtree } from "d3-quadtree";
import type { WorldContext } from "@/context/worldContext";
import { activeLabOptions } from "@/debug/riverPortLab/labOptions";
import { selectLabSites } from "@/debug/riverPortLab/selectLabSites";
import { pow } from "@/simulation/deterministicMath";
import { gauss } from "@/utils";
import { MIN_NAVIGABLE_FLUX } from "../river-generator";
import { getSettlementScore } from "./settlementScore";

/**
 * Quadtree-spaced candidate selection shared by whole-map generation (generateTowns) and
 * scoped regeneration (regenerateInScope). Returns up to `count` cell ids from
 * `candidateCells`, spaced apart via the same shrinking-radius algorithm, without mutating
 * pack — callers are responsible for turning the returned cells into burgs.
 */
export function pickTownCells(
  world: WorldContext,
  candidateCells: Iterable<number>,
  count: number,
  burgsQuadtree: Quadtree<[number, number]>
): number[] {
  const { cells } = world.pack;
  const sorted = Array.from(candidateCells);
  const placed: number[] = [];
  if (!count || !sorted.length) return placed;

  const randomize = (score: number) => score * gauss(1, 3, 0, 20, 3);
  const score = Float32Array.from(cells.s, (value, id) => randomize(getSettlementScore(world, id, value)));
  for (let i = sorted.length - 1; i >= 0; i--) if (score[sorted[i]] <= 0) sorted.splice(i, 1);
  sorted.sort((a, b) => score[b] - score[a]);

  let spacing = (world.graphWidth + world.graphHeight) / 150 / (pow(count, 0.7) / 66);

  for (let added = 0; added < count && spacing > 1; ) {
    for (let i = 0; added < count && i < sorted.length; i++) {
      const cell = sorted[i];
      if (cells.burg[cell]) continue;
      const [x, y] = cells.p[cell];

      const minSpacing = spacing * gauss(1, 0.3, 0.2, 2, 2); // randomize to make placement not uniform
      if (burgsQuadtree.find(x, y, minSpacing) !== undefined) continue; // too close to existing burg

      placed.push(cell);
      burgsQuadtree.add([x, y]);
      added++;
    }

    spacing *= 0.5;
  }

  return placed;
}

/** River-Port Lab (docs/plan/river-port-lab.md §4.2): forced river/sea sites, or none when off. */
export function pickLabSites(world: WorldContext, burgsQuadtree: Quadtree<[number, number]>) {
  const lab = activeLabOptions();
  if (!lab) return [];
  const { pack, graphWidth, graphHeight } = world;
  const { cells } = pack;
  const cellSpacing = Math.sqrt((graphWidth * graphHeight) / Math.max(1, cells.i.length));
  // Any land cell, not only cultured ones: a province map's cultures cover few cells, and the lab
  // wants every river/sea relation. River sites must be navigable so the burg can be a river port.
  const candidates = Array.from(cells.i).filter(
    cell => cells.h[cell] >= 20 && !cells.burg[cell] && (!cells.r[cell] || cells.fl[cell] >= MIN_NAVIGABLE_FLUX)
  );
  if (!Array.from(cells.culture).some(Boolean)) return []; // picks take the nearest culture
  const { picks, shortfall, supply } = selectLabSites(
    { cells, features: pack.features, rivers: pack.rivers ?? [] },
    candidates,
    lab.siteQuota,
    burgsQuadtree,
    cellSpacing * 1.8,
    Math.random
  );
  pack.riverPortLab = { options: structuredClone(lab), shortfall, supply };
  for (const { cell } of picks) if (!cells.culture[cell]) cells.culture[cell] = nearestCulture(world, cell);
  return picks;
}

/** Culture of the nearest cultured cell (breadth-first over neighbours). */
function nearestCulture(world: WorldContext, start: number): number {
  const { cells } = world.pack;
  const seen = new Set([start]);
  for (let queue = [start]; queue.length; ) {
    const next: number[] = [];
    for (const cell of queue) {
      for (const neighbour of cells.c[cell]) {
        if (seen.has(neighbour)) continue;
        if (cells.culture[neighbour]) return cells.culture[neighbour];
        seen.add(neighbour);
        next.push(neighbour);
      }
    }
    queue = next;
  }
  return 0;
}
