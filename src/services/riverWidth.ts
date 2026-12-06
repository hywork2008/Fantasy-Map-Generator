/**
 * The width FMG draws a river at along its course (`Rivers.getRiverBanks`), the water City Editor surveys for a town on
 * it: the shared river width of a burg's site (`burgSiteDescriptor`) and the economy's watermills
 * (docs/plan/watermill-stream-capacity.md) read the same width.
 */
import { worldContext } from "../context/worldContext";
import { Rivers } from "../generators/river-generator";
import { optionsStore } from "../state/optionsStore";
import type { River } from "../types/models";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { cutRiverAtCoast } from "./riverCoastCut";

export interface RiverWidthPoint {
  /** Map units. */
  x: number;
  y: number;
  /** Width of the water in metres. */
  w: number;
}

/** Metres per map unit at the map's distance unit. */
export function riverMetersPerMapUnit(): number {
  return mapUnitMeters(worldContext.distanceScale, optionsStore.getState().distanceUnit);
}

/** The river's meandered course, cut at the drawn coast, with its water's width at each point; null without a course. */
export function riverWidthProfile(
  river: Pick<River, "cells" | "points" | "widthFactor" | "sourceWidth">,
  metersPerMapUnit = riverMetersPerMapUnit()
): RiverWidthPoint[] | null {
  if (!river.cells?.length) return null;
  const validPoints = river.points && river.points.length === river.cells.length ? river.points : null;
  // Same river end as the physical geometry: at the drawn coast on maps with riverMouthAtCoast.
  const meandered = cutRiverAtCoast(worldContext, river as River, Rivers.addMeandering(river.cells, validPoints));
  if (meandered.length < 2) return null;
  const banks = Rivers.getRiverBanks(meandered, river.widthFactor ?? 1, river.sourceWidth ?? 0.1);
  return meandered.map(([x, y], index) => ({ x, y, w: Rivers.getWidth(banks.widths[index] / 2) * metersPerMapUnit }));
}

/** The width of the river's water in metres at its course's point nearest (x, y), in map units. */
export function riverWidthNear(profile: readonly RiverWidthPoint[], x: number, y: number): number {
  let best = profile[0],
    bestD = Infinity;
  for (const p of profile) {
    const dx = p.x - x,
      dy = p.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best.w;
}
