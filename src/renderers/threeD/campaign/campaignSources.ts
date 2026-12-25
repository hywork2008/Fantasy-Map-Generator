import { worldContext } from "@/context/worldContext";
import { Rivers } from "@/generators/river-generator";
import {
  type CampaignBuildInput,
  type CampaignCellInput,
  type CampaignRegimentSource,
  campaignRegimentPlacements
} from "../../campaignMesh";

export type CampaignRivers = CampaignBuildInput["rivers"];
export type CampaignBurgs = CampaignBuildInput["burgs"];

export function campaignCells(): CampaignCellInput[] {
  const packCells = worldContext.pack.cells;
  const ids = packCells?.i;
  const centroids = packCells?.p;
  if (!ids || !centroids || !packCells?.h || !packCells.state) return [];
  const vertexPoints = worldContext.pack.vertices?.p;
  const biomeColors = worldContext.biomesData?.color;
  const cells: CampaignCellInput[] = [];
  for (let index = 0; index < ids.length; index++) {
    const id = ids[index];
    const centroid = centroids[id];
    if (!centroid) continue;
    const ring: [number, number][] = [];
    const vertexIds = packCells.v?.[id];
    if (vertexIds && vertexPoints) {
      for (const vertexId of vertexIds) {
        const point = vertexPoints[vertexId];
        if (point) ring.push([point[0], point[1]]);
      }
    }
    const biomeCode = packCells.biomeCode?.[id];
    cells.push({
      id,
      x: centroid[0],
      y: centroid[1],
      height: packCells.h[id] ?? 0,
      state: packCells.state[id] ?? 0,
      biomeColor: biomeCode === undefined ? undefined : biomeColors?.[biomeCode],
      ring
    });
  }
  return cells;
}

/**
 * FMG rivers along the same meandered banks the 2D map draws, with the full width per point,
 * so a real-DEM window can paint them as water at their map width.
 */
export function campaignRivers(): CampaignRivers {
  const centroids = worldContext.pack.cells?.p;
  const rivers: { points: [number, number][]; widths?: number[] }[] = [];
  for (const river of worldContext.pack.rivers ?? []) {
    if (!river) continue;
    if (river.cells && river.cells.length >= 2) {
      try {
        const points = river.points && river.points.length === river.cells.length ? river.points : null;
        const meandered = Rivers.addMeandering(river.cells, points);
        const banks = Rivers.getRiverBanks(meandered, river.widthFactor, river.sourceWidth);
        const drawn = meandered.map(([x, y]) => [x, y] as [number, number]);
        if (drawn.length >= 2) {
          rivers.push({ points: drawn, widths: banks.widths });
          continue;
        }
      } catch {
        // Corrupt river geometry: fall back to the stored points or cell centres below.
      }
    }
    const drawn = campaignPoints(river.points);
    if (drawn.length >= 2) {
      rivers.push({ points: drawn });
      continue;
    }
    const fromCells: [number, number][] = [];
    for (const cellId of river.cells ?? []) {
      const point = centroids?.[cellId];
      if (point) fromCells.push([point[0], point[1]]);
    }
    if (fromCells.length >= 2) rivers.push({ points: fromCells });
  }
  return rivers;
}

export function campaignRoutes(): CampaignBuildInput["routes"] {
  const routes: { points: [number, number][] }[] = [];
  for (const route of worldContext.pack.routes ?? []) {
    const points = campaignPoints(route?.points);
    if (points.length >= 2) routes.push({ points });
  }
  return routes;
}

export function campaignBurgs(): CampaignBurgs {
  const burgs: { x: number; y: number; name?: string }[] = [];
  for (const burg of worldContext.pack.burgs ?? []) {
    if (!burg || typeof burg !== "object" || burg.removed) continue;
    if (!Number.isFinite(burg.x) || !Number.isFinite(burg.y)) continue;
    burgs.push({ x: burg.x, y: burg.y, name: burg.name });
  }
  return burgs;
}

function campaignPoints(points: ReadonlyArray<readonly number[]> | undefined): [number, number][] {
  if (!points) return [];
  const out: [number, number][] = [];
  for (const point of points) {
    if (!point || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
    out.push([point[0], point[1]]);
  }
  return out;
}

/** Colours of the states, and the regiments standing in the field. */
export function campaignStates(): Pick<CampaignBuildInput, "stateColors" | "regiments"> {
  const centroids = worldContext.pack.cells?.p;
  const stateColors = new Map<number, string>();
  const regimentSources: CampaignRegimentSource[] = [];
  for (const state of worldContext.pack.states ?? []) {
    if (!state || typeof state !== "object") continue;
    if (!state.removed && state.i && state.color) stateColors.set(state.i, state.color);
    for (const regiment of state.military ?? []) {
      regimentSources.push({
        x: regiment.x,
        y: regiment.y,
        cell: regiment.cell,
        naval: Boolean(regiment.n),
        path: regiment.path,
        color: state.color
      });
    }
  }
  const regiments = campaignRegimentPlacements(regimentSources, cellId => {
    const point = centroids?.[cellId];
    return point ? [point[0], point[1]] : undefined;
  });
  return { stateColors, regiments };
}
