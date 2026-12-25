/**
 * Harbour siting, stage H3 (docs/plan/fmg-harbour-model.md §4.1, §5 G3–G5).
 *
 * On maps generated with `options.harbourModel`, a waterfront town is sited once, inside its own
 * cell, for a reserved radius Rres (its provisional population × initial population % ×
 * HARBOUR_RESERVATION_FACTOR):
 *
 * - a sea or lake harbour town stands Rres − min(20 m, Rres/4) inland of the drawn shore at its
 *   haven edge (the quay strip of `settledShorePort`), on the drawn land of its own cell;
 * - a river or estuary town takes the dry bank site the river search finds inside its own cell
 *   (`riverBankSteps` in generators/burgs/riverBankSearch.ts).
 *
 * After placement every harbour is checked (H2 quay area, H3 distance band). A water frontage that
 * fails is dropped from the town's ports; a town left with none is an inland town. The final
 * population only shrinks the town inside Rres: nothing moves it again (H7).
 */
import type { WorldContext } from "@/context/worldContext";
import type { Burg } from "@/types/models";
import { drawnFeatureShape, type FractalizedShape, sampleCoastlineShape } from "@/utils/coastlineFractal";
import { burgLotOccupancy, occupancyRadiusMeters } from "@/utils/cultureLotOccupancy";
import { updateBurgWaterAccess } from "./burgWaterAccess";
import { cellAtPoint, deriveHarbours } from "./harbourModel";
import { waterfrontRadiusMeters } from "./waterfrontSettlement";

type Point = [number, number];
type World = Readonly<WorldContext>;

/**
 * Final over provisional population allowance, calibrated with River-Port Lab (2026-12-03,
 * docs/plan/fmg-harbour-model.md §16.5): the provisional population (settlement score / 5) does not
 * include the initial population % (`initialPopulationSaturation`), while the final population
 * scales with it. Normalised by that %, final / provisional is 1.12 at the median and 2.58 at the
 * 80th percentile at every % from 20 to 100. Rres is the radius of
 * provisional × % × HARBOUR_RESERVATION_FACTOR, so 80% of towns stay inside their reservation.
 */
export const HARBOUR_RESERVATION_FACTOR = 2.5;

export function harbourModelEnabled(world: Pick<WorldContext, "options">): boolean {
  return world.options?.harbourModel === true;
}

/**
 * Rres for a town of `population` provisional people (settlement score / 5 × populationRate ×
 * urbanization), at the map's initial population % (Options → Generation; 0–100).
 */
export function reservationRadiusMeters(
  pack: World["pack"],
  burg: Pick<Burg, "cell" | "culture" | "walls" | "citadel">,
  population: number,
  initialPopulationPercent: number
): number {
  const people = Number.isFinite(population) && population > 0 ? population : 50;
  const share =
    Number.isFinite(initialPopulationPercent) && initialPopulationPercent > 0 ? initialPopulationPercent / 100 : 1;
  return occupancyRadiusMeters(
    Math.max(50, people * share * HARBOUR_RESERVATION_FACTOR),
    burgLotOccupancy(pack, burg as Burg),
    burg
  );
}

function insideRing(p: readonly number[], ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/**
 * A sea or lake harbour town's centre: from the drawn shore point nearest its haven edge, inland
 * toward the cell centre by Rres − min(20 m, Rres/4), so the reserved town reaches the quay strip.
 * Null when that point is not on the drawn land of the town's own cell (H1).
 */
/** Cells along the border reach past it; a town stays on the map (docs/plan/fmg-harbour-model.md §21.3). */
function onMap(world: World, p: Point): boolean {
  return p[0] >= 0 && p[1] >= 0 && p[0] <= world.graphWidth && p[1] <= world.graphHeight;
}

export function sitedShoreTown(
  world: World,
  cellId: number,
  haven: number,
  edgeMidpoint: Point,
  radiusMeters: number,
  metersPerMapUnit: number,
  shapes: Map<number, FractalizedShape | null>
): { point: Point; quay: Point } | null {
  const { pack } = world;
  const water = pack.features[pack.cells.f[haven]];
  if (!water || !(metersPerMapUnit > 0) || !(radiusMeters > 0)) return null;
  const center = pack.cells.p[cellId] as Point;
  const inland = (radiusMeters - Math.min(20, radiusMeters / 4)) / metersPerMapUnit;
  // Pinned coast: the port's haven edge is drawn straight, through its midpoint, once every port
  // is chosen (coastlineFractal pinnedPortEdges). The coast sampled now, while ports are still
  // being chosen, is not that coast: the quay is the edge midpoint, the town inland of it.
  if (world.options?.portCoastPlacement === "pinned") {
    const dx = center[0] - edgeMidpoint[0],
      dy = center[1] - edgeMidpoint[1];
    const length = Math.hypot(dx, dy);
    if (!length) return null;
    const gap = Math.min(length * 0.9, inland);
    const point: Point = [edgeMidpoint[0] + (dx / length) * gap, edgeMidpoint[1] + (dy / length) * gap];
    if (cellAtPoint(world, point[0], point[1], cellId) !== cellId || !onMap(world, point)) return null;
    return { point: [Math.round(point[0] * 1e4) / 1e4, Math.round(point[1] * 1e4) / 1e4], quay: edgeMidpoint };
  }
  const lake = water.type === "lake";
  // Lakes carry their own shore; the ocean coast is the land feature's outline.
  const feature = lake ? water : pack.features[pack.cells.f[cellId]];
  if (!feature?.vertices?.length) return null;
  if (!shapes.has(feature.i)) shapes.set(feature.i, drawnFeatureShape(world, feature));
  const shape = shapes.get(feature.i);
  if (!shape) return null;
  const reach = Math.hypot(edgeMidpoint[0] - center[0], edgeMidpoint[1] - center[1]) * 2 + 1;
  const ring = sampleCoastlineShape(shape, 1 / metersPerMapUnit, {
    minX: edgeMidpoint[0] - reach,
    maxX: edgeMidpoint[0] + reach,
    minY: edgeMidpoint[1] - reach,
    maxY: edgeMidpoint[1] + reach
  }) as Point[];
  if (ring.length < 3) return null;
  let quay: Point | null = null,
    best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const t = length
      ? Math.max(0, Math.min(1, ((edgeMidpoint[0] - a[0]) * dx + (edgeMidpoint[1] - a[1]) * dy) / length))
      : 0;
    const q: Point = [a[0] + dx * t, a[1] + dy * t];
    const d = Math.hypot(q[0] - edgeMidpoint[0], q[1] - edgeMidpoint[1]);
    if (d < best) [quay, best] = [q, d];
  }
  if (!quay || best > reach) return null;
  const dx = center[0] - quay[0],
    dy = center[1] - quay[1];
  const length = Math.hypot(dx, dy);
  if (!length) return null;
  // A fractal bay can need a little more room; never past the cell centre.
  for (const factor of [1, 1.5, 2]) {
    const gap = Math.min(length, inland * factor);
    const point: Point = [quay[0] + (dx / length) * gap, quay[1] + (dy / length) * gap];
    if (insideRing(point, ring) === lake) continue;
    if (cellAtPoint(world, point[0], point[1], cellId) !== cellId || !onMap(world, point)) continue;
    return { point: [Math.round(point[0] * 1e4) / 1e4, Math.round(point[1] * 1e4) / 1e4], quay };
  }
  return null;
}

export interface HarbourSettlement {
  /** Ports whose every frontage failed: now inland towns. */
  dropped: number;
  /** Ports that kept some frontages and lost others (e.g. an estuary keeping its river port). */
  narrowed: number;
  /** Dropped frontages by `harbour kind/frontage kind:reason` (HarbourInvalidReason). */
  reasons: Record<string, number>;
}

/**
 * Check every harbour against H2/H3 and drop the frontages that fail (decision 2026-12-02: a town
 * whose quay is out of reach keeps no port there). Locked towns are left as they are.
 */
export function settleHarbourPorts(world: World, unit: string): HarbourSettlement {
  const result: HarbourSettlement = { dropped: 0, narrowed: 0, reasons: {} };
  // Dropping a port un-pins its coast edge (pinned coast placement), which can reshape a
  // neighbour's drawn shore: check again until nothing changes.
  for (let pass = 0; pass < SETTLE_PASSES; pass++) if (!settlePass(world, unit, result)) break;
  return result;
}

const SETTLE_PASSES = 4;

function settlePass(world: World, unit: string, result: HarbourSettlement): boolean {
  const { pack } = world;
  let changed = false;
  const harbours = deriveHarbours(world, unit, { radiusMeters: burg => waterfrontRadiusMeters(world, burg) });
  const byBurg = new Map<number, typeof harbours>();
  for (const harbour of harbours) {
    const list = byBurg.get(harbour.burg);
    if (list) list.push(harbour);
    else byBurg.set(harbour.burg, [harbour]);
  }
  for (const [burgId, list] of byBurg) {
    const burg = pack.burgs[burgId];
    if (!burg?.i || burg.lock) continue;
    const fronts = list.flatMap(h => h.frontages);
    const failed = new Set(fronts.filter(f => f.status === "invalid").map(f => f.kind));
    if (!failed.size) continue;
    for (const harbour of list)
      for (const front of harbour.frontages)
        if (front.status === "invalid") {
          const key = `${harbour.kind}/${front.kind}:${front.reason}`;
          result.reasons[key] = (result.reasons[key] ?? 0) + 1;
        }
    const kept = new Set(fronts.filter(f => f.status === "valid").map(f => f.kind));
    if (!kept.size) {
      delete burg.port;
      delete burg.seaPort;
      delete burg.riverPort;
      result.dropped++;
    } else {
      if (failed.has("sea")) burg.seaPort = false;
      if (failed.has("river")) burg.riverPort = false;
      result.narrowed++;
    }
    updateBurgWaterAccess(burg, pack);
    changed = true;
  }
  return changed;
}
