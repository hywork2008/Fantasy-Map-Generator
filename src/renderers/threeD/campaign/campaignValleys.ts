import { worldContext } from "@/context/worldContext";
import { getEarthRegion } from "@/data/earthRegions";
import type { getLocalTerrainTuning } from "../../localTerrainSampler";
import {
  ALPINE_VALLEY_TABLES,
  createValleyField,
  JAPAN_VALLEY_TABLES,
  sampleValleyRivers,
  type ValleyProfileTables
} from "../../valleyProfile";
import type { CampaignRivers } from "./campaignSources";

export interface CellValleyStats {
  rivers: number;
  points: number;
  gorgePoints: number;
  /** Points 300 m deep or more (the gorge depth). */
  deepPoints: number;
  maxDepthM: number;
  maxReachM: number;
  buildMs: number;
}

interface PixelBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Valleys of the rivers near a window, in map pixels. */
export interface CampaignValleys {
  stats: CellValleyStats;
  /** Carved ground, in metres. */
  metersPx(x: number, y: number): number;
  /** `meters` at a map point with the valley cut into it. */
  carvePx(x: number, y: number, meters: number): number;
  boundsPx: PixelBox;
}

/** Measured valley sizes for the map's region (Alpine troughs on `alps`, Japanese valleys otherwise). */
export function valleyTables(): ValleyProfileTables {
  const id = worldContext.options?.earthRegion?.id;
  return (id && getEarthRegion(id)?.localTerrain?.valleyProfile) === "alpine"
    ? ALPINE_VALLEY_TABLES
    : JAPAN_VALLEY_TABLES;
}

/**
 * Valleys along the rivers near the window, in map pixels. `groundM` is the uncarved ground
 * (meters at a map pixel); `defaultProbeKm` is used when `probeKm` is 0.
 */
export function buildCampaignValleys(
  kmPerPx: number,
  bounds: PixelBox,
  rivers: CampaignRivers,
  groundM: (x: number, y: number) => number,
  valley: ReturnType<typeof getLocalTerrainTuning>["valley"],
  defaultProbeKm: number
): CampaignValleys {
  const started = performance.now();
  const mPerPx = kmPerPx * 1000;
  const probeM = (valley.probeKm > 0 ? valley.probeKm : defaultProbeKm) * 1000 || 0;
  const marginPx = (probeM + 6000) / mPerPx;
  const near = (x: number, y: number) =>
    x >= bounds.minX - marginPx &&
    x <= bounds.maxX + marginPx &&
    y >= bounds.minY - marginPx &&
    y <= bounds.maxY + marginPx;
  const groundAtM = (x: number, y: number) => groundM(x / mPerPx, y / mPerPx);
  const paths = rivers
    .filter(river => river.points.some(([x, y]) => near(x, y)))
    .map(river => ({
      points: river.points.map(([x, y]) => [x * mPerPx, y * mPerPx]),
      widths: river.widths?.map(w => w * mPerPx)
    }));
  const field = createValleyField(
    sampleValleyRivers(paths, groundAtM, { stepM: 250, probeM }),
    groundAtM,
    valley,
    valleyTables()
  );
  let maxDepth = 0;
  let gorges = 0;
  let deep = 0;
  let points = 0;
  for (const floors of field.floors) points += floors.length;
  for (const dims of field.dimensions)
    for (const d of dims) {
      maxDepth = Math.max(maxDepth, d.depthM);
      if (d.gorge) gorges++;
      if (d.depthM >= 300) deep++;
    }
  const stats: CellValleyStats = {
    rivers: paths.length,
    points,
    gorgePoints: gorges,
    deepPoints: deep,
    maxDepthM: maxDepth,
    maxReachM: field.maxReachM,
    buildMs: performance.now() - started
  };
  const r = field.reach;
  return {
    stats,
    metersPx: (x, y) => field.valleyMetersAt(x * mPerPx, y * mPerPx),
    carvePx: (x, y, meters) => field.carve(x * mPerPx, y * mPerPx, meters),
    boundsPx: Number.isFinite(r.minX)
      ? { minX: r.minX / mPerPx, minY: r.minY / mPerPx, maxX: r.maxX / mPerPx, maxY: r.maxY / mPerPx }
      : { minX: 0, minY: 0, maxX: -1, maxY: -1 }
  };
}
