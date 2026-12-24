import RBush from "rbush";
import {
  fitResidentialHeightCapacity,
  type ResidentialHeightKind
} from "@/city-editor/generators/buildingHeightPolicy";
import {
  type BurgagePlanContext,
  burgagePerimeterCell,
  burgageSetting,
  burgageStreetCellMeters
} from "@/city-editor/generators/burgage/perimeterCell";
import { burgageProfileFor, isBurgageFabric } from "@/city-editor/generators/burgage/profiles";
import { compactBlockScale, isCompactV2Fabric, isSubdividedFabric } from "@/city-editor/generators/compactBlocks";
import { withoutHolesNatural } from "@/city-editor/generators/compactV2";
import {
  isSimplePolygon,
  nearestOnPolyline,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  segmentSegmentHit
} from "@/city-editor/generators/geom";
import {
  buildOrganicStreetCell,
  COARSE_STREET_CELL_METERS,
  COARSE_STREET_WIDTH_METERS,
  type OrganicStreetCell,
  planOrganicStreetCells,
  ROAD_FACADE_CLEARANCE_METERS
} from "@/city-editor/generators/organicBlocks";
import { buildPerimeterBlocks } from "@/city-editor/generators/perimeterBlocks";
import { dwellingCapacity } from "@/city-editor/generators/residentialCapacityFormula";
import { createGenerationJoiner } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { fabricCellHash, fabricDistrictHash } from "@/city-editor/generators/vector/fabric/hash";
import { FABRIC_JOIN_METERS, nearestFabricLine, plannedRoads } from "@/city-editor/generators/vector/fabric/lines";
import { packLines, packPoints, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { gateOpening, junctionSurface, riverBridgeDecks } from "@/city-editor/generators/vector/geometry/network";
import { regionArea, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { offsetRing, sampledClosedRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath, simplifyFreehand } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour, surfacesOverlap } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import { vectorTerrain } from "@/city-editor/generators/vector/terrain";
import { townCircuits, townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { InfillLane } from "@/city-editor/types/contracts/localInfill";
import type { Face, Point } from "@/city-editor/types/document";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type {
  VectorFabric,
  VectorFabricCell,
  VectorFabricDetachedLine,
  VectorFabricDistrict
} from "@/city-editor/types/vector/fabric";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { growthRandom } from "@/utils/urbanMorphology";
import { vectorDistrictId } from "./districtId";
import { vectorHousingCulture } from "./housingCulture";
import { vectorHouseHeightKey, vectorHousingHeights } from "./housingHeights";
import { drawsPlannedLine } from "./townDeadEnds";
import { vectorTownExtent } from "./townExtent";
import type { TownOutskirts } from "./townOutskirts";
import { perimeterHouseDwellings } from "./urbanCapacity";
import { nearestRoadAnchor } from "./urbanPacking";
import { vectorUrbanAlgorithm } from "./urbanState";

export const PERIMETER_HOUSE_MODEL = "ce-perimeter-house";
type FabricLine = { points: Point[]; widthMeters: number };
interface CellPlan {
  id: string;
  districtId: string;
  ring: Point[];
  lanes: FabricLine[];
  attachments: VectorFabricCell["attachments"];
  mouths: VectorFabricCell["mouths"];
  /** Burgage plots (docs/plan/ce-burgage-plot-fabric.md); absent on compact street blocks. */
  plots?: { ring: Point[]; front: [Point, Point]; kind: "plot" | "head" | "row" }[];
  /** Binaire venelles (plan §5.7). */
  drains?: FabricLine[];
}
interface DistrictPlan {
  id: string;
  outline: Point[];
  boundaries: VectorFabricDistrict["boundaries"];
  streets: FabricLine[];
  mouths: VectorFabricDistrict["mouths"];
  cells: CellPlan[];
  /** Streets along the open country, by index (`withBackStreets`): no door opens onto one, and it is kept only where it
   * joins others. */
  back?: ReadonlySet<number>;
}
export interface VectorPerimeterPlan {
  districts: DistrictPlan[];
  /** `rear`: a burgage rear house (B5), built only once the town's front houses fall short. `farmstead`: a village
   * toft's buildings share it; its `outbuilding`s (a barn, a byre) house no one and stand only with the toft's house
   * (docs/plan/ce-meshless-roadside-burgage-village.md §14.2). */
  houses: {
    cellId: string;
    districtId: string;
    polygon: Point[];
    draw: number;
    rear?: true;
    farmstead?: string;
    outbuilding?: true;
  }[];
  /** Parcels of every street block, for district classification and residual land. */
  blocks: VectorBlock[];
  laneWidthMeters: number;
  /** Street blocks laid out as burgage plots (v19). */
  plotFabric?: "burgage" | "burgage-dense" | "burgage-village";
  /** Compact street blocks with larger lane-bounded blocks (v61), experimental v2 compact patterns (v67/v68),
   * or gapless line-subdivided blocks (v69). */
  compactFabric?: "compact-medium" | "compact-v2" | "compact-medium-v2" | "subdivided";
  /** A village of single-storey houses, one household each (roadside village plan §14.2). */
  village?: true;
}
const lineLength = (points: Point[]) =>
  points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
/** Fraction of the polyline's length at its closest point to `p`. */
function lineParameter(points: Point[], p: Point): number {
  const hit = nearestOnPolyline(p, points),
    total = lineLength(points);
  if (total <= 0) return 0;
  const before = lineLength(points.slice(0, hit.segIndex + 1)),
    a = points[hit.segIndex],
    b = points[Math.min(hit.segIndex + 1, points.length - 1)];
  return Math.min(1, Math.max(0, (before + Math.hypot(b[0] - a[0], b[1] - a[1]) * hit.t) / total));
}
const boxOf = (points: Point[], pad = 0) => ({
  minX: Math.min(...points.map(p => p[0])) - pad,
  minY: Math.min(...points.map(p => p[1])) - pad,
  maxX: Math.max(...points.map(p => p[0])) + pad,
  maxY: Math.max(...points.map(p => p[1])) + pad
});

/** Everything a district plan reads, in plain data: it crosses to a worker unchanged. */
export interface PerimeterPlanContext {
  roads: { points: Point[]; frontage: number }[];
  frontageReach: number;
  seed: string;
  laneWidthMeters: number;
  walls: [Point, Point][];
  hub: Point;
  extentMeters: number;
  /** The mesh editor's classic plan (P4d): each district filled by its classic block infill, no organic streets. */
  classic?: boolean;
  /** Street blocks of burgage plots instead of compact lots (docs/plan/ce-burgage-plot-fabric.md). */
  burgage?: BurgagePlanContext;
  /** Edge-length multiplier of compact lane-bounded blocks (`compactBlockScale`); absent means 1. */
  blockScale?: number;
  /** Experimental compact-v2 improvements (docs/plan/ce-meshless-compact-block-improvements.md). */
  compactV2?: { reach: number };
  /** Experimental gapless line-subdivision plot pattern (2D prototype). */
  subdivided?: { reach: number };
  /**
   * The ground's heights on a grid over the town, rivers' valleys included: streets follow its contours
   * (docs/plan/ce-meshless-natural-relief.md §6.6). Plain data, so the context still crosses to the district workers.
   */
  ground?: GroundGrid;
}
/** One reachable skeleton block without holes, with its stable district id. */
export interface PerimeterDistrictJob {
  districtId: string;
  outline: Point[];
  /** Outline edges against another district's edge with nothing between them (a slit cut through a hole): one
   * street serves both, laid by the district that `keep`s it and fronted by the other. */
  neighbours?: { edge: number; keep: boolean }[];
  /** Outline edges along a facility's ground: its door may open onto the street there, which is always laid. */
  facilitySides?: number[];
}
export interface PerimeterDistrictResult {
  district: DistrictPlan;
  blocks: VectorBlock[];
  houses: VectorPerimeterPlan["houses"];
}

/** The ring in whole centimetres without repeated points, or undefined when that is not a simple polygon. */
/** The record keeps the outline in whole centimetres, so the plan works on that outline. Rounding can fold a fine
 * outline onto itself; a coarser simplification is tried before the block is given up. */
function centimetreOutline(outer: Point[]): Point[] | undefined {
  for (const tolerance of [0.05, 0.2, 0.5]) {
    const ring = centimetreRing(simplifyFreehand([...outer, outer[0]], tolerance).slice(0, -1));
    if (ring) return ring;
  }
  return undefined;
}

/** A block's outline rounded to centimetres and resolved into the simple pieces it pinches into; slivers dropped. */
function pinchedPieces(outer: Point[]): Point[][] {
  const rounded = outer.map((p): Point => [Math.round(p[0] * 100) / 100 || 0, Math.round(p[1] * 100) / 100 || 0]);
  try {
    return regionBoolean([{ outer: rounded, holes: [] }], [], "union")
      .filter(p => !p.holes.length && regionArea(p) > 100)
      .map(p => p.outer);
  } catch {
    return [];
  }
}

function centimetreRing(points: Point[]): Point[] | undefined {
  const ring: Point[] = [];
  for (const p of points) {
    const q: Point = [Math.round(p[0] * 100) / 100 || 0, Math.round(p[1] * 100) / 100 || 0],
      last = ring.at(-1);
    if (!last || last[0] !== q[0] || last[1] !== q[1]) ring.push(q);
  }
  while (ring.length > 1 && ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1]) ring.pop();
  if (ring.length >= 3 && isSimplePolygon(ring, 1e-12)) return ring;
  // A notch narrower than the rounding (a road corner, say) can put a vertex onto another edge. Dropping such
  // vertices removes the notch; a ring that loses more than 1% of its area is not used.
  const area = Math.abs(polygonArea(ring));
  for (let guard = 0; guard < 16 && ring.length > 3; guard++) {
    const k = ring.findIndex((p, i) =>
      ring.some((a, j) => {
        const b = ring[(j + 1) % ring.length];
        return j !== i && (j + 1) % ring.length !== i && nearestOnPolyline(p, [a, b]).dist < 0.01;
      })
    );
    if (k < 0) break;
    ring.splice(k, 1);
    if (isSimplePolygon(ring, 1e-12))
      return Math.abs(Math.abs(polygonArea(ring)) - area) <= area * 0.01 ? ring : undefined;
  }
  return undefined;
}

/** A CE district plan needs a simple outline. A block with holes (a civic precinct or a dead-end road
 * standing free inside it) is cut by a 0.2 m slit through each hole into parts without holes; the parts become
 * districts of their own. Without this the whole block, the largest quarter of some cities, stayed empty. */
function withoutHoles(block: VectorBlock): VectorBlock[] {
  if (!block.holes.length) return [block];
  let parts: VectorPolygon[] = [{ outer: block.outer, holes: block.holes }];
  for (let guard = 0; guard < 16 && parts.some(p => p.holes.length); guard++)
    parts = parts.flatMap(part => {
      if (!part.holes.length) return [part];
      const [x] = polygonCentroid(part.holes[0]),
        ys = part.outer.map(p => p[1]),
        low = Math.min(...ys) - 1,
        high = Math.max(...ys) + 1;
      return regionBoolean(
        [part],
        [
          {
            outer: [
              [x - 0.1, low],
              [x + 0.1, low],
              [x + 0.1, high],
              [x - 0.1, high]
            ],
            holes: []
          }
        ],
        "difference"
      );
    });
  return parts
    .filter(p => regionArea(p) > 100)
    .map((p, i) => ({
      ...block,
      id: `${block.id}:part:${i}`,
      outer: p.outer,
      holes: p.holes,
      areaMeters2: regionArea(p)
    }));
}

/**
 * The harbour's quays, yards and cart paths as frontage: a quayside is a street in itself, so a district fronts it as
 * it fronts a main road and lays no street of its own beside it. The quays' own land ends on the space outlines; a cart
 * path's reservation is at least 4 m wide (`harborReservations`).
 */
function harborFrontages(doc: VectorCityDocument): PerimeterPlanContext["roads"] {
  const harbor = doc.environment?.harbor;
  if (!harbor) return [];
  return [
    ...harbor.spaces.map(s => ({ points: [...s.polygon.outer, s.polygon.outer[0]], frontage: 1 })),
    ...harbor.frontages.map(f => ({ points: [f.a, f.b], frontage: Math.max(4, f.widthMeters) })),
    ...harbor.accesses.map(a => ({ points: a.points, frontage: Math.max(4, a.widthMeters) }))
  ];
}

/** Two districts' edges at most this far apart, with nothing between them, are one boundary. */
const NEIGHBOUR_GAP_METERS = 1;
/** Edges this close to parallel (sine of the angle) can share a street. */
const NEIGHBOUR_SINE = Math.sin((10 * Math.PI) / 180);

/**
 * Edges of two districts that lie against each other, as the two sides of the 0.2 m slit `withoutHoles` cuts: each
 * would otherwise lay a street along its side, two lanes side by side. The district whose id sorts first keeps its
 * street, so the choice does not depend on the jobs' order; the other one fronts it. Mutates the jobs.
 */
function markNeighbourEdges(jobs: PerimeterDistrictJob[]) {
  const edges = new RBush<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    job: number;
    a: Point;
    b: Point;
  }>();
  edges.load(
    jobs.flatMap((job, j) =>
      job.outline.map((a, k) => {
        const b = job.outline[(k + 1) % job.outline.length];
        return { ...boxOf([a, b], NEIGHBOUR_GAP_METERS), job: j, a, b };
      })
    )
  );
  jobs.forEach((job, j) => {
    const neighbours: NonNullable<PerimeterDistrictJob["neighbours"]> = [];
    job.outline.forEach((a, k) => {
      const b = job.outline[(k + 1) % job.outline.length],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1) return;
      const direction: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
        near = edges.search(boxOf([a, b])).filter(e => {
          if (e.job === j) return false;
          const l = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
          return (
            l > 1e-6 &&
            Math.abs(direction[0] * (e.b[1] - e.a[1]) - direction[1] * (e.b[0] - e.a[0])) / l <= NEIGHBOUR_SINE
          );
        }),
        other = [0.1, 0.5, 0.9]
          .map(t => {
            const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
              hit = near
                .map(e => ({ job: e.job, dist: nearestOnPolyline(p, [e.a, e.b]).dist }))
                .sort((x, y) => x.dist - y.dist)[0];
            return hit && hit.dist <= NEIGHBOUR_GAP_METERS ? hit.job : -1;
          })
          .reduce((x, y) => (x === y ? x : -1));
      if (other >= 0) neighbours.push({ edge: k, keep: job.districtId < jobs[other].districtId });
    });
    if (neighbours.length) job.neighbours = neighbours;
  });
}

/**
 * Edges of districts along a facility already placed (the plan is laid again round the facilities): a facility's door
 * opens onto the street along its ground, so that street is never left out as a strip's back. Mutates the jobs.
 */
function markFacilitySides(doc: VectorCityDocument, jobs: PerimeterDistrictJob[]) {
  const rings = Object.values(doc.placements).flatMap(p =>
    p.building?.kind === "facility" ? p.building.reserved.map(r => [...r.outer, r.outer[0]]) : []
  );
  if (!rings.length) return;
  const index = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; ring: Point[] }>();
  index.load(rings.map(ring => ({ ...boxOf(ring, NEIGHBOUR_GAP_METERS), ring })));
  for (const job of jobs) {
    const sides = job.outline.flatMap((a, k) => {
      const b = job.outline[(k + 1) % job.outline.length],
        mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return index
        .search({ minX: mid[0], minY: mid[1], maxX: mid[0], maxY: mid[1] })
        .some(e => nearestOnPolyline(mid, e.ring).dist <= NEIGHBOUR_GAP_METERS)
        ? [k]
        : [];
    });
    if (sides.length) job.facilitySides = sides;
  }
}

/** District jobs in block order and their shared context. District ids are assigned over every block, so the
 * ids never depend on how the jobs are split. */
export function perimeterJobs(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  settings: VectorUrbanSettings,
  /** Roads the user made of the plan's own lines (`plannedRoads`). */
  own: ReadonlySet<string> = new Set()
): { context: PerimeterPlanContext; jobs: PerimeterDistrictJob[] } {
  const primary = plannedRoads(doc, own);
  // CE orients districts along nearby wall segments; a 0.5 m simplification keeps that lookup small.
  const walls = Object.values(doc.paths)
    .filter(p => p.role === "wall")
    .flatMap(p => {
      const points = simplifyFreehand(
        samplePath(p).map(s => s.point),
        0.5
      );
      return points.slice(1).map((b, i): [Point, Point] => [points[i], b]);
    });
  const compactV2 = isCompactV2Fabric(settings.plotFabric);
  const subdivided = isSubdividedFabric(settings.plotFabric);
  const splitHoles = compactV2 || subdivided ? withoutHolesNatural : withoutHoles;
  const jobs: PerimeterDistrictJob[] = [],
    districtIds = new Set<string>();
  const claimId = (block: Pick<VectorBlock, "outer" | "holes" | "frontage">) => {
    // Blocks never coincide, but a collision must not merge two districts' random streams.
    let districtId = vectorDistrictId(block);
    for (let n = 2; districtIds.has(districtId); n++) districtId = `${vectorDistrictId(block)}:${n}`;
    districtIds.add(districtId);
    return districtId;
  };
  for (const sourceBlock of blocks.flatMap(splitHoles)) {
    const districtId = claimId(sourceBlock);
    // Every street block of the town is laid out, a main road at its edge or not: lanes run round every block, along
    // the river and the wall too, so each opens onto its neighbours (docs/plan/ce-outskirts-workshop-sizes.md §8.20).
    if (sourceBlock.holes.length) continue;
    const outline = centimetreOutline(sourceBlock.outer);
    if (outline) {
      jobs.push({ districtId, outline });
      continue;
    }
    // An outline that folds onto itself at any simplification (pinched to a neck narrower than the rounding, say,
    // beside reserved works) is laid out as the simple pieces the fold resolves into, the two sides of the neck,
    // instead of left empty (docs/analytics/ce-meshless-fmg-20261205.md).
    for (const piece of pinchedPieces(sourceBlock.outer)) {
      const pieceOutline = centimetreOutline(piece);
      if (pieceOutline)
        jobs.push({
          districtId: claimId({ outer: piece, holes: [], frontage: sourceBlock.frontage }),
          outline: pieceOutline
        });
    }
  }
  markNeighbourEdges(jobs);
  markFacilitySides(doc, jobs);
  const roads = [
    ...primary.map(path => ({
      points: samplePath(path).map(p => p.point),
      frontage: path.width.leftMeters + path.width.rightMeters
    })),
    ...harborFrontages(doc)
  ];
  const hub = doc.site!.center;
  const blockReach =
    compactV2 || subdivided
      ? Math.max(100, ...blocks.flatMap(b => b.outer.map(p => Math.hypot(p[0] - hub[0], p[1] - hub[1]))))
      : 0;
  return {
    context: {
      roads,
      frontageReach: Math.max(0, ...roads.map(r => r.frontage + 0.1)) + 1e-6,
      seed: doc.recipe.seed,
      laneWidthMeters: settings.laneWidthMeters,
      walls,
      hub,
      extentMeters: vectorTownExtent(doc),
      ...(doc.generation?.settings.layout === "classic"
        ? { classic: true }
        : isBurgageFabric(settings.plotFabric)
          ? { burgage: burgagePlanContext(doc, settings.plotFabric === "burgage-dense") }
          : {
              ...(compactBlockScale(settings) !== 1 ? { blockScale: compactBlockScale(settings) } : {}),
              ...(compactV2 ? { compactV2: { reach: blockReach } } : {}),
              ...(subdivided ? { subdivided: { reach: blockReach } } : {})
            }),
      ...(doc.environment?.relief ? { ground: groundGrid(doc, blocks) } : {})
    },
    jobs
  };
}

/** The plot type from the housing culture, and the wall rings that tell intramural street blocks. */
/**
 * The outer town wall as rings. A coastal town's wall runs from shore to shore and makes no circuit: closed across its
 * ends along the shore, it bounds the town all the same (as `generateVectorUrban` tells its core), so its street blocks
 * are intramural, not laid out as the open country's.
 */
function outerWallRings(doc: VectorCityDocument): Point[][] {
  const circuits = townCircuits(doc)
    .filter(c => !c.parentCircuitId)
    .map(c => sampledClosedRing(doc, c.pathId));
  if (circuits.length) return circuits;
  const shore = townWallPaths(doc).find(p => !pathIsClosed(p) && !p.id.includes("inner"));
  return shore ? [samplePath(shore).map(q => q.point)] : [];
}

function burgagePlanContext(doc: VectorCityDocument, dense: boolean): BurgagePlanContext {
  const culture = vectorHousingCulture(doc);
  return {
    ...(dense ? { dense: true } : {}),
    profile: burgageProfileFor(culture),
    wallRings: outerWallRings(doc),
    ...(culture === "stone-upland" ? { shallow: true } : {})
  };
}

const roadIndices = new WeakMap<
  object,
  RBush<{ minX: number; minY: number; maxX: number; maxY: number; index: number }>
>();
const ceParameters = (context: PerimeterPlanContext) => ({
  coverage: 0.9,
  occupancy: 1,
  lotArea: 80,
  laneWidth: context.laneWidthMeters,
  orientation: 0
});
const ceContext = (context: PerimeterPlanContext) => ({
  hub: context.hub,
  extentMeters: context.extentMeters,
  walls: context.walls,
  // Skeleton blocks are far coarser than a CE mesh cell, so CE's coarse-mesh street blocks apply.
  streetCellMeters: COARSE_STREET_CELL_METERS,
  streetWidthMeters: COARSE_STREET_WIDTH_METERS,
  noSliverCuts: true,
  ...(context.blockScale ? { blockScale: context.blockScale } : {}),
  ...(context.compactV2 ? { compactV2: context.compactV2 } : {}),
  ...(context.subdivided ? { subdivided: context.subdivided } : {}),
  ...(context.ground ? { fall: groundFall(context.ground) } : {})
});

export interface GroundGrid {
  origin: Point;
  step: number;
  columns: number;
  rows: number;
  /** Row-major, metres. */
  heights: number[];
}
const GROUND_STEP_METERS = 10;
/** The finished ground (natural relief and rivers' valleys) sampled over the town's blocks. */
function groundGrid(doc: VectorCityDocument, blocks: VectorBlock[]): GroundGrid | undefined {
  const xs = blocks.flatMap(b => b.outer.map(p => p[0])),
    ys = blocks.flatMap(b => b.outer.map(p => p[1]));
  if (!xs.length) return undefined;
  const height = vectorTerrain(doc).heightAt,
    origin: Point = [Math.min(...xs) - 2 * GROUND_STEP_METERS, Math.min(...ys) - 2 * GROUND_STEP_METERS],
    columns = Math.ceil((Math.max(...xs) - origin[0]) / GROUND_STEP_METERS) + 3,
    rows = Math.ceil((Math.max(...ys) - origin[1]) / GROUND_STEP_METERS) + 3,
    heights: number[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++)
      heights.push(
        Math.round(height([origin[0] + x * GROUND_STEP_METERS, origin[1] + y * GROUND_STEP_METERS]) * 100) / 100
      );
  return { origin, step: GROUND_STEP_METERS, columns, rows, heights };
}
const falls = new WeakMap<GroundGrid, (p: Point) => Point>();
/** The ground's fall over one grid step either side, so the small roll does not turn the streets (§6.6). */
function groundFall(grid: GroundGrid): (p: Point) => Point {
  let fall = falls.get(grid);
  if (!fall) {
    const at = (p: Point) => {
      const fx = Math.max(0, Math.min(grid.columns - 1.001, (p[0] - grid.origin[0]) / grid.step)),
        fy = Math.max(0, Math.min(grid.rows - 1.001, (p[1] - grid.origin[1]) / grid.step)),
        x = Math.floor(fx),
        y = Math.floor(fy),
        tx = fx - x,
        ty = fy - y,
        h = (i: number, j: number) => grid.heights[j * grid.columns + i];
      return (h(x, y) * (1 - tx) + h(x + 1, y) * tx) * (1 - ty) + (h(x, y + 1) * (1 - tx) + h(x + 1, y + 1) * tx) * ty;
    };
    const reach = grid.step;
    fall = p => [
      (at([p[0] - reach, p[1]]) - at([p[0] + reach, p[1]])) / (2 * reach),
      (at([p[0], p[1] - reach]) - at([p[0], p[1] + reach])) / (2 * reach)
    ];
    falls.set(grid, fall);
  }
  return fall;
}
const districtFace = (id: string): Face => ({
  id,
  boundary: [],
  properties: { elevation: 1, water: "land", ward: "craftsmen", buildable: true, locked: false }
});

/** Everything besides the district's own outline and boundaries that its plan reads. */
const planKeys = new WeakMap<object, string>();
function planKey(context: PerimeterPlanContext): string {
  let key = planKeys.get(context);
  if (key === undefined) {
    key = JSON.stringify([
      context.seed,
      context.laneWidthMeters,
      context.hub,
      context.extentMeters,
      context.walls,
      !!context.classic,
      context.burgage ?? null,
      context.blockScale ?? 1,
      context.compactV2 ?? null,
      context.subdivided ?? null,
      context.ground ?? null
    ]);
    planKeys.set(context, key);
  }
  return key;
}
/** Street plans of this and the previous generation, by content. Plans are pure in their key, so a dependency
 * update that leaves a district's outline and road frontage unchanged gets the same plan without recomputing.
 * Cached plans are shared and must not be mutated. */
const streetPlans = {
  current: new Map<string, PerimeterStreetPlan>(),
  previous: new Map<string, PerimeterStreetPlan>()
};
/** Street-block results by the cached street block object they came from, for one context key. */
const cellResults = new WeakMap<object, { key: string; nearby: string; result: PerimeterCellResult }>();
const streetPlanKey = (
  context: PerimeterPlanContext,
  job: PerimeterDistrictJob,
  boundaries: PerimeterStreetPlan["boundaries"]
) =>
  `${planKey(context)}|${job.districtId}|${JSON.stringify(job.outline)}|${JSON.stringify(boundaries)}|${JSON.stringify(job.neighbours ?? [])}|${JSON.stringify(job.facilitySides ?? [])}`;
/** Keeps plans computed elsewhere (a worker pool) so later dependency updates here can reuse them. */
export function rememberPerimeterResults(
  request: PerimeterRequest,
  results: PerimeterStreetPlan[] | PerimeterCellResult[]
) {
  if (request.kind === "streets") {
    rotatePlanCache();
    request.jobs.forEach((job, i) => {
      const plan = results[i] as PerimeterStreetPlan;
      keepStreetPlan(request.context, streetPlanKey(request.context, job, plan.boundaries), plan);
    });
  } else {
    const key = planKey(request.context);
    request.jobs.forEach((job, i) => {
      cellResults.set(job.cell, {
        key,
        nearby: job.nearby.map(n => n.index).join(","),
        // Joining extends the arrays of the result it is given; the cache keeps its own.
        result: freshCell(results[i] as PerimeterCellResult)
      });
    });
  }
}
const outlineKeys = new WeakMap<PerimeterStreetPlan, string>();
/** Keeps a street plan, with its seed, lane width, district id and outline as the record stores them (whole
 * centimetres from the rounded origin). */
function keepStreetPlan(context: PerimeterPlanContext, key: string, plan: PerimeterStreetPlan) {
  streetPlans.current.set(key, plan);
  if (!outlineKeys.has(plan)) {
    const origin = roundedOrigin(plan.outline);
    outlineKeys.set(
      plan,
      `${context.seed}|${context.laneWidthMeters}|${plan.districtId}|${origin}|${packPoints(plan.outline, origin)}`
    );
  }
}
/** True when every district of the records has a kept street plan for the same seed, lane width and outline.
 * Road frontage, walls and the hub are not
 * compared, so a true answer can still miss; it only decides whether preparing the plans is worth starting. */
export function perimeterPlansKept(fabric: Readonly<VectorFabric> | undefined): boolean {
  const districts = Object.values(fabric?.districts ?? {});
  if (!districts.length) return true;
  const kept = new Set(
    [...streetPlans.current.values(), ...streetPlans.previous.values()].map(p => outlineKeys.get(p))
  );
  return districts.every(d => kept.has(`${d.seed}|${d.parameters.laneWidthMeters}|${d.id}|${d.origin}|${d.outline}`));
}
/** Starts a generation: plans kept from before the previous one are dropped. */
function rotatePlanCache() {
  streetPlans.previous = streetPlans.current;
  streetPlans.current = new Map();
}

/** A district's streets and street blocks, before any street block is laid out. */
export interface PerimeterStreetPlan {
  districtId: string;
  outline: Point[];
  boundaries: VectorFabricDistrict["boundaries"];
  streets: InfillLane[];
  cells: OrganicStreetCell[];
}
/** One street block with the district streets near it, by their index in the district. */
export interface PerimeterCellJob {
  districtId: string;
  cell: OrganicStreetCell;
  nearby: { index: number; street: InfillLane }[];
}
export interface PerimeterCellResult {
  cell: CellPlan;
  blocks: VectorBlock[];
  houses: VectorPerimeterPlan["houses"];
}

/** First step of a district: CE's perimeter streets and street blocks. Pure in its arguments. */
export function planPerimeterStreets(context: PerimeterPlanContext, job: PerimeterDistrictJob): PerimeterStreetPlan {
  let roadIndex = roadIndices.get(context);
  if (!roadIndex) {
    // Bounding boxes only narrow candidates; the original per-road tests and road order still decide.
    roadIndex = new RBush();
    roadIndex.load(context.roads.map((r, index) => ({ ...boxOf(r.points), index })));
    roadIndices.set(context, roadIndex);
  }
  const index = roadIndex,
    roadsNear = (p: Point, reach: number) =>
      index
        .search({ minX: p[0] - reach, minY: p[1] - reach, maxX: p[0] + reach, maxY: p[1] + reach })
        .sort((a, b) => a.index - b.index)
        .map(item => context.roads[item.index]);
  const { districtId, outline } = job;
  const fullBoundaries = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length],
      mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const road = roadsNear(mid, context.frontageReach).find(
      p => nearestOnPolyline(mid, p.points).dist <= p.frontage + 0.1
    );
    const neighbour = !road ? job.neighbours?.find(n => n.edge === i) : undefined;
    // A street shared with the district across a slit: kept by one, fronted by the other.
    if (neighbour && !neighbour.keep)
      return { a, b, feature: true, barrier: false, setback: ROAD_FACADE_CLEARANCE_METERS };
    return {
      a,
      b,
      feature: !!road,
      barrier: !road,
      setback: road ? ROAD_FACADE_CLEARANCE_METERS : 3,
      ...(neighbour || (!road && job.facilitySides?.includes(i)) ? { shared: true } : {})
    };
  });
  const boundaries = fullBoundaries.map(b => ({ feature: b.feature, barrier: b.barrier, setback: b.setback })),
    key = streetPlanKey(context, job, boundaries),
    known = streetPlans.current.get(key) ?? streetPlans.previous.get(key);
  if (known) {
    keepStreetPlan(context, key, known);
    return known;
  }
  // Classic keeps the district whole: the mesh editor fills each block by its own rows and lanes, with no
  // organic streets between them.
  const plan = context.classic
    ? { streets: [], cells: [{ id: `${districtId}:classic`, ring: outline, boundaries: fullBoundaries }] }
    : planOrganicStreetCells(
        districtFace(districtId),
        outline,
        fullBoundaries,
        ceParameters(context),
        context.seed,
        context.burgage
          ? {
              ...ceContext(context),
              // Burgage street blocks are two plot depths across (plan §5.3).
              streetCellMeters: burgageStreetCellMeters(
                context.burgage,
                burgageSetting(context.burgage, polygonCentroid(outline))
              )
            }
          : ceContext(context)
      );
  const result: PerimeterStreetPlan = {
    districtId,
    outline,
    boundaries,
    // The CE street plan lists some streets twice (in the fixed inputs, 61 of 355 at 1,000 people). The mesh
    // editor never noticed; saved records would store, draw and measure them twice.
    streets: recordableFabricLines(withoutRepeatedStreets(plan.streets), roundedOrigin(outline)),
    cells: plan.cells
  };
  keepStreetPlan(context, key, result);
  return result;
}

/** Street-block jobs of every district, in district then street-block order. */
export function perimeterCellJobs(context: PerimeterPlanContext, plans: PerimeterStreetPlan[]): PerimeterCellJob[] {
  const reach = Math.max(COARSE_STREET_WIDTH_METERS, context.laneWidthMeters) + 1;
  return plans.flatMap(plan => {
    const streetIndex = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; index: number }>();
    streetIndex.load(plan.streets.map((l, index) => ({ ...boxOf(l.points), index })));
    return plan.cells.map(cell => ({
      districtId: plan.districtId,
      cell,
      nearby: streetIndex
        .search(boxOf(cell.ring, reach))
        .sort((a, b) => a.index - b.index)
        .map(item => ({ index: item.index, street: plan.streets[item.index] }))
    }));
  });
}

/** Second step: one street block's lanes, parcels and candidate lots on its own random stream. Pure. */
export function planPerimeterCell(context: PerimeterPlanContext, job: PerimeterCellJob): PerimeterCellResult {
  const key = planKey(context),
    nearbyKey = job.nearby.map(n => n.index).join(","),
    known = cellResults.get(job.cell);
  // The cell object itself comes from a cached street plan, so its ring and district streets are unchanged.
  if (known && known.key === key && known.nearby === nearbyKey) return freshCell(known.result);
  const result = computePerimeterCell(context, job);
  cellResults.set(job.cell, { key, nearby: nearbyKey, result });
  return freshCell(result);
}
/** A copy whose parts that joining and adoption extend are new arrays; everything else stays shared. */
const freshCell = (r: PerimeterCellResult): PerimeterCellResult => ({
  cell: { ...r.cell, lanes: [...r.cell.lanes], attachments: [...r.cell.attachments], mouths: [] },
  blocks: [...r.blocks],
  houses: [...r.houses]
});
function computePerimeterCell(context: PerimeterPlanContext, job: PerimeterCellJob): PerimeterCellResult {
  if (context.burgage) return computeBurgageCell(context, context.burgage, job);
  const { districtId, cell, nearby } = job,
    local = context.classic
      ? buildPerimeterBlocks(
          districtFace(districtId),
          cell.ring,
          cell.boundaries,
          ceParameters(context),
          context.seed,
          true,
          true
        )
      : buildOrganicStreetCell(
          districtFace(districtId),
          cell,
          ceParameters(context),
          context.seed,
          ceContext(context),
          nearby.map(n => n.street)
        );
  const lanes = recordableFabricLines(
    local.lanes.map(l => ({ points: l.points, widthMeters: l.widthMeters })),
    roundedOrigin(cell.ring)
  );
  const attachments: CellPlan["attachments"] = [];
  lanes.forEach((lane, laneIndex) => {
    for (const end of [0, 1] as const) {
      const p = end === 0 ? lane.points[0] : lane.points.at(-1)!;
      // Lane ends lie on the block, so every street within 0.1 mm is among the nearby streets.
      const street = nearby.find(n => nearestOnPolyline(p, n.street.points).dist <= 1e-4);
      if (street)
        attachments.push({ lane: laneIndex, end, street: street.index, t: lineParameter(street.street.points, p) });
    }
  });
  return {
    cell: {
      id: cell.id,
      districtId,
      ring: cell.ring,
      lanes,
      attachments,
      mouths: [],
      ...(local.plots?.length ? { plots: local.plots.map(p => ({ ...p, kind: "plot" as const })) } : {})
    },
    blocks: local.blocks.map((outer, i) => ({
      id: `${cell.id}:parcel:${i}`,
      outer,
      holes: [],
      areaMeters2: regionArea({ outer, holes: [] }),
      frontage: [],
      reachable: true
    })),
    houses: [
      ...local.buildings.map(b => ({
        cellId: cell.id,
        districtId,
        polygon: b.polygon,
        draw: b.occupancyDraw ?? growthRandom(JSON.stringify(b.polygon))
      })),
      ...(local.rearBuildings ?? []).map(b => ({
        cellId: cell.id,
        districtId,
        polygon: b.polygon,
        draw: 0.5 + 0.5 * (b.occupancyDraw ?? growthRandom(JSON.stringify(b.polygon))),
        rear: true as const
      }))
    ]
  };
}

/** One street block of burgage plots: its lanes, plots and house fronts (plan §5). */
function computeBurgageCell(
  context: PerimeterPlanContext,
  burgage: BurgagePlanContext,
  job: PerimeterCellJob
): PerimeterCellResult {
  const { districtId, cell, nearby } = job,
    local = burgagePerimeterCell(
      burgage,
      cell,
      context.seed,
      context.laneWidthMeters,
      nearby.map(n => n.street)
    );
  const lanes = recordableFabricLines(local.lanes, roundedOrigin(cell.ring));
  const attachments: CellPlan["attachments"] = [];
  lanes.forEach((lane, laneIndex) => {
    for (const end of [0, 1] as const) {
      const p = end === 0 ? lane.points[0] : lane.points.at(-1)!;
      const street = nearby.find(n => nearestOnPolyline(p, n.street.points).dist <= 1e-4);
      if (street)
        attachments.push({ lane: laneIndex, end, street: street.index, t: lineParameter(street.street.points, p) });
    }
  });
  // In whole centimetres, as the houses on them are recorded: their shared edges then coincide exactly, and the
  // residual land's clipping does not meet two edges a few millimetres apart.
  const parcel = (ring: Point[], id: string): VectorBlock => {
    const outer = ring.map((p): Point => [Math.round(p[0] * 100) / 100 || 0, Math.round(p[1] * 100) / 100 || 0]);
    return {
      id,
      outer,
      holes: [],
      areaMeters2: regionArea({ outer, holes: [] }),
      frontage: [],
      reachable: true
    };
  };
  return {
    cell: {
      id: cell.id,
      districtId,
      ring: cell.ring,
      lanes,
      attachments,
      mouths: [],
      plots: local.plots,
      ...(local.drains.length ? { drains: local.drains } : {})
    },
    // The plots and the open ground are the street block's parcels: what no house covers is yard and garden.
    // Clipping can leave a ring a validated block refuses (a repeated or collinear point); that land is left out.
    blocks: [
      // Named as compact parcels are (`<street block>:parcel:<n>`): the wards, the parks and the facilities' barred
      // blocks find their street block from that name (`streetBlockOf`).
      ...local.plots.map((p, i) => parcel(p.ring, `${cell.id}:parcel:${i}`)),
      ...local.open.map((ring, i) => parcel(ring, `${cell.id}:parcel:${local.plots.length + i}`))
    ].filter(b => simpleContour(b.outer, true) && b.areaMeters2 > 1e-6),
    houses: [
      ...local.houses.map(polygon => ({
        cellId: cell.id,
        districtId,
        polygon,
        draw: growthRandom(JSON.stringify(polygon))
      })),
      // Rear houses draw in the upper half: their recorded draw orders them among themselves.
      ...local.rearHouses.map(polygon => ({
        cellId: cell.id,
        districtId,
        polygon,
        draw: 0.5 + 0.5 * growthRandom(JSON.stringify(polygon)),
        rear: true as const
      }))
    ]
  };
}

/** A district's plan from its streets and its street blocks' results in street-block order. */
export function assemblePerimeterDistrict(
  plan: PerimeterStreetPlan,
  cells: PerimeterCellResult[]
): PerimeterDistrictResult {
  return {
    district: {
      id: plan.districtId,
      outline: plan.outline,
      boundaries: plan.boundaries,
      streets: plan.streets.map(l => ({ points: l.points, widthMeters: l.widthMeters })),
      mouths: [],
      cells: cells.map(c => c.cell)
    },
    blocks: cells.flatMap(c => c.blocks),
    houses: cells.flatMap(c => c.houses)
  };
}

/** Work a generation hands out: district streets first, then every street block. Both are pure in their
 * arguments and answered in job order, so where they run never changes the document. */
export type PerimeterRequest =
  | { kind: "streets"; context: PerimeterPlanContext; jobs: PerimeterDistrictJob[] }
  | { kind: "cells"; context: PerimeterPlanContext; jobs: PerimeterCellJob[] };
/** Answers a request here; workers call the same function. */
export function planPerimeterRequest(request: PerimeterRequest): PerimeterStreetPlan[] | PerimeterCellResult[] {
  if (request.kind === "streets") rotatePlanCache();
  return request.kind === "streets"
    ? request.jobs.map(job => planPerimeterStreets(request.context, job))
    : request.jobs.map(job => planPerimeterCell(request.context, job));
}

/** Area used to balance work across workers: the district outline or the street-block ring. */
export function perimeterJobArea(request: PerimeterRequest, index: number): number {
  const ring = request.kind === "streets" ? request.jobs[index].outline : request.jobs[index].cell.ring;
  return (
    Math.abs(
      ring.reduce((sum, p, i) => sum + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)
    ) / 2
  );
}

/** Both steps of one district in place. */
export function planPerimeterDistrict(
  context: PerimeterPlanContext,
  job: PerimeterDistrictJob
): PerimeterDistrictResult {
  const streets = planPerimeterStreets(context, job);
  return assemblePerimeterDistrict(
    streets,
    perimeterCellJobs(context, [streets]).map(cell => planPerimeterCell(context, cell))
  );
}

/** District results from street plans and the flat list of street-block results, both in order. */
export function assemblePerimeterDistricts(
  plans: PerimeterStreetPlan[],
  cells: PerimeterCellResult[]
): PerimeterDistrictResult[] {
  let at = 0;
  return plans.map(plan => {
    const own = cells.slice(at, at + plan.cells.length);
    at += plan.cells.length;
    return assemblePerimeterDistrict(plan, own);
  });
}

/** CE's coarse-district layout for every reachable skeleton block, kept as district and street-block plans.
 * Generated streets and lanes never become `VectorPath`s; their ends on main roads become explicit mouths. */
export function planVectorPerimeter(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  settings: VectorUrbanSettings
): VectorPerimeterPlan {
  const { context, jobs } = perimeterJobs(doc, blocks, settings);
  return joinPerimeterPlan(
    doc,
    jobs.map(job => planPerimeterDistrict(context, job)),
    settings
  );
}

/** Joins district plans, in job order, to the road graph: street and lane ends on a main road get mouths. */
export function joinPerimeterPlan(
  doc: VectorCityDocument,
  districts: PerimeterDistrictResult[],
  settings: VectorUrbanSettings,
  /** Roads the user made of the plan's own lines (`plannedRoads`). */
  own: ReadonlySet<string> = new Set()
): VectorPerimeterPlan {
  const primary = plannedRoads(doc, own);
  const primarySamples = primary.map(path => ({ path, points: samplePath(path).map(p => p.point) }));
  const primaryIndex = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; index: number }>();
  primaryIndex.load(primarySamples.map((r, index) => ({ ...boxOf(r.points), index })));
  const roadsNear = (p: Point, reach: number) =>
    primaryIndex
      .search({ minX: p[0] - reach, minY: p[1] - reach, maxX: p[0] + reach, maxY: p[1] + reach })
      .sort((a, b) => a.index - b.index)
      .map(item => primarySamples[item.index]);
  const endpointReach =
    Math.max(0, ...primary.map(p => Math.max(p.width.leftMeters, p.width.rightMeters))) +
    settings.laneWidthMeters / 2 +
    0.7 +
    1e-6;
  const water = allVectorWater(doc);
  const result: VectorPerimeterPlan = {
    districts: districts.map(d => d.district),
    houses: districts.flatMap(d => d.houses),
    blocks: districts.flatMap(d => d.blocks),
    laneWidthMeters: settings.laneWidthMeters,
    ...(isBurgageFabric(settings.plotFabric) ? { plotFabric: settings.plotFabric } : {}),
    ...(settings.plotFabric === "compact-medium" ||
    isCompactV2Fabric(settings.plotFabric) ||
    isSubdividedFabric(settings.plotFabric)
      ? { compactFabric: settings.plotFabric }
      : {})
  };
  // Street and lane ends on a main road join it through an explicit node. A short connector closes any gap.
  const joiner = createGenerationJoiner(doc);
  const mouth = (p: Point): { target: Point; nodeId: string } | undefined => {
    const road = roadsNear(p, endpointReach)
      .map(r => ({ ...r, near: nearestOnPolyline(p, r.points) }))
      .sort((a, b) => a.near.dist - b.near.dist)[0];
    if (
      !road ||
      road.near.dist >
        Math.max(road.path.width.leftMeters, road.path.width.rightMeters) + settings.laneWidthMeters / 2 + 0.7
    )
      return;
    const anchor = nearestRoadAnchor(road.path, p),
      target = evaluateAnchor(road.path, anchor);
    if (
      Object.values(doc.connections.gates).some(g => {
        const center = evaluateAnchor(doc.paths[g.wallPathId], g.anchor);
        return Math.hypot(target[0] - center[0], target[1] - center[1]) < g.widthMeters * 2;
      })
    )
      return;
    if (Math.hypot(target[0] - p[0], target[1] - p[1]) >= 1e-6) {
      const connector = {
        id: "connector",
        revision: 0,
        role: "road" as const,
        origin: "automatic" as const,
        editPolicy: "editable" as const,
        source: curveSource([p, target], "polyline", false),
        width: { leftMeters: settings.laneWidthMeters / 2, rightMeters: settings.laneWidthMeters / 2, stations: [] }
      };
      if (regionsOverlap([pathSurface(connector)], water, 1e-5)) return;
    }
    return { target, nodeId: joiner.ensure(anchor) };
  };
  const join = (lines: FabricLine[], origin: Point, add: (index: number, end: 0 | 1, nodeId: string) => void) => {
    const count = lines.length;
    for (let i = 0; i < count; i++)
      for (const end of [0, 1] as const) {
        const p = end === 0 ? lines[i].points[0] : lines[i].points.at(-1)!,
          joined = mouth(p);
        if (!joined) continue;
        // Skip a connector whose endpoints collapse to the same centimetre quantum when packed.
        if (
          Math.hypot(joined.target[0] - p[0], joined.target[1] - p[1]) < 1e-6 ||
          !recordableLinePoints([p, joined.target], origin)
        )
          add(i, end, joined.nodeId);
        else {
          lines.push({ points: [p, joined.target], widthMeters: settings.laneWidthMeters });
          add(lines.length - 1, 1, joined.nodeId);
        }
      }
  };
  for (const district of result.districts) {
    join(district.streets, roundedOrigin(district.outline), (street, end, nodeId) =>
      district.mouths.push({ street, end, nodeId })
    );
    for (const cell of district.cells)
      join(cell.lanes, roundedOrigin(cell.ring), (lane, end, nodeId) => cell.mouths.push({ lane, end, nodeId }));
  }
  return result;
}

/** Streets in order, without any street lying wholly on an earlier one (5 cm). Partial overlaps stay. */
function withoutRepeatedStreets<T extends { points: Point[] }>(streets: T[]): T[] {
  const kept: T[] = [],
    index = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; points: Point[] }>();
  for (const street of streets) {
    const near = index.search(boxOf(street.points, 0.05)).map(item => item.points),
      covered = (p: Point) => near.some(points => nearestOnPolyline(p, points).dist <= 0.05);
    let repeated = near.length > 0;
    for (let i = 1; repeated && i < street.points.length; i++) {
      const a = street.points[i - 1],
        b = street.points[i],
        n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
      for (let k = 0; repeated && k <= n; k++)
        repeated = covered([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    if (repeated) continue;
    kept.push(street);
    index.insert({ ...boxOf(street.points), points: street.points });
  }
  return kept;
}

/** Whether the record can keep a street block's outline at centimetre precision; one it cannot holds no house, and
 * its lanes are not recorded (`placeVectorPerimeterHouses`). */
export function recordableCellRing(ring: Point[]): boolean {
  return !!packedRing(ring, roundedOrigin(ring));
}

/** Largest share of a lot that may be trimmed away where it overlaps an adopted neighbour. */
const MAX_SLIVER_SHARE = 0.02;

const roundedOrigin = (points: Point[]): Point => {
  const c = polygonCentroid(points);
  return [Math.round(c[0]) || 0, Math.round(c[1]) || 0];
};
/**
 * Polyline keeping original float endpoints while dropping vertices that collapse onto the previous vertex when
 * quantized to centimetres relative to `origin`. Returns undefined when fewer than 2 distinct quantized vertices remain.
 */
export function recordableLinePoints(points: Point[], origin: Point): Point[] | undefined {
  if (points.length < 2) return undefined;
  const packed = packPoints(points, origin),
    keptPoints: Point[] = [],
    keptPacked: [number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    const qx = packed[2 * i],
      qy = packed[2 * i + 1],
      prev = keptPacked.at(-1);
    if (prev && prev[0] === qx && prev[1] === qy) {
      // Preserve the exact final endpoint coordinates when the last vertex collapses into the penultimate one.
      if (i === points.length - 1 && keptPoints.length >= 2) keptPoints[keptPoints.length - 1] = points[i];
      continue;
    }
    keptPoints.push(points[i]);
    keptPacked.push([qx, qy]);
  }
  return keptPoints.length >= 2 ? keptPoints : undefined;
}
function recordableFabricLines<T extends { points: Point[] }>(lines: T[], origin: Point): T[] {
  const out: T[] = [];
  for (const line of lines) {
    const points = recordableLinePoints(line.points, origin);
    if (points) out.push({ ...line, points });
  }
  return out;
}
/** Packed ring without repeated points, or undefined when rounding to centimetres breaks it. */
function packedRing(points: Point[], origin: Point): number[] | undefined {
  const packed = packPoints(points, origin),
    kept: number[] = [];
  for (let i = 0; i < packed.length; i += 2) {
    const n = kept.length;
    if (n >= 2 && kept[n - 2] === packed[i] && kept[n - 1] === packed[i + 1]) continue;
    kept.push(packed[i], packed[i + 1]);
  }
  while (kept.length >= 4 && kept[0] === kept.at(-2) && kept[1] === kept.at(-1)) kept.splice(-2, 2);
  if (kept.length < 6 || !isSimplePolygon(unpackPoints(kept, origin), 1e-12)) return;
  return kept;
}

/** A street block's burgage plots as the record keeps them; a plot that rounding breaks is left out. */
function packedPlots(
  plots: NonNullable<CellPlan["plots"]>,
  origin: Point,
  drains: CellPlan["drains"]
): NonNullable<VectorFabricCell["plots"]> {
  const venelles = drains?.length ? recordableFabricLines(drains, origin) : [];
  const out: NonNullable<VectorFabricCell["plots"]> = {
    offsets: [],
    coords: [],
    fronts: [],
    ...(venelles.length ? { venelles: packLines(venelles, origin) } : {})
  };
  for (const plot of plots) {
    const ring = packedRing(plot.ring, origin);
    if (!ring) continue;
    out.offsets.push(out.coords.length / 2);
    out.coords.push(...ring);
    out.fronts.push(...packPoints(plot.front, origin));
  }
  return out;
}

/** The share of a lot, and the least area, a facility standing across it must leave for a house. */
export const FACILITY_CUT_KEEP = 0.5,
  FACILITY_CUT_MIN_M2 = 15,
  /** Area the rest of a cut lot may give up to become a rectangle. */
  FACILITY_CUT_SQUARING_LOSS = 0.15;
/**
 * The house a facility leaves of a lot it stands across: the rest becomes a house only as a rectangle, since an L or
 * a wedge beside the facility would be drawn as a squashed flat-roofed block (pre-acceptance U3). A four-sided rest
 * gives the rectangle inscribed in it, of at least half the lot and 15 m².
 */
export function restRectangle(rest: Point[], lotArea: number): Point[] | undefined {
  const quad = withoutStraightVertices(rest),
    square = quad.length === 4 ? squaredLot(quad, FACILITY_CUT_SQUARING_LOSS) : quad;
  if (square === quad || Math.abs(polygonArea(square)) < Math.max(FACILITY_CUT_MIN_M2, lotArea * FACILITY_CUT_KEEP))
    return undefined;
  return square;
}
/** The ring without vertices lying within 10 cm of the line through their neighbours. */
function withoutStraightVertices(ring: Point[]): Point[] {
  let out = ring.slice();
  for (let changed = true; changed && out.length > 3; ) {
    changed = false;
    for (let i = 0; i < out.length && out.length > 3; i++) {
      const a = out[(i + out.length - 1) % out.length],
        p = out[i],
        b = out[(i + 1) % out.length],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l < 0.1) {
        out = out.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}
/** An occupied outline 2 cm wider all round. */
function grownCutter(polygon: VectorPolygon): VectorPolygon {
  try {
    const grown = [offsetRing(polygon.outer, 0.02), offsetRing(polygon.outer, -0.02)].sort(
      (a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a))
    )[0];
    return { outer: grown, holes: [] };
  } catch {
    // An outline the offset cannot take (a near-degenerate corner) is used as it is.
    return polygon;
  }
}
/** Area a near-rectangular lot may give up to be squared (v17). */
const SQUARING_LOSS = 0.03;
/**
 * A four-sided lot within `SQUARING_LOSS` of a rectangle becomes the rectangle inscribed in it, square to its
 * longest side: block subdivision leaves lots a little skewed, and only a right-angled house takes the detailed
 * regional model (chimneys, quoins). The rectangle lies inside the lot, so no neighbour or street is touched.
 * Other lots are kept as drawn.
 */
export function squaredLot(polygon: Point[], maxLoss = SQUARING_LOSS): Point[] {
  if (polygon.length !== 4) return polygon;
  let longest = 0,
    axis: Point = [1, 0];
  for (let i = 0; i < 4; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % 4],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length > longest) {
      longest = length;
      axis = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    }
  }
  const normal: Point = [-axis[1], axis[0]],
    u = polygon.map(p => p[0] * axis[0] + p[1] * axis[1]),
    v = polygon.map(p => p[0] * normal[0] + p[1] * normal[1]),
    byU = [...u].sort((a, b) => a - b),
    byV = [...v].sort((a, b) => a - b),
    // The inner extremes: the second-lowest and second-highest coordinate on each axis.
    [u0, u1, v0, v1] = [byU[1], byU[2], byV[1], byV[2]];
  if (!(u1 - u0 > 1 && v1 - v0 > 1)) return polygon;
  const corners: Point[] = [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1]
  ].map(([a, b]) => [a * axis[0] + b * normal[0], a * axis[1] + b * normal[1]]);
  const area = Math.abs(polygonArea(polygon)),
    kept = (u1 - u0) * (v1 - v0);
  if (kept < area * (1 - maxLoss) || kept > area * (1 + 1e-9)) return polygon;
  if (!corners.every(c => pointInPolygon(c, polygon) || nearestOnPolyline(c, [...polygon, polygon[0]]).dist < 1e-6))
    return polygon;
  // Keep the lot's winding.
  return Math.sign(polygonArea(corners)) === Math.sign(polygonArea(polygon)) ? corners : corners.reverse();
}

/** Adopt houses in CE occupancy-draw order until the dwellings are met, and save every planned district and
 * street block as fabric records. Houses are site, footprint and reservation at once. */
type OccupiedIndex = RBush<{ minX: number; minY: number; maxX: number; maxY: number; polygon: VectorPolygon }>;
/** Lot fits of cached plan houses, by the occupied sites near the lot when it was fitted. */
const lotFits = new WeakMap<object, { key: string; fit?: { ring: number[]; polygon: Point[] } }>();
/** The lot as adopted: whole, trimmed of slivers shared with occupied land, or undefined when it does not fit.
 * Pure in the lot and the sites near it, so a lot whose surroundings are unchanged reuses its last fit. */
function fittedLot(
  house: VectorPerimeterPlan["houses"][number],
  origin: Point,
  occupied: OccupiedIndex,
  /** Facility outlines: a lot they cut keeps the rest of itself (pre-acceptance U3). */
  cutters: ReadonlySet<VectorPolygon> = new Set()
): { ring: number[]; polygon: Point[] } | undefined {
  const first = packedRing(house.polygon, origin);
  if (!first) return undefined;
  const whole = unpackPoints(first, origin),
    near = occupied.search(boxOf(whole)).map(o => o.polygon),
    key = `${origin}|${JSON.stringify(near)}|${near.map(n => (cutters.has(n) ? 1 : 0)).join("")}`,
    known = lotFits.get(house);
  if (known?.key === key) return known.fit;
  const fit = fitLot(first, whole, origin, near, cutters);
  lotFits.set(house, { key, fit });
  return fit;
}
function fitLot(
  first: number[],
  whole: Point[],
  origin: Point,
  near: VectorPolygon[],
  cutters: ReadonlySet<VectorPolygon>
): { ring: number[]; polygon: Point[] } | undefined {
  const site = { outer: whole, holes: [] },
    overlapping = near.filter(o => regionsOverlap([site], [o], 1e-5));
  if (!overlapping.length) return { ring: first, polygon: whole };
  // A lot a facility stands across keeps the rest of itself as a house lot, so the house closes up against the
  // facility's wall: at least half the lot and 15 m², in one piece.
  if (overlapping.some(o => cutters.has(o))) {
    const before = regionArea(site),
      // The facility's outline is widened by 2 cm, so the rest, rounded to the centimetre, still keeps off it.
      rest = regionBoolean(
        [site],
        overlapping.map(o => (cutters.has(o) ? grownCutter(o) : o)),
        "difference"
      ).filter(r => regionArea(r) > 0.05);
    if (rest.length !== 1 || rest[0].holes.length || !simpleContour(rest[0].outer, true)) return undefined;
    const area = regionArea(rest[0]);
    if (area < Math.max(FACILITY_CUT_MIN_M2, before * FACILITY_CUT_KEEP)) return undefined;
    const square = restRectangle(rest[0].outer, before);
    if (!square) return undefined;
    const ring = packedRing(square, origin);
    if (!ring) return undefined;
    const polygon = unpackPoints(ring, origin),
      kept = { outer: polygon, holes: [] };
    // Rounded to the centimetre, the rest must still keep off every site near it.
    if (near.some(o => regionsOverlap([kept], [o], 1e-5))) return undefined;
    return { ring, polygon };
  }
  // CE lots overlap their neighbours by slivers. Trimming the sliver keeps the row closed; a lot that loses
  // more than a sliver stays unbuilt, so no house ever shares land with another.
  const before = regionArea(site),
    trimmed = regionBoolean([site], overlapping, "difference");
  const kept = trimmed.length === 1 && !trimmed[0].holes.length ? packedRing(trimmed[0].outer, origin) : undefined;
  if (!kept) return undefined;
  const next = unpackPoints(kept, origin),
    trimmedSite = { outer: next, holes: [] };
  if (regionArea(trimmedSite) < before * (1 - MAX_SLIVER_SHARE)) return undefined;
  // The trimmed lot lies inside the whole one, so every site that can touch it is among `near`.
  const box = boxOf(next);
  if (near.some(o => boxesMeet(boxOf(o.outer), box) && regionsOverlap([trimmedSite], [o], 1e-5))) {
    // Rounded to the centimetre, the trimmed lot can still lap a neighbour by a sliver: trim it once more against
    // the neighbours widened by 2 cm (pre-acceptance U3: one lot in seven stayed empty for this alone).
    const again = regionBoolean([site], overlapping.map(grownCutter), "difference"),
      ring = again.length === 1 && !again[0].holes.length ? packedRing(again[0].outer, origin) : undefined;
    if (!ring) return undefined;
    const polygon = unpackPoints(ring, origin),
      retried = { outer: polygon, holes: [] };
    if (regionArea(retried) < before * (1 - MAX_SLIVER_SHARE)) return undefined;
    if (near.some(o => regionsOverlap([retried], [o], 1e-5))) return undefined;
    return { ring, polygon };
  }
  return { ring: kept, polygon: next };
}
const boxesMeet = (a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>) =>
  a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;

/** Share of a lot's place in the build order given by its distance from the town centre rather than its draw. */
export const CENTRE_WEIGHT = 0.6;

/**
 * The door of a house on a burgage plot (docs/plan/ce-burgage-plot-fabric.md §5.4): the front house opens onto the
 * plot's street, from its side facing the plot's front. A house behind it (a rear house, a dense plot's range) has no
 * street of its own: it opens onto the court towards the front, and its access is the plot's front on the street,
 * reached through the front house or the side passage, as Lübeck's Buden through the Gänge broken through the front
 * houses, or the Scottish backlands through their closes. Undefined off a plot, or when no street line lies along the
 * plot's front.
 */
function crossesOtherPlots(from: Point, to: Point, others: readonly NonNullable<CellPlan["plots"]>[number][]): boolean {
  return others.some(
    p =>
      pointInPolygon(to, p.ring) ||
      p.ring.some((a, i) => {
        const hit = segmentSegmentHit(from, to, a, p.ring[(i + 1) % p.ring.length]);
        return !!hit && hit.t > 0.02 && hit.t < 0.98;
      })
  );
}

function plotEntrance(
  polygon: Point[],
  plots: NonNullable<CellPlan["plots"]> | undefined,
  lines: RBush<{ minX: number; minY: number; maxX: number; maxY: number; points: Point[] }>
): { from: Point; to: Point; distance: number } | undefined {
  if (!plots) return;
  const centre = polygonCentroid(polygon),
    plot = plots.find(p => pointInPolygon(centre, p.ring));
  if (!plot) return;
  const [a, b] = plot.front,
    mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    others = plots.filter(p => p !== plot);
  // The middle of the house side nearest the plot's front.
  let door: Point | undefined,
    gap = Infinity;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length],
      m: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
      d = nearestOnPolyline(m, [a, b]).dist;
    if (d < gap) {
      gap = d;
      door = m;
    }
  });
  const frontFallback = (): { from: Point; to: Point; distance: number } | undefined => {
    if (!door) return;
    // Stay inside this plot by opening onto its own front boundary (e.g. facing an open court/yard)
    // rather than letting the generic fallback route straight across a neighbour's plot.
    const candidates: Point[] = [
      nearestOnPolyline(door, [a, b]).point,
      mid,
      ...[0.25, 0.75].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as Point)
    ];
    for (const to of candidates) {
      if (!crossesOtherPlots(door, to, others))
        return { from: door, to, distance: Math.hypot(to[0] - door[0], to[1] - door[1]) };
    }
    return undefined;
  };
  // The street the plot fronts: the line nearest the middle of its front.
  const street = lines
    .search(boxOf([mid], PLOT_STREET_REACH_METERS))
    .map(item => ({ points: item.points, hit: nearestOnPolyline(mid, item.points) }))
    .sort((x, y) => x.hit.dist - y.hit.dist)[0];
  if (!street || street.hit.dist > PLOT_STREET_REACH_METERS)
    return openPlotEntrance(polygon, plot, plots, lines) ?? frontFallback();
  if (!door) return;
  // A front house (its side on the plot's front) steps straight out onto that street; a house behind it reaches
  // the street at the middle of the plot's front.
  const target = gap <= PLOT_FRONT_METERS ? nearestOnPolyline(door, street.points).point : street.hit.point;
  if (!crossesOtherPlots(door, target, others))
    return { from: door, to: target, distance: Math.hypot(target[0] - door[0], target[1] - door[1]) };
  // A bent or tapered plot's straight line to the front midpoint can clip a neighbour's plot or house.
  // Try other points along this plot's front onto the same street, then fall back to any non-crossing open side.
  let best: { from: Point; to: Point; distance: number } | undefined;
  const frontCandidates: Point[] = [
    nearestOnPolyline(door, [a, b]).point,
    ...[0.2, 0.35, 0.5, 0.65, 0.8].map(t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as Point)
  ];
  for (const fp of frontCandidates) {
    const to = nearestOnPolyline(fp, street.points).point;
    if (crossesOtherPlots(door, to, others)) continue;
    const distance = Math.hypot(to[0] - door[0], to[1] - door[1]);
    if (!best || distance < best.distance) best = { from: door, to, distance };
  }
  if (best) return best;
  return (
    openPlotEntrance(polygon, plot, plots, lines) ??
    frontFallback() ?? {
      from: door,
      to: target,
      distance: Math.hypot(target[0] - door[0], target[1] - door[1])
    }
  );
}
/** A house side this near its plot's front is the house's street front. */
const PLOT_FRONT_METERS = 2;
/** A plot's street runs at most this far from the middle of its front (the street's half width and the setback). */
const PLOT_STREET_REACH_METERS = 6;
/** A plot with no street along its front reaches a line at most this far. */
const PLOT_OPEN_REACH_METERS = 30;

/**
 * A plot whose front has no street along it (a square, a quay, or a strip the burgage layout fronted onto open
 * ground): the house opens from whichever side reaches a line soonest without crossing another plot.
 */
function openPlotEntrance(
  polygon: Point[],
  plot: NonNullable<CellPlan["plots"]>[number],
  plots: NonNullable<CellPlan["plots"]>,
  lines: RBush<{ minX: number; minY: number; maxX: number; maxY: number; points: Point[] }>
): { from: Point; to: Point; distance: number } | undefined {
  const others = plots.filter(p => p !== plot),
    crosses = (from: Point, to: Point) => crossesOtherPlots(from, to, others),
    near = lines.search(boxOf(polygon, PLOT_OPEN_REACH_METERS)).map(item => item.points);
  let best: { from: Point; to: Point; distance: number } | undefined;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length],
      from: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const points of near) {
      const hit = nearestOnPolyline(from, points);
      if (hit.dist > PLOT_OPEN_REACH_METERS || (best && hit.dist >= best.distance) || crosses(from, hit.point))
        continue;
      best = { from, to: hit.point, distance: hit.dist };
    }
  });
  return best;
}

/** Minimum area of an empty intramural street block whose perimeter streets are kept (e.g. parks, plazas).
 * Smaller empty slivers come from corridor-offset splits and hold no buildings, facilities, or parks. */
const MIN_OPEN_CELL_AREA_M2 = 100;

/** Drop district streets that serve no meaningful street block, building entrance, detached line, or road-graph
 * connection. Returns the kept streets, remapped mouths, and old-to-new street index map. */
/** How far a lane end may sit from another lane's side and still meet it (metres). */
const T_JUNCTION_TOLERANCE_M = 1.5;

export function pruneUnusedDistrictStreets(
  streets: FabricLine[],
  mouths: { street: number; end: 0 | 1; nodeId: string }[],
  meaningfulCells: readonly CellPlan[],
  requiredIndices: ReadonlySet<number>
): {
  streets: FabricLine[];
  mouths: { street: number; end: 0 | 1; nodeId: string }[];
  oldToNew: Map<number, number>;
} {
  if (!streets.length) return { streets, mouths, oldToNew: new Map() };
  const req = new Set<number>(requiredIndices);
  for (const cell of meaningfulCells) {
    for (const a of cell.attachments) req.add(a.street);
    const closed = [...cell.ring, cell.ring[0]];
    const ringBox = boxOf(cell.ring, 1);
    for (let i = 0; i < streets.length; i++) {
      if (req.has(i)) continue;
      const pts = streets[i].points;
      const sBox = boxOf(pts);
      if (sBox.maxX < ringBox.minX || sBox.minX > ringBox.maxX || sBox.maxY < ringBox.minY || sBox.minY > ringBox.maxY)
        continue;
      let along = false;
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1],
          b = pts[k],
          len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const p1: Point = [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25],
          p2: Point = [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75];
        if (nearestOnPolyline(p1, closed).dist <= 0.6 && nearestOnPolyline(p2, closed).dist <= 0.6) {
          if (len >= 1.2 || (nearestOnPolyline(a, closed).dist <= 0.6 && nearestOnPolyline(b, closed).dist <= 0.6)) {
            along = true;
            break;
          }
        }
      }
      if (along) req.add(i);
    }
  }
  const keep = new Set<number>(req);
  if (keep.size > 0 && keep.size < streets.length) {
    const ptKey = (p: Point) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
    const adj = new Map<string, { to: string; edge: number; len: number }[]>();
    const edgeEndpoints: [string, string][] = [],
      edgeLengths: number[] = [];
    for (let i = 0; i < streets.length; i++) {
      const pts = streets[i].points,
        u = ptKey(pts[0]),
        v = ptKey(pts.at(-1)!);
      edgeEndpoints.push([u, v]);
      let len = 0;
      for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      edgeLengths.push(len);
      const lu = adj.get(u) ?? [];
      lu.push({ to: v, edge: i, len });
      adj.set(u, lu);
      const lv = adj.get(v) ?? [];
      lv.push({ to: u, edge: i, len });
      adj.set(v, lv);
    }
    // Lanes often end on another lane's side (a T-junction) rather than on its end, so link such an
    // end to both ends of the lane it meets; otherwise the graph splits and mouths become unreachable.
    for (let i = 0; i < streets.length; i++) {
      for (const end of [0, 1] as const) {
        const p = end === 0 ? streets[i].points[0] : streets[i].points.at(-1)!,
          u = edgeEndpoints[i][end];
        for (let j = 0; j < streets.length; j++) {
          if (j === i || edgeEndpoints[j].includes(u)) continue;
          if (nearestOnPolyline(p, streets[j].points).dist > T_JUNCTION_TOLERANCE_M) continue;
          for (const v of edgeEndpoints[j]) {
            const link = { to: v, edge: j, len: edgeLengths[j] },
              back = { to: u, edge: j, len: edgeLengths[j] };
            const lu = adj.get(u)!;
            lu.push(link);
            const lv = adj.get(v) ?? [];
            lv.push(back);
            adj.set(v, lv);
          }
        }
      }
    }
    const mouthNodes = new Set<string>();
    for (const m of mouths) {
      const ep = edgeEndpoints[m.street];
      if (ep) mouthNodes.add(m.end === 0 ? ep[0] : ep[1]);
    }
    /** Dijkstra on the full street graph from `sources` to the nearest vertex in `targets`. */
    const connectTo = (sources: ReadonlySet<string>, targets: ReadonlySet<string>) => {
      const dist = new Map<string, number>(),
        prev = new Map<string, { from: string; edge: number }>();
      const queue: { node: string; d: number }[] = [];
      for (const s of sources) {
        dist.set(s, 0);
        queue.push({ node: s, d: 0 });
      }
      while (queue.length) {
        let best = 0;
        for (let k = 1; k < queue.length; k++) if (queue[k].d < queue[best].d) best = k;
        const { node, d } = queue.splice(best, 1)[0];
        if (d > (dist.get(node) ?? Infinity)) continue;
        if (targets.has(node)) {
          let cur = node;
          while (prev.has(cur)) {
            const p = prev.get(cur)!;
            keep.add(p.edge);
            cur = p.from;
          }
          return true;
        }
        for (const nb of adj.get(node) ?? []) {
          const nd = d + (keep.has(nb.edge) ? 0 : nb.len);
          if (nd < (dist.get(nb.to) ?? Infinity)) {
            dist.set(nb.to, nd);
            prev.set(nb.to, { from: node, edge: nb.edge });
            queue.push({ node: nb.to, d: nd });
          }
        }
      }
      return false;
    };
    const seen = new Set<string>();
    const components: Set<string>[] = [];
    for (const ei of req) {
      const start = edgeEndpoints[ei][0];
      if (seen.has(start)) continue;
      const comp = new Set<string>([start]),
        stack = [start];
      while (stack.length) {
        const cur = stack.pop()!;
        seen.add(cur);
        for (const nb of adj.get(cur) ?? []) {
          if (!keep.has(nb.edge) || comp.has(nb.to)) continue;
          comp.add(nb.to);
          stack.push(nb.to);
        }
      }
      components.push(comp);
    }
    if (mouthNodes.size > 0) {
      for (const comp of components) {
        let hasMouth = false;
        for (const n of comp) if (mouthNodes.has(n)) hasMouth = true;
        if (!hasMouth) connectTo(comp, mouthNodes);
      }
    } else if (components.length > 1) {
      const anchored = new Set<string>(components[0]);
      for (let c = 1; c < components.length; c++) {
        if (connectTo(components[c], anchored)) {
          for (const n of components[c]) anchored.add(n);
        }
      }
    }
  }
  const keptIndices = [...keep].sort((a, b) => a - b);
  const oldToNew = new Map<number, number>();
  const prunedStreets: FabricLine[] = [];
  for (const oldIdx of keptIndices) {
    oldToNew.set(oldIdx, prunedStreets.length);
    prunedStreets.push(streets[oldIdx]);
  }
  // A connecting path may reach a mouth's node along a different street than the one the mouth
  // names; move such a mouth onto a kept street ending at the same node instead of dropping it.
  const endKey = (p: Point) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
  const seenMouths = new Set<string>();
  const prunedMouths = mouths.flatMap(m => {
    let ni = oldToNew.get(m.street),
      end = m.end;
    if (ni === undefined) {
      const old = streets[m.street]?.points;
      if (!old) return [];
      const node = endKey(m.end === 0 ? old[0] : old.at(-1)!);
      const hit = prunedStreets.findIndex(s => endKey(s.points[0]) === node || endKey(s.points.at(-1)!) === node);
      if (hit < 0) return [];
      ni = hit;
      end = endKey(prunedStreets[hit].points[0]) === node ? 0 : 1;
    }
    const key = `${ni}:${end}`;
    if (seenMouths.has(key)) return [];
    seenMouths.add(key);
    return [{ ...m, street: ni, end }];
  });
  return { streets: prunedStreets, mouths: prunedMouths, oldToNew };
}

/** The points of a road the user made of a street or lane. */
const detachedPoints = (doc: VectorCityDocument, pathId: string): Point[] => {
  const source = doc.paths[pathId]?.source;
  return source?.kind === "curve" ? [source.segments[0].from, ...source.segments.map(s => s.to)] : [];
};
/**
 * Where a new plan draws the lines the user made roads of, by the record that owns each now: a block laid out afresh
 * has another id, and its lines other numbers. `lost`: the roads whose line the plan no longer draws.
 */
export function carriedDetachedLines(
  doc: VectorCityDocument,
  districts: readonly PerimeterDistrictResult["district"][],
  detachedLines: Record<string, VectorFabricDetachedLine[]>
): { lines: Record<string, VectorFabricDetachedLine[]>; lost: string[] } {
  const lines: Record<string, VectorFabricDetachedLine[]> = {},
    lost: string[] = [],
    owners = districts.flatMap(d => [
      { id: d.id, lines: d.streets },
      ...d.cells.filter(c => recordableCellRing(c.ring)).map(c => ({ id: c.id, lines: c.lanes }))
    ]);
  for (const [owner, list] of Object.entries(detachedLines))
    for (const l of list) {
      const points = detachedPoints(doc, l.pathId),
        at = (o: (typeof owners)[number]) => o.lines.findIndex(line => drawsPlannedLine(points, line.points)),
        now = owners.find(o => o.id === owner && at(o) >= 0) ?? owners.find(o => at(o) >= 0);
      if (!now) lost.push(l.pathId);
      else {
        lines[now.id] ??= [];
        lines[now.id].push({ ...structuredClone(l), index: at(now) });
      }
    }
  for (const list of Object.values(lines)) list.sort((a, b) => a.index - b.index);
  return { lines, lost };
}

/** Houses farther than this from the streets of an unwalled town's edge stand behind its front row. */
const EDGE_FRONT_METERS = 12;
/** Lanes meet within this. */
const LANE_JOIN_METERS = 0.1;
/** A lane ends on a street within this (`T_JUNCTION_TOLERANCE_M`). */
const LANE_STREET_METERS = 1.5;

/** Streets the lanes kept lead onto. Lanes joined to one another reach a street along the open country (`back`) only when
 * they reach no other street or road. */
function streetsOfLanes(
  cell: CellPlan,
  lanes: ReadonlySet<number>,
  streets: readonly FabricLine[],
  back: ReadonlySet<number> | undefined
): Set<number> {
  const out = new Set<number>(),
    seen = new Set<number>(),
    ends = (i: number) => [cell.lanes[i].points[0], cell.lanes[i].points.at(-1)!],
    meets = (i: number, line: FabricLine, within: number) =>
      ends(i).some(p => nearestOnPolyline(p, line.points).dist <= within) ||
      [line.points[0], line.points.at(-1)!].some(p => nearestOnPolyline(p, cell.lanes[i].points).dist <= within);
  for (const start of lanes) {
    if (seen.has(start)) continue;
    const joined = new Set([start]);
    for (const i of joined)
      for (const j of lanes) if (!joined.has(j) && meets(i, cell.lanes[j], LANE_JOIN_METERS)) joined.add(j);
    for (const i of joined) seen.add(i);
    // A lane can end on a street its record does not name (the end of one a hair off the outline).
    const reached = streets.flatMap((s, k) =>
        cell.attachments.some(a => a.street === k && joined.has(a.lane)) ||
        [...joined].some(i => meets(i, s, LANE_STREET_METERS))
          ? [k]
          : []
      ),
      fronts = reached.filter(k => !back?.has(k));
    for (const k of fronts) out.add(k);
    if (!fronts.length && reached.length && !cell.mouths.some(m => joined.has(m.lane))) out.add(reached[0]);
  }
  return out;
}

/** Lanes of a street block a door opens onto, or that lead from one of those to a street. */
function usedLanes(
  cell: CellPlan,
  houses: readonly { entrance: number[] }[],
  origin: Point,
  doorLines: ReadonlySet<string>,
  detached: readonly Point[][]
): Set<number> {
  const at = (p: Point, lane: number) => nearestOnPolyline(p, cell.lanes[lane].points).dist,
    used = new Set<number>(),
    doors = houses.map((h): Point => [origin[0] + h.entrance[2] / 100, origin[1] + h.entrance[3] / 100]);
  cell.lanes.forEach(({ points }, i) => {
    if (
      doorLines.has(`${cell.id}~l${i}`) ||
      doors.some(p => at(p, i) <= 0.5) ||
      detached.some(d => drawsPlannedLine(d, points))
    )
      used.add(i);
  });
  for (const i of used)
    for (const end of [0, 1] as const) {
      if (cell.attachments.some(a => a.lane === i && a.end === end)) continue;
      const p = end === 0 ? cell.lanes[i].points[0] : cell.lanes[i].points.at(-1)!;
      // Joining a growing set: a lane added here is followed in its turn.
      cell.lanes.forEach((_, j) => {
        if (j !== i && at(p, j) <= LANE_JOIN_METERS) used.add(j);
      });
    }
  // Lanes still cut off from every street and road: the shortest way out over the lanes that end on them.
  const outlet = (i: number) => cell.attachments.some(a => a.lane === i) || cell.mouths.some(m => m.lane === i),
    meet = (i: number, j: number) =>
      [cell.lanes[i].points[0], cell.lanes[i].points.at(-1)!].some(p => at(p, j) <= LANE_JOIN_METERS) ||
      [cell.lanes[j].points[0], cell.lanes[j].points.at(-1)!].some(p => at(p, i) <= LANE_JOIN_METERS);
  for (const start of [...used]) {
    const from = new Map<number, number | undefined>([[start, undefined]]);
    let out: number | undefined;
    for (const i of from.keys()) {
      if (outlet(i)) {
        out = i;
        break;
      }
      cell.lanes.forEach((_, j) => {
        if (!from.has(j) && meet(i, j)) from.set(j, i);
      });
    }
    for (let i = out; i !== undefined; i = from.get(i)) used.add(i);
  }
  return used;
}

export function placeVectorPerimeterHouses(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  required: number,
  inside: (p: Point) => boolean,
  /** Lots drawn at or below this value are adopted even past `required` (an edit keeps the old vacancy). */
  keepDraw = -Infinity,
  /** Per street block id: draws of lots the user cleared. They stay empty and stay recorded. */
  cleared: Record<string, number[]> = {},
  /** Per district or street block id: lines the user moved to paths. */
  detachedLines: Record<string, VectorFabricDetachedLine[]> = {},
  /** CE lot occupancy: lots drawn at or above it stay unbuilt, as in CE's mesh editor. */
  lotOccupancy = 1,
  /** The height kind of a street block's ward (P6g); ordinary when absent. */
  heightKind: (cellId: string) => ResidentialHeightKind = () => "ordinary",
  /** Street blocks built up whatever the demand: the mesh editor's shanty cells always hold houses (P6h). */
  alwaysBuilt: (cellId: string) => boolean = () => false,
  /** Whether a lot beyond the town keeps its house (P7a): as roadside ribbon first, then, while the ribbon leaves
   * people unhoused, as a residential suburb (the mesh editor's residential outskirts). */
  keepsLot: (cellId: string, polygon: Point[], residential: boolean, spare?: boolean) => boolean = () => true,
  /** Street blocks a facility stands in: recorded even beyond the wall with no house, so its door keeps its line. */
  facilityCells: ReadonlySet<string> = new Set(),
  /** An FMG burg's growth beyond its town (P9e-2): the region a lot there belongs to, and each region's dwellings
   * left, spent as its houses are built. Its lots are built first, whatever the demand, up to the budget; the town
   * then houses the rest. `spare` also takes the rows the plan leaves open at first; `reach` is how far a lot stands
   * from the town. */
  growth?: {
    region: (polygon: Point[], spare?: boolean) => string | undefined;
    budget: Record<string, number>;
    reach: (polygon: Point[]) => number;
  },
  /** The edge of an unwalled town in uneven blocks (docs/plan/ce-meshless-unwalled-irregular-town.md §5.6): its build
   * order, and its street blocks without a house, which are not recorded; `keepsCell` names those kept all the same
   * (a park). */
  outskirts?: TownOutskirts & { keepsCell: (cellId: string) => boolean }
): { dwellings: number; houses: number } {
  // A detached line stays detached only where the plan drew the same line again; anything else is refused,
  // because the plan's new line would run beside or across the user's road.
  const carried = (owner: string, planned: FabricLine[]) =>
    (detachedLines[owner] ?? []).map(l => {
      const points = detachedPoints(doc, l.pathId),
        drawn = (line: FabricLine | undefined) => !!line && drawsPlannedLine(points, line.points),
        // Its number changes with the lines about it, which stay or go with the houses.
        index = drawn(planned[l.index]) ? l.index : planned.findIndex(drawn);
      if (index < 0) throw new Error(`dependency-protected-path:${l.pathId}`);
      return { ...structuredClone(l), index };
    });
  const heights = vectorHousingHeights(doc),
    insideCells = new Map<string, boolean>(),
    cellInside = (id: string) => {
      let value = insideCells.get(id);
      if (value === undefined) {
        value = inside(polygonCentroid(cells.get(id)!.ring));
        insideCells.set(id, value);
      }
      return value;
    };
  // Gate openings and junction discs are checked exactly as validation does: a lot may share a sliver with a
  // neighbour, never with them (P4a: wall shapes bring lots up to water gates and road ends).
  const protectedLand: VectorPolygon[] = [
      ...Object.values(doc.connections.gates).map(g => ({ outer: gateOpening(doc, g), holes: [] })),
      ...Object.keys(doc.connections.nodes).flatMap(id => {
        const junction = junctionSurface(doc, id);
        return junction ? [junction] : [];
      }),
      ...riverBridgeDecks(doc)
    ],
    protectedIndex = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; polygon: VectorPolygon }>();
  protectedIndex.load(protectedLand.map(polygon => ({ ...boxOf(polygon.outer), polygon })));
  const cutters = new Set(
    Object.values(doc.placements).flatMap(p =>
      p.building?.kind === "facility" && p.origin === "automatic" ? p.building.reserved : []
    )
  );
  const occupied = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; polygon: VectorPolygon }>();
  occupied.load(
    [...vectorOccupiedSites(doc, "reserved"), ...protectedLand].map(polygon => ({ ...boxOf(polygon.outer), polygon }))
  );
  const cells = new Map<string, CellPlan>(),
    origins = new Map<string, Point>(),
    rings = new Map<string, number[]>(),
    districtOf = new Map<string, DistrictPlan>();
  for (const district of plan.districts)
    for (const cell of district.cells) {
      const origin = roundedOrigin(cell.ring),
        ring = packedRing(cell.ring, origin);
      // A street block that cannot keep its outline at centimetre precision holds no houses.
      if (!ring) continue;
      cells.set(cell.id, cell);
      origins.set(cell.id, origin);
      rings.set(cell.id, ring);
      districtOf.set(cell.id, district);
    }
  const lineIndex = new RBush<{ minX: number; minY: number; maxX: number; maxY: number; points: Point[] }>();
  lineIndex.load([
    ...plan.districts
      .flatMap(d => [...d.streets.filter((_, i) => !d.back?.has(i)), ...d.cells.flatMap(c => c.lanes)])
      .map(l => ({ ...boxOf(l.points), points: l.points })),
    ...Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => {
        const points = samplePath(p).map(s => s.point);
        return { ...boxOf(points), points };
      })
  ]);
  const plotsOf = new Map(
    plan.districts.flatMap(d => d.cells.flatMap(c => (c.plots?.length ? [[c.id, c.plots] as const] : [])))
  );
  const adopted = new Map<
    string,
    { ring: number[]; storeys: number; dwellings: number; entrance: number[]; draw: number }[]
  >();
  let capacity = 0,
    count = 0;
  // CE occupancy draws spread vacant lots through every district, but a medieval town is densest at its centre:
  // the order blends the draw with the distance from the centre, so the vacancy gathers towards the wall as
  // gardens and yards rather than holes in the market quarter. Lots beyond the town come last.
  const shanty = plan.houses.some(h => alwaysBuilt(h.cellId));
  // The blended value is the lot's recorded draw: an edit compares and keeps draws, so it must not depend on which
  // lots the plan holds, only on the lot and the town's centre and size.
  const centre = doc.site?.center ?? [0, 0],
    wall = townWallPaths(doc).find(p => !p.id.includes("inner")),
    // An open town with roadside strips beyond it is bounded by its own land (P9e).
    edge = wall ? undefined : doc.site?.edge,
    reach = Math.max(
      1,
      ...(wall
        ? samplePath(wall).map(s => Math.hypot(s.point[0] - centre[0], s.point[1] - centre[1]))
        : [vectorTownExtent(doc) / 2])
    ),
    // Beyond a wall every lot lies farther out than its reach: measured from the centre the roadside would be drawn
    // in random order, its houses scattered along the whole ribbon. It is measured outward from the wall instead, so
    // a suburb fills from its gate along the road, as it grew (docs/analytics/ce-meshless-fmg-20261205.md).
    outward = Math.max(1, vectorTownExtent(doc) / 2),
    rank = new Map(
      plan.houses.map(h => {
        const c = polygonCentroid(h.polygon),
          d = Math.hypot(c[0] - centre[0], c[1] - centre[1]),
          beyondWall = !!wall && cells.has(h.cellId) && !cellInside(h.cellId),
          spread = beyondWall ? Math.min(1, Math.max(0, d - reach) / outward) : Math.min(1, d / reach);
        if (outskirts && cells.has(h.cellId))
          return [h, outskirts.rank(h.districtId, h.polygon, cellInside(h.cellId), h.draw)] as const;
        return [h, (1 - CENTRE_WEIGHT) * h.draw + CENTRE_WEIGHT * spread] as const;
      })
    );
  /** Houses of the town that may rise under growth pressure, as adopted. */
  const liftable: {
    entry: { storeys: number; dwellings: number };
    key: string;
    footprint: number;
    kind: ResidentialHeightKind;
  }[] = [];
  /**
   * The mesh editor's growth-pressure storeys (`fitMorphologyHeightDistribution`): the town's houses rise a storey at
   * a time, lowest first and the market and merchant streets before the rich and the ordinary ones, to the burg's
   * inside storeys and the height limit, until the dwellings it lacks are housed. Returns the dwellings added.
   */
  const liftUnderPressure = (short: number): number => {
    if (!heights.pressureStoreys || !liftable.length) return 0;
    const seed = doc.recipe.seed,
      units = liftable.map(h => ({
        key: h.key,
        storeys: h.entry.storeys,
        maximum: Math.max(h.entry.storeys, heights.limit(h.key, heights.pressureStoreys!)),
        footprint: h.footprint,
        priority:
          (h.kind === "commercial" ? 0 : h.kind === "rich" ? 0.2 : 0.4) +
          growthRandom(`${seed}:${h.key}:priority`) * 0.6
      })),
      before = units.reduce((n, u) => n + dwellingCapacity(u.footprint, u.storeys), 0),
      fitted = fitResidentialHeightCapacity(units, before + short);
    let added = 0;
    fitted.forEach((u, i) => {
      if (u.storeys === liftable[i].entry.storeys) return;
      const dwellings = perimeterHouseDwellings(u.footprint, u.storeys);
      added += dwellings - liftable[i].entry.dwellings;
      liftable[i].entry.storeys = u.storeys;
      liftable[i].entry.dwellings = dwellings;
    });
    return added;
  };
  const budgeted = (h: (typeof plan.houses)[number]) =>
      !!growth && !h.outbuilding && !alwaysBuilt(h.cellId) && cells.has(h.cellId) && !cellInside(h.cellId),
    held: typeof plan.houses = [],
    // Lots beyond the wall come after every lot inside it, so no lot inside stays empty while people live outside
    // (pre-acceptance U3).
    // A town that grows by its growth plan builds its outside budget first (P9e-2).
    beyond = (h: (typeof plan.houses)[number]) =>
      (wall || edge) && cells.has(h.cellId) && !cellInside(h.cellId) ? (budgeted(h) ? -1 : outskirts ? 0 : 1) : 0,
    // A burgage rear house (B5) comes after every front house on its side of the wall: the yards fill up only once
    // the fronts are built (the burgage cycle). Compact lots have none, so their order is as it was.
    // The blocks an unwalled town surrounds fill their yards before it builds farther out from its streets.
    rear = (h: (typeof plan.houses)[number]) =>
      h.rear && outskirts?.depth(h.districtId, h.polygon) !== undefined ? 1 : h.rear && !outskirts ? 1 : 0,
    order = plan.houses
      .filter(h => !h.outbuilding)
      .sort((a, b) => beyond(a) - beyond(b) || rear(a) - rear(b) || rank.get(a)! - rank.get(b)! || a.draw - b.draw);
  const relief = doc.environment?.relief ? vectorTerrain(doc) : undefined;
  /** Farmsteads whose house stands: their outbuildings follow it. */
  const farmsteads = new Set<string>();
  /** Adopts one house if its lot fits; `held` when it waits for the second pass. `spare` builds a growth lot on a
   * row its plan left open. */
  const adoptHouse = (house: (typeof plan.houses)[number], pass: number, spare = false): void => {
    const origin = origins.get(house.cellId);
    // An outbuilding comes with its farmstead's house, drawn or not.
    if (
      !origin ||
      (!house.outbuilding && house.draw >= lotOccupancy) ||
      cleared[house.cellId]?.includes(rank.get(house)!)
    )
      return;
    const fit = fittedLot(house, origin, occupied, cutters);
    if (!fit) return;
    const lot = { outer: fit.polygon, holes: [] };
    if (protectedIndex.search(boxOf(fit.polygon)).some(o => surfacesOverlap(lot, o.polygon))) return;
    let { ring, polygon } = fit,
      site = { outer: polygon, holes: [] };
    if (!keepsLot(house.cellId, polygon, pass === 1, spare)) {
      if (!pass) held.push(house);
      return;
    }
    // A village house is a single-storey home of one household; its barn houses no one (plan §14.2).
    // On compact-v2, rear outbuildings inside deep yards stay 1–2 storeys lower than the street houses.
    const baseStoreys = plan.village
        ? 1
        : heights.storeys(
            vectorHouseHeightKey(house.cellId, rank.get(house)!),
            house.cellId,
            // Behind the front row of an unwalled town's edge the houses are as low as beyond a wall.
            cellInside(house.cellId) && (outskirts?.depth(house.districtId, polygon) ?? 0) <= EDGE_FRONT_METERS,
            heightKind(house.cellId)
          ),
      storeys =
        house.rear && isCompactV2Fabric(plan.compactFabric) ? Math.max(1, Math.min(2, baseStoreys - 1)) : baseStoreys,
      dwellingsOf = (area: number) =>
        house.outbuilding ? 0 : plan.village ? 1 : perimeterHouseDwellings(area, storeys),
      dwellings = dwellingsOf(regionArea(site));
    // A near-rectangular lot is squared (v17) when that costs it no dwelling and touches nothing it did not.
    // On `subdivided`, lots keep their exact line-cut polygonal shapes so adjacent buildings meet without gaps.
    const square = plan.compactFabric === "subdivided" ? polygon : squaredLot(polygon);
    if (square !== polygon) {
      const squareRing = packedRing(square, origin),
        squarePolygon = squareRing && unpackPoints(squareRing, origin),
        squareSite = squarePolygon && { outer: squarePolygon, holes: [] };
      if (
        squareRing &&
        squarePolygon &&
        squareSite &&
        dwellingsOf(regionArea(squareSite)) === dwellings &&
        !occupied.search(boxOf(squarePolygon)).some(o => regionsOverlap([squareSite], [o.polygon], 1e-5)) &&
        !protectedIndex.search(boxOf(squarePolygon)).some(o => surfacesOverlap(squareSite, o.polygon))
      ) {
        ring = squareRing;
        polygon = squarePolygon;
        site = squareSite;
      }
    }
    // On a burgage plot the door is the plot's: a front house opens onto its street, a house behind it onto the
    // court towards the front, reached through the front house or the plot's side passage. Elsewhere the entrance
    // faces the nearest lane, street or road.
    let best: { from: Point; to: Point; distance: number } | undefined = plotEntrance(
      polygon,
      plotsOf.get(house.cellId),
      lineIndex
    );
    const findNearestLine = (reach: number) => {
      const candidates = lineIndex.search(boxOf(polygon, reach)).map(item => item.points);
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i],
          b = polygon[(i + 1) % polygon.length],
          mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        for (const points of candidates) {
          const hit = nearestOnPolyline(mid, points);
          if (!best || hit.dist < best.distance) best = { from: mid, to: hit.point, distance: hit.dist };
        }
      }
    };
    if (!best) findNearestLine(12);
    if (!best && plan.compactFabric === "subdivided") findNearestLine(32);
    if (!best) return;
    // On relief a lot whose house would stand too high downhill, or on too steep ground, stays unbuilt (P8c).
    if (relief && !relief.buildable(polygon, best.to)) return;
    // A growth lot takes its region's budget; one past it waits for the second pass, as a lot the town may need.
    const region = !pass && growth && budgeted(house) ? growth.region(polygon, spare) : undefined;
    if (!pass && growth && budgeted(house) && (!region || (growth.budget[region] ?? 0) < dwellings)) {
      held.push(house);
      return;
    }
    if (region) growth!.budget[region] -= dwellings;
    const list = adopted.get(house.cellId) ?? [],
      entry = {
        ring,
        storeys,
        dwellings,
        entrance: packPoints([best.from, best.to], origin),
        draw: rank.get(house)!
      };
    list.push(entry);
    // A house of the town that may rise under growth pressure (P9e-3): a front house of a town lot.
    if (heights.pressureStoreys && !plan.village && !house.outbuilding && !house.rear && cellInside(house.cellId))
      liftable.push({
        entry,
        key: vectorHouseHeightKey(house.cellId, rank.get(house)!),
        footprint: regionArea(site),
        kind: heightKind(house.cellId)
      });
    // CE lots may overlap their neighbours by a few square centimetres; an adopted house is occupancy too, so
    // a later lot never shares land with it and any house can become a placement (S2.1e2).
    occupied.insert({ ...boxOf(polygon), polygon: site });
    adopted.set(house.cellId, list);
    capacity += dwellings;
    count++;
    if (house.farmstead && !house.outbuilding) farmsteads.add(house.farmstead);
  };
  /** A region whose rows left its budget unspent builds the rows its plan left open, nearest the town first: the land
   * beyond the wall was laid out for its whole budget (docs/analytics/ce-meshless-fmg-20261205.md, L). It comes right
   * after the budget's own lots, before the town's; the lots it leaves wait for the second pass in their order. */
  const spendBudget = () => {
    if (!growth || !Object.values(growth.budget).some(n => n > 0)) return;
    const waiting = held.splice(0),
      index = new Map(waiting.map((h, i) => [h, i]));
    for (const { house } of waiting
      .map(house => ({ house, reach: growth.reach(house.polygon) }))
      .sort((a, b) => a.reach - b.reach))
      adoptHouse(house, 0, true);
    held.sort((a, b) => index.get(a)! - index.get(b)!);
  };
  for (let pass = 0; pass < 2; pass++) {
    // A town that cannot house its people raises its houses before it builds beyond itself (P9e-3).
    if (pass && capacity < required) capacity += liftUnderPressure(required - capacity);
    if (pass && capacity >= required) break;
    let spent = !!pass;
    for (const house of pass ? held.splice(0) : order) {
      if (!spent && beyond(house) >= 0) {
        spent = true;
        spendBudget();
      }
      if (
        capacity >= required &&
        rank.get(house)! > keepDraw &&
        !alwaysBuilt(house.cellId) &&
        !(budgeted(house) && !pass)
      ) {
        if (!shanty) break;
        continue;
      }
      adoptHouse(house, pass);
    }
    if (!spent) spendBudget();
  }
  for (let added = 1; capacity < required && added > 0; capacity += added)
    added = liftUnderPressure(required - capacity);
  for (const house of plan.houses)
    if (house.outbuilding && house.farmstead && farmsteads.has(house.farmstead)) adoptHouse(house, 1);
  const algorithm = vectorUrbanAlgorithm({ plotFabric: plan.plotFabric ?? plan.compactFabric }),
    districts: VectorFabric["districts"] = {},
    fabricCells: VectorFabric["cells"] = {};
  // Districts and street blocks whose street or lane a facility's door opens onto stay in the record with that line,
  // houses or none: a tanners' row or edge works beyond the wall is joined to its line before the houses.
  const directDoorLines = new Set(
    Object.values(doc.placements).flatMap(p =>
      p.building?.kind === "facility"
        ? p.building.entrances.flatMap(e => (e.fabricLine === undefined ? [] : [e.fabricLine]))
        : []
    )
  );
  const doorLines = new Set([...directDoorLines].map(l => l.replace(/~[sl]\d+$/, "")));
  const streetRemaps = new Map<string, Map<number, number>>(),
    laneRemaps = new Map<string, Map<number, number>>(),
    /** The lines of a record the user moved to paths. */
    detachedOf = (owner: string): Point[][] =>
      (detachedLines[owner] ?? []).map(l => detachedPoints(doc, l.pathId)).filter(points => points.length);
  for (const district of plan.districts) {
    const origin = roundedOrigin(district.outline),
      outline = packPoints(district.outline, origin);
    // So does one at the edge of an unwalled town in uneven blocks: it goes back to the fields.
    const open = !!outskirts?.open(district.id);
    // Beyond the wall a street block stands only where it holds a house (gate-ribbon plan W2): the roadside land
    // laid out for a shortfall that the interior met after all is not drawn as empty blocks and lanes.
    const kept = district.cells.filter(
      c =>
        cells.has(c.id) &&
        ((cellInside(c.id) && !open) ||
          !!outskirts?.keepsCell(c.id) ||
          facilityCells.has(c.id) ||
          doorLines.has(c.id) ||
          !!adopted.get(c.id)?.length ||
          !!cleared[c.id]?.length ||
          !!detachedLines[c.id]?.length)
    );
    if (
      !kept.length &&
      (open || !district.cells.some(c => cells.has(c.id) && cellInside(c.id))) &&
      !detachedLines[district.id]?.length &&
      !doorLines.has(district.id)
    )
      continue;
    // The lanes and streets of such a block are kept where a door opens onto them, not round its outline.
    const lanesKept = new Map(
      open
        ? kept.map(c => [
            c.id,
            usedLanes(c, adopted.get(c.id) ?? [], origins.get(c.id)!, directDoorLines, detachedOf(c.id))
          ])
        : []
    );
    const meaningfulCells = open
      ? []
      : kept.filter(
          c =>
            facilityCells.has(c.id) ||
            doorLines.has(c.id) ||
            !!adopted.get(c.id)?.length ||
            !!cleared[c.id]?.length ||
            !!detachedLines[c.id]?.length ||
            (cellInside(c.id) && Math.abs(polygonArea(c.ring)) >= MIN_OPEN_CELL_AREA_M2)
        );
    const requiredStreets = new Set<number>();
    for (let i = 0; i < district.streets.length; i++) {
      if (directDoorLines.has(`${district.id}~s${i}`)) requiredStreets.add(i);
    }
    for (const c of kept) {
      const lanes = lanesKept.get(c.id);
      if (lanes)
        for (const street of streetsOfLanes(c, lanes, district.streets, district.back)) requiredStreets.add(street);
    }
    // Keep streets that any adopted house's entrance opens onto.
    for (const c of kept) {
      const cellOrigin = origins.get(c.id);
      const houses = adopted.get(c.id);
      if (!cellOrigin || !houses?.length) continue;
      for (const h of houses) {
        const to: Point = [cellOrigin[0] + h.entrance[2] / 100, cellOrigin[1] + h.entrance[3] / 100];
        for (let i = 0; i < district.streets.length; i++) {
          if (!requiredStreets.has(i) && nearestOnPolyline(to, district.streets[i].points).dist <= 0.5)
            requiredStreets.add(i);
        }
      }
    }
    // Keep streets corresponding to user-detached lines so continuation keeps their indices intact.
    for (const pts of detachedOf(district.id)) {
      if (pts.length >= 2) {
        const match = district.streets.findIndex(s => drawsPlannedLine(pts, s.points));
        if (match >= 0) requiredStreets.add(match);
      }
    }
    const pruned = pruneUnusedDistrictStreets(district.streets, district.mouths, meaningfulCells, requiredStreets);
    streetRemaps.set(district.id, pruned.oldToNew);
    const record: Omit<VectorFabricDistrict, "hash"> = {
      id: district.id,
      seed: doc.recipe.seed,
      parameters: {
        lotArea: 80,
        laneWidthMeters: plan.laneWidthMeters,
        coverage: 0.9,
        streetCellMeters: COARSE_STREET_CELL_METERS,
        streetWidthMeters: COARSE_STREET_WIDTH_METERS
      },
      origin,
      outline,
      boundaries: district.boundaries,
      streets: packLines(pruned.streets, origin),
      mouths: pruned.mouths,
      cellIds: kept.map(c => c.id),
      ...(detachedLines[district.id]?.length ? { detachedLines: carried(district.id, pruned.streets) } : {})
    };
    districts[district.id] = { ...record, hash: fabricDistrictHash(record) };
    for (const cell of kept) {
      const cellOrigin = origins.get(cell.id)!,
        houses = adopted.get(cell.id) ?? [];
      const offsets: number[] = [],
        coords: number[] = [];
      for (const h of houses) {
        offsets.push(coords.length / 2);
        coords.push(...h.ring);
      }
      const kept = lanesKept.get(cell.id),
        laneOf = new Map(cell.lanes.flatMap((_, i) => (!kept || kept.has(i) ? [i] : [])).map((i, n) => [i, n])),
        lanes = cell.lanes.filter((_, i) => laneOf.has(i));
      if (kept) laneRemaps.set(cell.id, laneOf);
      const remappedAttachments = cell.attachments.flatMap(a => {
        const ni = pruned.oldToNew.get(a.street),
          lane = laneOf.get(a.lane);
        return ni === undefined || lane === undefined ? [] : [{ ...a, lane, street: ni }];
      });
      const value: Omit<VectorFabricCell, "hash"> = {
        id: cell.id,
        districtId: district.id,
        origin: cellOrigin,
        ring: rings.get(cell.id)!,
        lanes: packLines(lanes, cellOrigin),
        attachments: remappedAttachments,
        mouths: cell.mouths.flatMap(m => (laneOf.has(m.lane) ? [{ ...m, lane: laneOf.get(m.lane)! }] : [])),
        houses: {
          offsets,
          coords,
          storeys: houses.map(h => h.storeys),
          dwellings: houses.map(h => h.dwellings),
          entrances: houses.flatMap(h => h.entrance),
          draws: houses.map(h => h.draw)
        },
        detached: [],
        ...(cleared[cell.id]?.length ? { cleared: [...cleared[cell.id]] } : {}),
        ...(detachedLines[cell.id]?.length ? { detachedLines: carried(cell.id, lanes) } : {}),
        inside: cellInside(cell.id),
        ...(cell.plots ? { plots: packedPlots(cell.plots, cellOrigin, cell.drains) } : {})
      };
      fabricCells[cell.id] = { ...value, hash: fabricCellHash(value) };
    }
  }
  // Remap facility/placement entrance fabricLine references after street pruning.
  for (const p of Object.values(doc.placements)) {
    if (!p.building) continue;
    for (const e of p.building.entrances) {
      if (!e.fabricLine) continue;
      const m = /^(.+)~([sl])(\d+)$/.exec(e.fabricLine);
      if (!m) continue;
      const ni = (m[2] === "s" ? streetRemaps : laneRemaps).get(m[1])?.get(Number(m[3]));
      if (ni !== undefined) e.fabricLine = `${m[1]}~${m[2]}${ni}`;
    }
  }
  for (const [owner, list] of Object.entries(detachedLines))
    if (list.length && !districts[owner] && !fabricCells[owner])
      throw new Error(`dependency-protected-path:${list[0].pathId}`);
  doc.fabric = { algorithm, districts, cells: fabricCells };
  // A join kept from the edited plan ends on a line the new plan may no longer draw; that join goes,
  // as when the line it ended on is detached. The user's road itself stays.
  for (const r of [...Object.values(districts), ...Object.values(fabricCells)]) {
    if (!r.detachedLines?.length) continue;
    let changed = false;
    for (const l of r.detachedLines) {
      const source = doc.paths[l.pathId].source,
        // The lines may be numbered afresh: the one its end meets now.
        joins = l.joins.flatMap(({ end }) => {
          if (source.kind !== "curve") return [];
          const p = end === 0 ? source.segments[0].from : source.segments.at(-1)!.to,
            hit = nearestFabricLine(doc.fabric, p, FABRIC_JOIN_METERS);
          return hit ? [{ end, line: hit.id }] : [];
        });
      if (JSON.stringify(joins) !== JSON.stringify(l.joins)) {
        l.joins = joins;
        changed = true;
      }
    }
    if (!changed) continue;
    const { hash: _hash, ...record } = r;
    r.hash =
      "cellIds" in record ? fabricDistrictHash(record) : fabricCellHash(record as Omit<VectorFabricCell, "hash">);
  }
  return { dwellings: capacity, houses: count };
}

export function vectorPerimeterResidual(doc: VectorCityDocument, blocks: VectorBlock[]) {
  const index = new RBush<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    polygon: VectorPlacement["site"];
  }>();
  for (const polygon of vectorOccupiedSites(doc, "reserved"))
    index.insert({
      minX: Math.min(...polygon.outer.map(p => p[0])),
      minY: Math.min(...polygon.outer.map(p => p[1])),
      maxX: Math.max(...polygon.outer.map(p => p[0])),
      maxY: Math.max(...polygon.outer.map(p => p[1])),
      polygon
    });
  // Set operations can leave slivers that are not simple polygons; residual land is display-only, so they go.
  const valid = (ring: Point[]) =>
    ring.length >= 3 && simpleContour(ring, true) && regionArea({ outer: ring, holes: [] }) > 1e-9;
  return blocks.flatMap(block => {
    const sites = index
        .search({
          minX: Math.min(...block.outer.map(p => p[0])),
          minY: Math.min(...block.outer.map(p => p[1])),
          maxX: Math.max(...block.outer.map(p => p[0])),
          maxY: Math.max(...block.outer.map(p => p[1]))
        })
        .map(item => item.polygon),
      // The block object is shared with the plan cache, so its outline is unchanged; the sites over it decide.
      key = JSON.stringify(sites),
      known = residuals.get(block);
    if (known?.key === key) return structuredClone(known.land);
    let land: VectorPolygon[];
    try {
      land = regionBoolean([block], sites, "difference").filter(p => valid(p.outer) && p.holes.every(valid));
    } catch {
      // The clipping kernel can fail on near-degenerate parcels; residual land is display-only, so that parcel shows
      // none. Burgage parcels are recorded in whole centimetres like their houses, which removed the failures measured
      // in B2 (plan §8.4); this stays as the guard.
      land = [];
    }
    residuals.set(block, { key, land });
    return structuredClone(land);
  });
}
/** Residual land of a cached plan block, by the occupied sites it was cut with. */
const residuals = new WeakMap<object, { key: string; land: VectorPolygon[] }>();
