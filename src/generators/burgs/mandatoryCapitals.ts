import { quadtree } from "d3-quadtree";
import { isLichCultureId, MAX_LICHES_PER_MAP } from "@/extensions/characters/lichPolicy";
import type { GiantHighlandOikoumene } from "../giantHighlandOikoumene";
import { Names } from "../names-generator";
import type { InitialBurgs } from "./initialBurgs";

/** Keep the highest protected source in the Giant homeland's first polity. */
export function ensureGiantSourceCapital(found: InitialBurgs, giant: GiantHighlandOikoumene | null): void {
  const { cells } = found.pack;
  if (!giant || cells.culture[giant.sourceCell] !== giant.cultureId) return;
  if (found.burgs.some(burg => burg.i && burg.capital && burg.cell === giant.sourceCell)) return;
  const displaced = found.burgs.at(-1);
  if (!displaced?.i) return;
  found.burgs.pop();
  cells.burg[displaced.cell] = 0;

  const [x, y] = cells.p[giant.sourceCell];
  found.burgs.push({
    i: displaced.i,
    state: displaced.i,
    cell: giant.sourceCell,
    x,
    y,
    culture: giant.cultureId,
    name: Names.getCultureShort(found.world, found.viewContext, found.appServices, giant.cultureId),
    feature: cells.f[giant.sourceCell],
    capital: 1
  });
  cells.burg[giant.sourceCell] = displaced.i;
  found.quadtree = quadtree(found.burgs.filter(burg => burg.i).map(burg => [burg.x, burg.y] as [number, number]));
}

/** Ensure any Lich culture has a sovereign capital (docs/plan §Lich realms). */
export function ensureLichCapitals(found: InitialBurgs): void {
  const { pack, populatedCells } = found;
  const { cells } = pack;
  if (!pack.cultures?.length) return;
  const lichCultures = pack.cultures.filter(c => {
    if (!c.i || c.removed) return false;
    return isLichCultureId(pack.races, pack.cultures, c.i);
  });

  for (const culture of lichCultures) {
    const currentLichCapitals = found.burgs.filter(
      b => b.i && b.capital && isLichCultureId(pack.races, pack.cultures, cells.culture[b.cell])
    ).length;
    if (currentLichCapitals >= MAX_LICHES_PER_MAP) break;
    if (found.burgs.some(burg => burg.i && burg.capital && cells.culture[burg.cell] === culture.i)) continue;
    const centerCell = culture.center;
    if (centerCell === undefined || centerCell < 0) continue;

    const targetCell =
      cells.culture[centerCell] === culture.i
        ? centerCell
        : (populatedCells.find(i => cells.culture[i] === culture.i) ?? centerCell);

    if (found.burgs.some(burg => burg.i && burg.cell === targetCell)) {
      const existing = found.burgs.find(burg => burg.i && burg.cell === targetCell)!;
      existing.capital = 1;
      existing.culture = culture.i;
      continue;
    }

    const displaced = found.burgs.at(-1);
    const burgId = displaced?.i ?? found.burgs.length;
    if (displaced?.i) {
      found.burgs.pop();
      cells.burg[displaced.cell] = 0;
    }

    const [x, y] = cells.p[targetCell];
    found.burgs.push({
      i: burgId,
      state: burgId,
      cell: targetCell,
      x,
      y,
      culture: culture.i,
      name: Names.getCultureShort(found.world, found.viewContext, found.appServices, culture.i),
      feature: cells.f[targetCell],
      capital: 1
    });
    cells.burg[targetCell] = burgId;
    found.quadtree = quadtree(found.burgs.filter(burg => burg.i).map(burg => [burg.x, burg.y] as [number, number]));
  }
}
