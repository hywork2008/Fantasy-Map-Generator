import type { WorldContext } from "../context/worldContext";
import { MIN_NAVIGABLE_FLUX, Rivers } from "../generators/river-generator";
import { optionsStore } from "../state/optionsStore";
import type { Route } from "../types/models";
import { mapUnitMeters } from "../utils/mapUnitMeters";
import { planRiverCrossing, RIVER_CARGO_VESSEL, SEA_SAILING_VESSEL } from "../utils/riverCrossing";
import { isSeaLane } from "../utils/routeVessel";
import { crossingVessel } from "./bankRouteGraph";
import type { PreparedWorldRiverRoads } from "./convergingWorldRiverRoads";
import { harbourModelEnabled } from "./harbourSiting";
import { riverCenterline } from "./riverCoastCut";
import { evaluateRiverCubic, type RiverCubic } from "./riverCurveGeometry";

function intersection(a: number[], b: number[], c: number[], d: number[]) {
  const rx = b[0] - a[0],
    ry = b[1] - a[1],
    sx = d[0] - c[0],
    sy = d[1] - c[1];
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) < 1e-9) return null;
  const qx = c[0] - a[0],
    qy = c[1] - a[1];
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { point: [a[0] + t * rx, a[1] + t * ry] as [number, number], u } : null;
}

/** Map generation plans crossings on the routes as drawn. River-road convergence
 * (CE bridge sites) runs only on demand; its facilities then replace the nearby raw crossings. */
export const NO_RIVER_ROAD_CONVERGENCE: Pick<PreparedWorldRiverRoads, "facilities"> = { facilities: [] };

/** Resolve crossings AFTER candidate land/water routes exist; never consumes world RNG. */
export function resolveRiverRouteCrossings(
  world: WorldContext,
  converged: Pick<PreparedWorldRiverRoads, "facilities">
): void {
  const { pack } = world;
  const landRoutes = (pack.routes ?? []).filter(r => r.group !== "searoutes" && !r.lock);
  resolveRiverCrossingsForRoutes(world, landRoutes);
  if (!landRoutes.length) return;
  const scale = mapUnitMeters(world.distanceScale, optionsStore.getState().distanceUnit);
  for (const facility of converged.facilities) {
    const c = facility.crossing;
    const river = pack.rivers.find(r => r.i === c.riverId)!;
    const cells = river.cells.filter(c => c >= 0);
    const cellId = cells.reduce(
      (best, id) =>
        Math.hypot(pack.cells.p[id][0] * scale - c.q[0], pack.cells.p[id][1] * scale - c.q[1]) <
        Math.hypot(pack.cells.p[best][0] * scale - c.q[0], pack.cells.p[best][1] * scale - c.q[1])
          ? id
          : best,
      cells[0]
    );
    for (const route of landRoutes.filter(r => facility.routeIds.includes(r.i))) {
      route.riverCrossings = (route.riverCrossings ?? []).filter(
        hit =>
          hit.riverId !== c.riverId ||
          Math.hypot(hit.point[0] * scale - c.q[0], hit.point[1] * scale - c.q[1]) > c.deckLengthMeters
      );
      route.riverCrossings.push({ riverId: c.riverId, cellId, point: [c.q[0] / scale, c.q[1] / scale], plan: c.plan });
    }
  }
}

/** Flattening of each centreline cubic: chords of a few hundred metres stay within metres of the curve. */
const CROSSING_SAMPLES_PER_CUBIC = 24;

interface CenterlinePiece {
  /** Meandered segment index: widths interpolate between points `segment` and `segment + 1`. */
  segment: number;
  samples: [number, number][];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * The river centreline as drawn: the centripetal Catmull-Rom curve (α 0.1) through the meandered
 * points, the same curve the SVG/WebGL rivers and the physical river polygon follow
 * (docs/plan/fmg-harbour-model.md §6.4). Falls back to the straight polyline when the curve
 * cannot be built.
 */
function centerlinePieces(
  points: readonly [number, number, number][],
  cubics: readonly RiverCubic[] | null
): CenterlinePiece[] {
  const curved = cubics && cubics.length === points.length - 1;
  const pieces: CenterlinePiece[] = [];
  for (let segment = 0; segment < points.length - 1; segment++) {
    const samples: [number, number][] = curved
      ? Array.from({ length: CROSSING_SAMPLES_PER_CUBIC + 1 }, (_, k) => {
          const p = evaluateRiverCubic(cubics![segment], k / CROSSING_SAMPLES_PER_CUBIC).point;
          return [p[0], p[1]];
        })
      : [
          [points[segment][0], points[segment][1]],
          [points[segment + 1][0], points[segment + 1][1]]
        ];
    const xs = samples.map(p => p[0]),
      ys = samples.map(p => p[1]);
    pieces.push({
      segment,
      samples,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys)
    });
  }
  return pieces;
}

/**
 * Plans the river crossings of the given unlocked land routes against the routes currently in
 * `pack.routes` (the navigating vessel depends on which water routes share the river). Rivers
 * that none of the routes touch are skipped before their banks are built. Crossings lie on the
 * drawn (curved) centreline; on maps with `riverMouthAtCoast` the river ends at the drawn coast.
 */
export function resolveRiverCrossingsForRoutes(world: WorldContext, landRoutes: Route[]): void {
  const { pack } = world;
  for (const route of landRoutes) route.riverCrossings = [];
  if (!landRoutes.length) return;
  const harbourModel = harbourModelEnabled(world);
  for (const river of pack.rivers ?? []) {
    if (river.cells.length < 2 || !Number.isFinite(river.widthFactor) || !Number.isFinite(river.sourceWidth)) continue;
    // The curve may bulge into a neighbouring cell: routes there can cross it too.
    const cellSet = new Set(river.cells);
    for (const cell of river.cells) if (cell >= 0) for (const n of pack.cells.c?.[cell] ?? []) cellSet.add(n);
    const crossingRoutes = landRoutes.filter(route => routeCells(route).some(c => cellSet.has(c)));
    if (!crossingRoutes.length) continue;
    // Exactly to the coast: a road past it crosses the sea, not the river.
    const { points, cubics, end } = riverCenterline(
      world,
      river,
      Rivers.addMeandering(river.cells, river.points?.length === river.cells.length ? river.points : null),
      undefined,
      1,
      false
    );
    const banks = Rivers.getRiverBanks(points, river.widthFactor, river.sourceWidth);
    const pieces = centerlinePieces(points, cubics);
    const waterRoutes = (pack.routes ?? []).filter(
      r => r.group === "searoutes" && routeCells(r).some(c => river.cells.includes(c))
    );
    for (const route of crossingRoutes) {
      for (let j = 1; j < route.points.length; j++) {
        const a = route.points[j - 1],
          b = route.points[j];
        const minX = Math.min(a[0], b[0]),
          maxX = Math.max(a[0], b[0]),
          minY = Math.min(a[1], b[1]),
          maxY = Math.max(a[1], b[1]);
        for (const piece of pieces) {
          if (piece.maxX < minX || piece.minX > maxX || piece.maxY < minY || piece.minY > maxY) continue;
          const n = piece.samples.length - 1;
          for (let k = 1; k <= n; k++) {
            const hit = intersection(a, b, piece.samples[k - 1], piece.samples[k]);
            if (
              !hit ||
              route.riverCrossings!.some(
                c => c.riverId === river.i && Math.hypot(c.point[0] - hit.point[0], c.point[1] - hit.point[1]) < 1e-5
              )
            )
              continue;
            const cellId = crossingCell(world, river.cells, hit.point);
            const i = piece.segment;
            const t = (k - 1 + hit.u) / n;
            // The cut reach ends inside the original one: its far width is the interpolated one.
            const far =
              end && i === points.length - 2
                ? banks.widths[i] + (banks.widths[i + 1] - banks.widths[i]) * end.arcFraction
                : banks.widths[i + 1];
            const offset = (banks.widths[i] + t * (far - banks.widths[i])) / 2;
            const widthMeters =
              Rivers.getWidth(offset) * mapUnitMeters(world.distanceScale, optionsStore.getState().distanceUnit);
            // A dry source tip (zero physical width) has no water to cross.
            if (!(widthMeters > 0)) continue;
            // Harbour-model maps (H5): sea ships never sail a river, so a sea lane at an estuary
            // town does not ask the river's bridges to clear them (bankRouteGraph plans the same).
            const vessel = harbourModel
              ? crossingVessel(world, cellId)
              : waterRoutes.some(isSeaLane)
                ? SEA_SAILING_VESSEL
                : waterRoutes.length || pack.cells.fl[cellId] >= MIN_NAVIGABLE_FLUX
                  ? RIVER_CARGO_VESSEL
                  : undefined;
            const plan = planRiverCrossing({
              widthMeters,
              depthMeters: river.cellHydrology?.[cellId]?.waterDepth,
              period: world.options.historicalPeriod,
              technology: world.options.riverBridgeTechnology,
              vessel
            });
            route.riverCrossings!.push({ riverId: river.i, cellId, point: hit.point, plan });
          }
        }
      }
    }
  }
}

/**
 * The river cell a crossing belongs to: the one whose polygon holds the crossing among the few
 * nearest river cells, else the nearest. Nearest-centre alone put crossings just inland of the
 * coast on the ocean mouth cell.
 */
function crossingCell(world: WorldContext, riverCells: readonly number[], point: readonly number[]): number {
  const { cells } = world.pack;
  const nearest = riverCells
    .filter(c => c >= 0)
    .map(c => ({ c, d: Math.hypot(cells.p[c][0] - point[0], cells.p[c][1] - point[1]) }))
    .sort((a, b) => a.d - b.d);
  const holds = (cell: number) => {
    const ring = (cells.v?.[cell] ?? []).map(v => world.pack.vertices?.p?.[v]);
    if (ring.length < 3 || ring.some(p => !p)) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]!,
        [bx, by] = ring[j]!;
      if (ay > point[1] !== by > point[1] && point[0] < ((bx - ax) * (point[1] - ay)) / (by - ay) + ax)
        inside = !inside;
    }
    return inside;
  };
  return (nearest.slice(0, 4).find(({ c }) => holds(c)) ?? nearest[0]).c;
}

function routeCells(route: Route): number[] {
  return route.cells ?? route.points.map(p => p[2]);
}
