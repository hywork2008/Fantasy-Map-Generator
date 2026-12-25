import { activeLabOptions } from "@/debug/riverPortLab/labOptions";
import { pow } from "@/simulation/deterministicMath";
import { generationRequestStore } from "@/state/generationRequestStore";
import { rn } from "@/utils";
import { normalizeInitialPolityRealmSize } from "@/utils/initialPolityScope";
import { gridDensityCells } from "@/utils/mapScope";
import { collectStartingRealmCells } from "../initialPolities";
import { Names } from "../names-generator";
import type { InitialBurgs } from "./initialBurgs";
import { pickLabSites, pickTownCells } from "./townCells";

/** Founds the ordinary towns, and the River-Port Lab sites when the lab is on (`labOnly`: only those). */
export function generateTowns(found: InitialBurgs, labOnly = false): void {
  const { populatedCells, plannedNodes } = found;
  const { cells } = found.pack;
  const labPicks = pickLabSites(found.world, found.quadtree);
  const lab = activeLabOptions();
  const burgsNumber =
    labOnly || (lab && !lab.fillTowns)
      ? 0
      : lab
        ? Math.max(0, getTownsNumber(found) - labPicks.length)
        : getTownsNumber(found);
  const realmCells = getStartingRealmCellSet(found);
  const labKindByCell = new Map(labPicks.map(pick => [pick.cell, pick.kind]));
  for (const pick of labPicks) cells.burg[pick.cell] = -1; // reserve against placeTowns
  const ordinaryCells = plannedNodes.length
    ? [...plannedNodes]
        .filter(node => !cells.burg[node.cell] && (!realmCells || realmCells.has(node.cell)))
        .sort((a, b) => b.score - a.score)
        .slice(0, burgsNumber)
        .map(node => node.cell)
    : pickTownCells(found.world, populatedCells, burgsNumber, found.quadtree);
  for (const pick of labPicks) cells.burg[pick.cell] = 0;
  const placedCells = [...labPicks.map(pick => pick.cell), ...ordinaryCells];

  for (const cell of placedCells) {
    const [x, y] = cells.p[cell];
    const burgId = found.burgs.length;
    const culture = cells.culture[cell];
    const name = Names.getCulture(culture);
    const feature = cells.f[cell];
    found.burgs.push({
      cell,
      x,
      y,
      i: burgId,
      state: 0,
      culture,
      name,
      feature,
      capital: 0,
      ...(labKindByCell.has(cell) ? { labSiteKind: labKindByCell.get(cell) } : {})
    });
    cells.burg[cell] = burgId;
  }
}

function getTownsNumber(found: InitialBurgs) {
  const { populatedCells } = found;
  const { grid } = found.world;
  const manors = generationRequestStore.getState().manors;
  const isAuto = manors === 1000; // 1000 is considered as auto
  if (isAuto) return rn(populatedCells.length / 5 / pow(gridDensityCells(grid) / 10000, 0.8));

  return Math.min(manors, populatedCells.length);
}

function getStartingRealmCellSet(found: InitialBurgs): Set<number> | null {
  const { pack, preservesLegacyCandidates } = found;
  const { cells } = pack;
  if (preservesLegacyCandidates || !pack.settlementFoundation) return null;
  const realmSize = normalizeInitialPolityRealmSize(found.world.options.initialPolityRealmSize);
  if (realmSize <= 1) return new Set();
  const capitals = found.burgs.filter(burg => burg.i && burg.capital);
  if (!capitals.length) return null;
  const allowedByRegion = pack.settlementFoundation.regions.map(region => new Set(region.cells));
  const cellsInRealm = new Set<number>();
  for (const capital of capitals) {
    const allowed = allowedByRegion.find(region => region.has(capital.cell));
    for (const cellId of collectStartingRealmCells(cells, capital.cell, realmSize, allowed)) {
      cellsInRealm.add(cellId);
    }
  }
  return cellsInRealm;
}
