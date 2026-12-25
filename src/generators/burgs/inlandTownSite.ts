import { cellAtPoint } from "@/services/harbourModel";
import { cutRiverAtCoast } from "@/services/riverCoastCut";
import type { RiverPoint } from "@/services/riverGeometry";
import { footprintTouchesWater } from "@/services/riverPhysicalGeometry";
import { Rivers } from "../river-generator";
import type { Point } from "../voronoi";
import { insideSurvey, onMap, type RiverBankSurvey } from "./riverBankSurvey";

/** Grid of the dry-land search for a town that gives up its river (inland, §21.3): steps per cell side. */
const INLAND_GRID_STEPS = 24;

/**
 * Harbour model (§21.3 of docs/plan/fmg-harbour-model.md): a town that finds no bank in its own
 * cell gives up the river and stands on dry land in that cell, clear of the river water by
 * Rres + the bank gap, rather than staying on the centreline. Estuary towns (a coast to keep)
 * and re-sitings of existing towns keep the old outcome.
 */
export function findInlandSite(survey: RiverBankSurvey, reason: string): Point | null {
  const {
    world,
    cellId,
    burg,
    river,
    source,
    scale,
    radius,
    harbourModel,
    polygon,
    narrowed,
    water,
    otherWater,
    unresolvedBounds,
    nearby,
    shore
  } = survey;
  const { pack } = world;
  const { cells } = pack;
  if (!harbourModel || !burg || shore) return null;
  const waters = [water, ...otherWater];
  const clearance = radius + 20;
  const square = (p: RiverPoint, half: number): RiverPoint[] => [
    [p[0] - half, p[1] - half],
    [p[0] + half, p[1] - half],
    [p[0] + half, p[1] + half],
    [p[0] - half, p[1] + half]
  ];
  const onLand = (p: RiverPoint) => {
    const cell = cellAtPoint(world, p[0] / scale, p[1] / scale, cellId);
    return cell !== null && cells.h[cell] >= 20 && cells.f[cell] === cells.f[cellId];
  };
  // A river's head is dry physically (its width rounds to 0 near the source), but City Editor
  // draws every river line in the window at least RIVER_MIN_WIDTH_M wide: a town at a spring
  // would stand on that stream. Keep clear of the drawn centrelines too (the same line the
  // site descriptor exports), not only of the physical water.
  const centrelines = [river.i, ...nearby.filter(id => id !== river.i)].flatMap(id => {
    const line = pack.rivers.find(r => r.i === id);
    if (!line?.cells?.length) return [];
    const points = line.points?.length === line.cells.length ? line.points : null;
    const meandered = cutRiverAtCoast(world, line, Rivers.addMeandering(line.cells, points));
    return meandered.slice(1).map((q, k): [RiverPoint, RiverPoint] => [
      [meandered[k][0] * scale, meandered[k][1] * scale],
      [q[0] * scale, q[1] * scale]
    ]);
  });
  const nearLine = (p: RiverPoint) =>
    centrelines.some(([a, b]) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) < clearance;
    });
  const dry = (p: RiverPoint) => {
    if (cellAtPoint(world, p[0] / scale, p[1] / scale, cellId) !== cellId) return false;
    if (narrowed && !insideSurvey(survey, p, clearance)) return false;
    const b = { minX: p[0] - clearance, maxX: p[0] + clearance, minY: p[1] - clearance, maxY: p[1] + clearance };
    if (unresolvedBounds.some(w => w.minX <= b.maxX && w.maxX >= b.minX && w.minY <= b.maxY && w.maxY >= b.minY))
      return false;
    const reserved = square(p, clearance);
    if (waters.some(w => footprintTouchesWater(reserved, w))) return false;
    if (nearLine(p)) return false;
    return square(p, radius).every(q => onMap(survey, q) && onLand(q));
  };
  const ring = polygon.map(([x, y]) => [x * scale, y * scale] as RiverPoint);
  const minX = Math.min(...ring.map(p => p[0])),
    maxX = Math.max(...ring.map(p => p[0])),
    minY = Math.min(...ring.map(p => p[1])),
    maxY = Math.max(...ring.map(p => p[1]));
  const step = Math.max(radius, Math.max(maxX - minX, maxY - minY) / INLAND_GRID_STEPS);
  const origin: RiverPoint = [source[0] * scale, source[1] * scale];
  const candidates: RiverPoint[] = [origin];
  for (let x = minX + step / 2; x < maxX; x += step)
    for (let y = minY + step / 2; y < maxY; y += step) candidates.push([x, y]);
  const distance = (p: RiverPoint) => Math.hypot(p[0] - origin[0], p[1] - origin[1]);
  candidates.sort((a, b) => distance(a) - distance(b));
  const site = candidates.find(dry);
  if (!site) return null;
  delete burg.riverPlacement;
  burg.riverSiteStatus = { riverId: river.i, status: "inland", reason };
  return [site[0] / scale, site[1] / scale];
}
