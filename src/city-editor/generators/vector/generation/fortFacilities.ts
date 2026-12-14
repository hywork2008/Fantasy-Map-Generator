import { type BuildingGeometry, createRotatedRect, offsetPolygon } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonArea, polygonCentroid, segmentsIntersect } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { Heap } from "@/city-editor/generators/vector/geometry/heap";
import { pointSegmentDistance } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import { type FortMultiWardPlan, fortInnerRampFootprints } from "./fortCurtain";

/** Effective floor area per soldier in barracks & officer quarters (Design Doc 2 §2.1). */
export const FORT_BARRACKS_M2_PER_SOLDIER = 7;
export const FORT_OFFICERS_M2_PER_SOLDIER = 14;
/** Fallback foundation skirt depth under every ground structure (Design Doc 2 §4.2, §5). */
export const FORT_FACILITY_SKIRT_METERS = 2.0;

export type FortFacilityId =
  | "fort.keep-tower.small"
  | "fort.keep-tower.large"
  | "fort.officers-hall"
  | "fort.barracks.small"
  | "fort.barracks.medium"
  | "fort.barracks.large"
  | "fort.curtain-barracks.module"
  | "fort.gatehouse.small"
  | "fort.gatehouse.twin"
  | "fort.stables"
  | "fort.granary"
  | "fort.armory-smithy"
  | "fort.chapel"
  | "fort.infirmary"
  | "fort.well-cistern"
  | "fort.guard-post"
  | "fort.viaduct-pier.module"
  | "fort.stone-bridge.module"
  | "fort.drawbridge-span"
  | "fort.barbican-gate";

export type FortFacilityRoofStyle = "battlements" | "gable" | "lean-to" | "chapel" | "well";

export interface FortFacilityCatalogEntry {
  id: FortFacilityId;
  name: string;
  category: "habitation" | "logistics" | "approach";
  widthMeters: number;
  depthMeters: number;
  heightMeters: number;
  storeys: number;
  baseCapacity: number;
  roof: FortFacilityRoofStyle;
  bodyColor: string;
  roofColor: string;
  foundationSkirtMeters: number;
  legacyKind: BuildingGeometry["kind"];
}

export const FORT_FACILITY_CATALOG: Readonly<Record<FortFacilityId, FortFacilityCatalogEntry>> = {
  "fort.keep-tower.small": {
    id: "fort.keep-tower.small",
    name: "Small Keep Tower",
    category: "habitation",
    widthMeters: 10,
    depthMeters: 10,
    heightMeters: 18,
    storeys: 3,
    baseCapacity: 20,
    roof: "battlements",
    bodyColor: "#8e887e",
    roofColor: "#767067",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "main_keep"
  },
  "fort.keep-tower.large": {
    id: "fort.keep-tower.large",
    name: "Large Keep Tower",
    category: "habitation",
    widthMeters: 16,
    depthMeters: 14,
    heightMeters: 26,
    storeys: 4,
    baseCapacity: 50,
    roof: "battlements",
    bodyColor: "#8e887e",
    roofColor: "#767067",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "main_keep"
  },
  "fort.officers-hall": {
    id: "fort.officers-hall",
    name: "Officers Hall",
    category: "habitation",
    widthMeters: 18,
    depthMeters: 10,
    heightMeters: 11,
    storeys: 2,
    baseCapacity: 35,
    roof: "gable",
    bodyColor: "#9c9284",
    roofColor: "#7d4a3a",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "great_hall"
  },
  "fort.barracks.small": {
    id: "fort.barracks.small",
    name: "Small Barracks",
    category: "habitation",
    widthMeters: 14,
    depthMeters: 7,
    heightMeters: 7.5,
    storeys: 2,
    baseCapacity: 28,
    roof: "gable",
    bodyColor: "#9c9284",
    roofColor: "#7d4a3a",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "barracks"
  },
  "fort.barracks.medium": {
    id: "fort.barracks.medium",
    name: "Medium Barracks",
    category: "habitation",
    widthMeters: 22,
    depthMeters: 9,
    heightMeters: 10.5,
    storeys: 2,
    baseCapacity: 65,
    roof: "gable",
    bodyColor: "#9c9284",
    roofColor: "#4e5861",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "barracks"
  },
  "fort.barracks.large": {
    id: "fort.barracks.large",
    name: "Large Barracks",
    category: "habitation",
    widthMeters: 30,
    depthMeters: 11,
    heightMeters: 13.5,
    storeys: 3,
    baseCapacity: 130,
    roof: "gable",
    bodyColor: "#9c9284",
    roofColor: "#4e5861",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "barracks"
  },
  "fort.curtain-barracks.module": {
    id: "fort.curtain-barracks.module",
    name: "Curtain Barracks",
    category: "habitation",
    widthMeters: 8,
    depthMeters: 6,
    heightMeters: 8.5,
    storeys: 2,
    baseCapacity: 14,
    roof: "lean-to",
    bodyColor: "#9c9284",
    roofColor: "#7d4a3a",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "barracks"
  },
  "fort.gatehouse.small": {
    id: "fort.gatehouse.small",
    name: "Small Gatehouse",
    category: "habitation",
    widthMeters: 10,
    depthMeters: 8,
    heightMeters: 14,
    storeys: 3,
    baseCapacity: 12,
    roof: "battlements",
    bodyColor: "#8e887e",
    roofColor: "#767067",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.gatehouse.twin": {
    id: "fort.gatehouse.twin",
    name: "Twin-Tower Gatehouse",
    category: "habitation",
    widthMeters: 16,
    depthMeters: 10,
    heightMeters: 17,
    storeys: 3,
    baseCapacity: 24,
    roof: "battlements",
    bodyColor: "#8e887e",
    roofColor: "#767067",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.stables": {
    id: "fort.stables",
    name: "Military Stables",
    category: "logistics",
    widthMeters: 18,
    depthMeters: 8,
    heightMeters: 6.5,
    storeys: 1,
    baseCapacity: 4,
    roof: "gable",
    bodyColor: "#7a654d",
    roofColor: "#6e4c36",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.granary": {
    id: "fort.granary",
    name: "Granary & Stores",
    category: "logistics",
    widthMeters: 14,
    depthMeters: 9,
    heightMeters: 9.0,
    storeys: 2,
    baseCapacity: 0,
    roof: "gable",
    bodyColor: "#7a654d",
    roofColor: "#6e4c36",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.armory-smithy": {
    id: "fort.armory-smithy",
    name: "Armory & Smithy",
    category: "logistics",
    widthMeters: 14,
    depthMeters: 8,
    heightMeters: 7.5,
    storeys: 1,
    baseCapacity: 4,
    roof: "gable",
    bodyColor: "#7a654d",
    roofColor: "#4e5861",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.chapel": {
    id: "fort.chapel",
    name: "Garrison Chapel",
    category: "logistics",
    widthMeters: 12,
    depthMeters: 7,
    heightMeters: 12.5,
    storeys: 1,
    baseCapacity: 4,
    roof: "chapel",
    bodyColor: "#aba496",
    roofColor: "#4e5861",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "chapel"
  },
  "fort.infirmary": {
    id: "fort.infirmary",
    name: "Garrison Infirmary",
    category: "logistics",
    widthMeters: 14,
    depthMeters: 8,
    heightMeters: 8.0,
    storeys: 2,
    baseCapacity: 6,
    roof: "gable",
    bodyColor: "#aba496",
    roofColor: "#7d4a3a",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.well-cistern": {
    id: "fort.well-cistern",
    name: "Well & Cistern",
    category: "logistics",
    widthMeters: 5,
    depthMeters: 5,
    heightMeters: 4.5,
    storeys: 1,
    baseCapacity: 0,
    roof: "well",
    bodyColor: "#7f7b74",
    roofColor: "#6e4c36",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.guard-post": {
    id: "fort.guard-post",
    name: "Guard Post",
    category: "logistics",
    widthMeters: 5,
    depthMeters: 5,
    heightMeters: 5.0,
    storeys: 1,
    baseCapacity: 4,
    roof: "battlements",
    bodyColor: "#8e887e",
    roofColor: "#767067",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  },
  "fort.viaduct-pier.module": {
    id: "fort.viaduct-pier.module",
    name: "Approach Viaduct Pier",
    category: "approach",
    widthMeters: 4.5,
    depthMeters: 8.0,
    heightMeters: 20,
    storeys: 1,
    baseCapacity: 0,
    roof: "battlements",
    bodyColor: "#847e75",
    roofColor: "#847e75",
    foundationSkirtMeters: 20,
    legacyKind: "service"
  },
  "fort.stone-bridge.module": {
    id: "fort.stone-bridge.module",
    name: "Stone Moat Bridge Span",
    category: "approach",
    widthMeters: 4.5,
    depthMeters: 8.0,
    heightMeters: 6,
    storeys: 1,
    baseCapacity: 0,
    roof: "battlements",
    bodyColor: "#847e75",
    roofColor: "#847e75",
    foundationSkirtMeters: 6,
    legacyKind: "service"
  },
  "fort.drawbridge-span": {
    id: "fort.drawbridge-span",
    name: "Timber Drawbridge Span",
    category: "approach",
    widthMeters: 4.2,
    depthMeters: 5.5,
    heightMeters: 3.5,
    storeys: 1,
    baseCapacity: 0,
    roof: "gable",
    bodyColor: "#7a5f43",
    roofColor: "#7a5f43",
    foundationSkirtMeters: 2,
    legacyKind: "service"
  },
  "fort.barbican-gate": {
    id: "fort.barbican-gate",
    name: "Barbican Gatehouse",
    category: "approach",
    widthMeters: 10,
    depthMeters: 8,
    heightMeters: 11,
    storeys: 2,
    baseCapacity: 0,
    roof: "battlements",
    bodyColor: "#8e887e",
    roofColor: "#767067",
    foundationSkirtMeters: FORT_FACILITY_SKIRT_METERS,
    legacyKind: "service"
  }
};

/**
 * Drop-in hook for Phase F5 authored Blender `.glb` assets (`fortFacilityManifest.json`).
 * Returns false in Phase F4 so every placed fort facility renders via fallback massing boxes.
 */
export function hasAuthoredFortFacilityModel(_id: FortFacilityId): boolean {
  return false;
}

export interface FortCurtainEdgeSegment {
  from: Point;
  to: Point;
  inward: Point;
  lengthMeters: number;
}

export interface FortWardGateInput {
  point: Point;
  inward: Point;
  clearancePolygon: Point[];
}

export interface FortWardLayoutInput {
  wardId: "inner" | "outer";
  elevationMeters: number;
  curtainRing: Point[];
  curtainEdgeSegments: FortCurtainEdgeSegment[];
  gatePoints: FortWardGateInput[];
  buildableCourt: Point[];
  exclusionPolygons?: Point[][];
  /**
   * Where the ward's way from its gate must reach, kept open before any building is placed (design doc 1 §5.2): the
   * foot of the inner ward's way up in an outer ward, the court's middle in a single ward.
   */
  circulationGoals?: Point[];
}

/** A way kept open through a ward from its gate (design doc 1 §5.2 「城内通路」): no building stands on it. */
export interface FortWardWay {
  wardId: "inner" | "outer";
  /** Centreline from the gate to its goal. */
  line: Point[];
  widthMeters: number;
  /** The ground it keeps: a strip along each leg of `line`. */
  strips: Point[][];
}

/** A ward's way is as wide as its gate's passage (`fort.gatehouse.*`): a cart, or a column of men four abreast. */
export const FORT_WAY_WIDTH_METERS = 4.5;
/** A foot and pack way's width, where a ward is too narrow for a cart's. */
export const FORT_NARROW_WAY_WIDTH_METERS = 3;
/** How far past the buildable court, over the walk along the curtain's foot, a ward's way may run. */
const WAY_WALK_METERS = 1.5;
/** The lattice a ward's way is searched on. */
const WAY_CELL_METERS = 2;
/** How far from a gate or goal its way may start or end, where the point itself is built over or walled off. */
const WAY_SNAP_METERS = 10;

export interface PlacedFortFacility {
  id: string;
  fortFacilityId: FortFacilityId;
  wardId: "inner" | "outer";
  center: Point;
  facingRadians: number;
  widthMeters: number;
  depthMeters: number;
  heightMeters: number;
  storeys: number;
  elevationMeters: number;
  footprint: Point[];
  capacity: number;
  highSide?: Point;
  roof: FortFacilityRoofStyle;
  bodyColor: string;
  roofColor: string;
  foundationSkirtMeters: number;
}

export interface FortFacilityLayoutResult {
  facilities: PlacedFortFacility[];
  gatehouseCapacity: number;
  castleHoused: number;
  overflowPopulation: number;
  /** The open training yard, kept before the barracks are filled (design doc 1 §5.2). */
  trainingYard?: Point[];
  /** The ways kept open from each ward's gate (design doc 1 §5.2). */
  circulation: FortWardWay[];
  /** A stepped castle's facilities no tier's floor held (docs/plan/ce-meshless-fort-stepped-castle.md §6.1). */
  unplacedOnTiers?: FortFacilityId[];
}

function safeInset(ring: Point[], meters: number): Point[] | undefined {
  const out = offsetPolygon(ring, meters);
  return out.length >= 3 &&
    Math.abs(polygonArea(out)) > 1 &&
    Math.sign(polygonArea(out)) === Math.sign(polygonArea(ring))
    ? out
    : undefined;
}

function wardInwardNormal(ring: Point[], a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const sign = polygonArea(ring) < 0 ? 1 : -1;
  return [(-dy / len) * sign, (dx / len) * sign];
}

function extractCurtainEdges(court: Point[]): FortCurtainEdgeSegment[] {
  const edges: FortCurtainEdgeSegment[] = [];
  for (let i = 0; i < court.length; i++) {
    const a = court[i];
    const b = court[(i + 1) % court.length];
    const lengthMeters = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (lengthMeters < 1) continue;
    edges.push({
      from: a,
      to: b,
      inward: wardInwardNormal(court, a, b),
      lengthMeters
    });
  }
  return edges;
}

function gateInwardAndClearance(ring: Point[], gatePoint: Point): FortWardGateInput {
  let bestA = ring[0];
  let bestB = ring[1];
  let bestD = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const d = pointSegmentDistance(gatePoint, a, b);
    if (d < bestD) {
      bestD = d;
      bestA = a;
      bestB = b;
    }
  }
  const inward = wardInwardNormal(ring, bestA, bestB);
  const across: Point = [-inward[1], inward[0]];
  const hw = 3; // 6 m clearance width
  const depth = 10; // 10 m clearance depth
  const clearancePolygon: Point[] = [
    [gatePoint[0] - across[0] * hw, gatePoint[1] - across[1] * hw],
    [gatePoint[0] + across[0] * hw, gatePoint[1] + across[1] * hw],
    [gatePoint[0] + across[0] * hw + inward[0] * depth, gatePoint[1] + across[1] * hw + inward[1] * depth],
    [gatePoint[0] - across[0] * hw + inward[0] * depth, gatePoint[1] - across[1] * hw + inward[1] * depth]
  ];
  return { point: gatePoint, inward, clearancePolygon };
}

/** Where the outer ward's way meets the inner ward's way up: just past its foot, beyond its kept ground. */
function rampFootGoal(mw: FortMultiWardPlan): Point {
  const r = mw.innerRamp,
    len = Math.hypot(r.from[0] - r.to[0], r.from[1] - r.to[1]) || 1,
    away = 2 + FORT_WAY_WIDTH_METERS / 2 + 0.5;
  return [r.from[0] + ((r.from[0] - r.to[0]) / len) * away, r.from[1] + ((r.from[1] - r.to[1]) / len) * away];
}

/**
 * The way through a ward's court from `from` to `to`, `width` wide, round `obstacles`: a lattice search, its route
 * pulled taut where the court is open. Its ends snap to the nearest open ground within WAY_SNAP_METERS; undefined
 * where none joins them.
 */
export function fortWardWay(
  court: Point[],
  from: Point,
  to: Point,
  obstacles: readonly Point[][],
  width = FORT_WAY_WIDTH_METERS
): Point[] | undefined {
  const half = width / 2,
    box = polyAABB(court),
    cell = WAY_CELL_METERS,
    nx = Math.max(1, Math.ceil((box.maxX - box.minX) / cell) + 1),
    ny = Math.max(1, Math.ceil((box.maxY - box.minY) / cell) + 1),
    at = (i: number): Point => [box.minX + (i % nx) * cell, box.minY + Math.floor(i / nx) * cell],
    boxes = obstacles.map(polyAABB),
    state = new Uint8Array(nx * ny), // 0 unknown, 1 open, 2 closed
    openAt = (p: Point) =>
      pointInPolygon(p, court) &&
      !obstacles.some(
        (o, k) =>
          p[0] >= boxes[k].minX - half &&
          p[0] <= boxes[k].maxX + half &&
          p[1] >= boxes[k].minY - half &&
          p[1] <= boxes[k].maxY + half &&
          (pointInPolygon(p, o) || distToRing(p, o) < half)
      ),
    open = (i: number) => {
      if (!state[i]) state[i] = openAt(at(i)) ? 1 : 2;
      return state[i] === 1;
    },
    snap = (p: Point): number | undefined => {
      const cx = Math.round((p[0] - box.minX) / cell),
        cy = Math.round((p[1] - box.minY) / cell),
        reach = Math.ceil(WAY_SNAP_METERS / cell);
      let best: number | undefined,
        bestD = Infinity;
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++) {
          const x = cx + dx,
            y = cy + dy;
          if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
          const i = y * nx + x,
            d = Math.hypot(at(i)[0] - p[0], at(i)[1] - p[1]);
          if (d <= WAY_SNAP_METERS && d < bestD && open(i)) {
            best = i;
            bestD = d;
          }
        }
      return best;
    };
  const start = snap(from),
    goal = snap(to);
  if (start === undefined || goal === undefined) return undefined;
  const cost = new Float64Array(nx * ny).fill(Number.POSITIVE_INFINITY),
    previous = new Int32Array(nx * ny).fill(-1),
    done = new Uint8Array(nx * ny),
    queue = new Heap(),
    g = at(goal),
    guess = (i: number) => Math.hypot(at(i)[0] - g[0], at(i)[1] - g[1]);
  cost[start] = 0;
  queue.push(start, 0);
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    if (done[i]) continue;
    done[i] = 1;
    if (i === goal) break;
    const x = i % nx,
      y = Math.floor(i / nx);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const X = x + dx,
          Y = y + dy;
        if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
        const j = Y * nx + X;
        if (done[j] || !open(j)) continue;
        // A diagonal step needs both its sides open, so the way never squeezes between two corners.
        if (dx && dy && (!open(y * nx + X) || !open(Y * nx + x))) continue;
        const c = cost[i] + Math.hypot(dx, dy) * cell;
        if (c < cost[j]) {
          cost[j] = c;
          previous[j] = i;
          queue.push(j, c + guess(j));
        }
      }
  }
  if (!done[goal]) return undefined;
  const cells: Point[] = [];
  for (let i = goal; i !== -1; i = previous[i]) cells.push(at(i));
  cells.reverse();
  // Pulled taut: each leg runs on to the farthest point it sees across open ground.
  const sees = (a: Point, b: Point) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1);
    for (let k = 1; k < steps; k++)
      if (!openAt([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps])) return false;
    return true;
  };
  const line: Point[] = [cells[0]];
  for (let k = 0; k < cells.length - 1; ) {
    let far = k + 1;
    for (let j = cells.length - 1; j > far; j--)
      if (sees(cells[k], cells[j])) {
        far = j;
        break;
      }
    line.push(cells[far]);
    k = far;
  }
  return [
    from,
    ...line,
    ...(Math.hypot(to[0] - line.at(-1)![0], to[1] - line.at(-1)![1]) > 0.5 && sees(line.at(-1)!, to) ? [to] : [])
  ];
}

/** The ground a way keeps: a strip `width` wide along each leg, overlapping at its bends. */
export function fortWayStrips(line: readonly Point[], width = FORT_WAY_WIDTH_METERS): Point[][] {
  const strips: Point[][] = [];
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1],
      b = line[k],
      len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.2) continue;
    strips.push(
      createRotatedRect(
        [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        len + width,
        width,
        Math.atan2(b[1] - a[1], b[0] - a[0])
      )
    );
  }
  return strips;
}

/**
 * Construct spatial ward inputs matching Design Doc 1 §5.1 from resolved curtain & multi-ward geometry.
 */
export function buildFortWardInputs(options: {
  outerRing: Point[];
  outerGate: Point;
  wallWidthMeters: number;
  multiWard?: FortMultiWardPlan;
  mottePolygon?: Point[];
}): FortWardLayoutInput[] {
  const walkInset = -(options.wallWidthMeters / 2 + 2.0);
  if (options.multiWard) {
    const mw = options.multiWard;
    const innerCourt = safeInset(mw.innerRing, walkInset) ?? mw.innerRing;
    const outerCourt = safeInset(options.outerRing, walkInset) ?? options.outerRing;
    const innerExclusion = safeInset(mw.innerRing, 3.2) ?? mw.innerRing;
    const rampBoxes = fortInnerRampFootprints(mw.innerRamp, 2);
    return [
      {
        wardId: "inner",
        elevationMeters: mw.innerWardRiseMeters,
        curtainRing: mw.innerRing,
        curtainEdgeSegments: extractCurtainEdges(innerCourt),
        gatePoints: [gateInwardAndClearance(mw.innerRing, mw.innerGate)],
        buildableCourt: innerCourt,
        exclusionPolygons: []
      },
      {
        wardId: "outer",
        elevationMeters: 0,
        curtainRing: options.outerRing,
        curtainEdgeSegments: extractCurtainEdges(outerCourt),
        gatePoints: [gateInwardAndClearance(options.outerRing, options.outerGate)],
        buildableCourt: outerCourt,
        exclusionPolygons: [innerExclusion, ...rampBoxes],
        circulationGoals: [rampFootGoal(mw)]
      }
    ];
  }

  const singleCourt = safeInset(options.outerRing, walkInset) ?? options.outerRing;
  return [
    {
      wardId: "inner",
      elevationMeters: 0,
      curtainRing: options.outerRing,
      curtainEdgeSegments: extractCurtainEdges(singleCourt),
      gatePoints: [gateInwardAndClearance(options.outerRing, options.outerGate)],
      buildableCourt: singleCourt,
      exclusionPolygons: options.mottePolygon ? [options.mottePolygon] : [],
      circulationGoals: [polygonCentroid(singleCourt)]
    }
  ];
}

/**
 * Emit a 4-corner footprint aligned with the Design Doc 2 `+Z` entrance contract so a fallback box and a future
 * `.glb` asset share identical `(center, facing, width, depth)`:
 * - `p0 -> p1`: width `W` along local `+X` (back wall `-Z`)
 * - `p0 -> p3`: depth `D` along local `+Z` (`p2 — p3` is front entrance face)
 */
export function facilityFootprint(
  center: Point,
  widthMeters: number,
  depthMeters: number,
  frontUnit: Point
): [Point, Point, Point, Point] {
  const len = Math.hypot(frontUnit[0], frontUnit[1]) || 1;
  const fx = frontUnit[0] / len;
  const fy = frontUnit[1] / len;
  const rx = -fy;
  const ry = fx;
  const hw = widthMeters / 2;
  const hd = depthMeters / 2;
  return [
    [center[0] - rx * hw - fx * hd, center[1] - ry * hw - fy * hd],
    [center[0] + rx * hw - fx * hd, center[1] + ry * hw - fy * hd],
    [center[0] + rx * hw + fx * hd, center[1] + ry * hw + fy * hd],
    [center[0] - rx * hw + fx * hd, center[1] - ry * hw + fy * hd]
  ];
}

interface AABB {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function polyAABB(poly: Point[]): AABB {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const x = poly[i][0];
    const y = poly[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function pointInAABB(pt: Point, box: AABB): boolean {
  return pt[0] >= box.minX && pt[0] <= box.maxX && pt[1] >= box.minY && pt[1] <= box.maxY;
}

function isConvexPolygon(ring: Point[]): boolean {
  const n = ring.length;
  if (n < 3) return false;
  let sign = 0;
  let totalTurn = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const c = ring[(i + 2) % n];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const vx = c[0] - b[0];
    const vy = c[1] - b[1];
    const cross = ux * vy - uy * vx;
    const dot = ux * vx + uy * vy;
    if (Math.abs(cross) > 1e-7) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;
    }
    totalTurn += Math.atan2(cross, dot);
  }
  return sign !== 0 && Math.abs(Math.abs(totalTurn) - Math.PI * 2) < 1e-3;
}

function distToRing(pt: Point, ring: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const d = pointSegmentDistance(pt, ring[i], ring[(i + 1) % ring.length]);
    if (d < best) best = d;
  }
  return best;
}

function polygonsWithinGap(a: Point[], aBox: AABB, b: Point[], bBox: AABB, gapMeters: number): boolean {
  if (
    aBox.maxX + gapMeters < bBox.minX ||
    bBox.maxX + gapMeters < aBox.minX ||
    aBox.maxY + gapMeters < bBox.minY ||
    bBox.maxY + gapMeters < aBox.minY
  )
    return false;

  for (let i = 0; i < a.length; i++) {
    if (pointInAABB(a[i], bBox) && pointInPolygon(a[i], b)) return true;
  }
  for (let i = 0; i < b.length; i++) {
    if (pointInAABB(b[i], aBox) && pointInPolygon(b[i], a)) return true;
  }
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i];
    const a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j];
      const b1 = b[(j + 1) % b.length];
      if (segmentsIntersect(a0, a1, b0, b1)) return true;
      if (gapMeters > 0) {
        if (pointSegmentDistance(a0, b0, b1) < gapMeters || pointSegmentDistance(b0, a0, a1) < gapMeters) return true;
      }
    }
  }
  return false;
}

function rectInsideCourt(rect: Point[], court: Point[], courtConvex: boolean, outerBoundary?: Point[]): boolean {
  for (let i = 0; i < rect.length; i++) {
    if (!pointInPolygon(rect[i], court)) return false;
  }
  if (!courtConvex) {
    for (let i = 0; i < rect.length; i++) {
      const p = rect[i];
      const q = rect[(i + 1) % rect.length];
      const mid: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      if (!pointInPolygon(mid, court)) return false;
      for (let k = 0; k < court.length; k++) {
        if (segmentsIntersect(p, q, court[k], court[(k + 1) % court.length])) return false;
      }
    }
  }
  if (outerBoundary) {
    for (let i = 0; i < rect.length; i++) {
      if (!pointInPolygon(rect[i], outerBoundary)) return false;
    }
  }
  return true;
}

function principalAxis(ring: Point[]): Point {
  const c = polygonCentroid(ring);
  let sxx = 0,
    sxy = 0,
    syy = 0;
  for (const p of ring) {
    const dx = p[0] - c[0];
    const dy = p[1] - c[1];
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return [Math.cos(ang), Math.sin(ang)];
}

export interface LayoutFortFacilitiesInput {
  wards: FortWardLayoutInput[];
  targetCapacity: number;
  seed: string;
  hasInnerGate?: boolean;
  motteSummitKeep?: { center: Point; elevationMeters: number; radiusMeters: number };
  outerBoundary?: Point[];
}

/**
 * Plan all interior fort military facilities across single- or multi-ward courts according to Design Doc 1 §5 and
 * Design Doc 2 §2–§3, keeping gate clearances open and scaling barracks to achieve 100% garrison capacity whenever
 * court geometry permits.
 */
export function layoutFortFacilities(input: LayoutFortFacilitiesInput): FortFacilityLayoutResult {
  const rng = makeRng(`${input.seed}:fort:facilities`);
  const wards = input.wards;
  const innerWard = wards.find(w => w.wardId === "inner") ?? wards[0];
  const outerWard = wards.find(w => w.wardId === "outer");
  const isMultiWard = !!outerWard && innerWard !== outerWard;

  const target = Math.max(0, Math.round(input.targetCapacity));
  const facilities: PlacedFortFacility[] = [];

  type PreferMode = "center" | "perimeter" | "near-gate" | "quiet";
  interface OccupiedBox {
    poly: Point[];
    box: AABB;
  }
  interface RawCandidate {
    pt: Point;
    distEdge: number;
    distCenter: number;
    distGate: number;
  }
  interface ScoredCandidate {
    pt: Point;
    distEdge: number;
    score: number;
  }
  interface WardState {
    ward: FortWardLayoutInput;
    court: Point[];
    courtConvex: boolean;
    courtBox: AABB;
    center: Point;
    gatePt: Point;
    axes: Point[];
    squareAxes: Point[];
    occupied: OccupiedBox[];
    staticOccupiedCount: number;
    rawGridCache: Map<number, RawCandidate[]>;
    sortedGridCache: Map<string, ScoredCandidate[]>;
  }

  const dedupAxes = (ward: FortWardLayoutInput, center: Point): { axes: Point[]; squareAxes: Point[] } => {
    const raw: Point[] = [];
    if (ward.gatePoints[0]) raw.push(ward.gatePoints[0].inward);
    const axis = principalAxis(ward.buildableCourt);
    raw.push(axis, [-axis[1], axis[0]]);
    for (const edge of ward.curtainEdgeSegments.slice(0, 4)) raw.push(edge.inward);
    if (!ward.gatePoints[0]) {
      const dl = Math.hypot(center[0], center[1]);
      if (dl > 1e-3) raw.push([center[0] / dl, center[1] / dl]);
    }
    const axes: Point[] = [];
    for (const dir of raw) {
      if (axes.every(d => Math.abs(d[0] * dir[0] + d[1] * dir[1]) < 0.96)) axes.push(dir);
    }
    const squareAxes: Point[] = [];
    for (const dir of axes) {
      if (
        squareAxes.every(
          d => Math.abs(d[0] * dir[0] + d[1] * dir[1]) < 0.96 && Math.abs(d[0] * dir[1] - d[1] * dir[0]) < 0.96
        )
      ) {
        squareAxes.push(dir);
      }
    }
    return { axes, squareAxes };
  };

  const wardStates = new Map<FortWardLayoutInput, WardState>();
  for (const w of wards) {
    const court = w.buildableCourt;
    const center = polygonCentroid(court);
    const gatePt = w.gatePoints[0]?.point ?? center;
    const occupied: OccupiedBox[] = [
      ...w.gatePoints.map(g => ({ poly: g.clearancePolygon, box: polyAABB(g.clearancePolygon) })),
      ...(w.exclusionPolygons ?? []).map(poly => ({ poly, box: polyAABB(poly) }))
    ];
    const { axes, squareAxes } = dedupAxes(w, center);
    wardStates.set(w, {
      ward: w,
      court,
      courtConvex: isConvexPolygon(court),
      courtBox: polyAABB(court),
      center,
      gatePt,
      axes,
      squareAxes,
      occupied,
      staticOccupiedCount: occupied.length,
      rawGridCache: new Map(),
      sortedGridCache: new Map()
    });
  }

  // The ways through each ward from its gate (design doc 1 §5.2): kept before any building is placed, so none stands
  // across the way from the outer gate to the inner ward's way up, or to the court's middle.
  const circulation: FortWardWay[] = [];
  for (const w of wards) {
    const ws = wardStates.get(w)!,
      gate = w.gatePoints[0];
    if (!gate) continue;
    // The way may run along the curtain's foot, over the walk round the court (a Roman fort's road under its
    // rampart); where the ward is too narrow for a cart's way it is a narrower foot and pack way.
    const ground = safeInset(ws.court, WAY_WALK_METERS) ?? ws.court;
    for (const goal of w.circulationGoals ?? [])
      for (const width of [FORT_WAY_WIDTH_METERS, FORT_NARROW_WAY_WIDTH_METERS]) {
        const line = fortWardWay(ground, gate.point, goal, w.exclusionPolygons ?? [], width);
        if (!line) continue;
        const strips = fortWayStrips(line, width);
        circulation.push({ wardId: w.wardId, line, widthMeters: width, strips });
        for (const poly of strips) ws.occupied.push({ poly, box: polyAABB(poly) });
        break;
      }
    ws.staticOccupiedCount = ws.occupied.length;
  }

  // Step A: Gatehouse capacity is integral to outer/inner defensive gates (§2.2, §3.1).
  const outerGateId: FortFacilityId = target >= 150 ? "fort.gatehouse.twin" : "fort.gatehouse.small";
  let gatehouseCapacity = FORT_FACILITY_CATALOG[outerGateId].baseCapacity;
  if (input.hasInnerGate) {
    gatehouseCapacity += FORT_FACILITY_CATALOG["fort.gatehouse.small"].baseCapacity;
  }
  let housedSoFar = gatehouseCapacity;

  let seq = 0;
  const recordFacility = (
    ward: FortWardLayoutInput,
    specId: FortFacilityId,
    center: Point,
    frontUnit: Point,
    footprint: Point[],
    overrides: Partial<
      Pick<
        PlacedFortFacility,
        "widthMeters" | "depthMeters" | "heightMeters" | "storeys" | "elevationMeters" | "capacity" | "highSide"
      >
    > = {}
  ): PlacedFortFacility => {
    const spec = FORT_FACILITY_CATALOG[specId];
    const len = Math.hypot(frontUnit[0], frontUnit[1]) || 1;
    const facingRadians = Math.atan2(frontUnit[1] / len, frontUnit[0] / len);
    const capacity = overrides.capacity ?? spec.baseCapacity;
    const entry: PlacedFortFacility = {
      id: `fort:fac:${++seq}`,
      fortFacilityId: specId,
      wardId: ward.wardId,
      center,
      facingRadians,
      widthMeters: overrides.widthMeters ?? spec.widthMeters,
      depthMeters: overrides.depthMeters ?? spec.depthMeters,
      heightMeters: overrides.heightMeters ?? spec.heightMeters,
      storeys: overrides.storeys ?? spec.storeys,
      elevationMeters: overrides.elevationMeters ?? ward.elevationMeters,
      footprint,
      capacity,
      ...(overrides.highSide ? { highSide: overrides.highSide } : {}),
      roof: spec.roof,
      bodyColor: spec.bodyColor,
      roofColor: spec.roofColor,
      foundationSkirtMeters: spec.foundationSkirtMeters
    };
    facilities.push(entry);
    housedSoFar += capacity;
    wardStates.get(ward)!.occupied.push({ poly: footprint, box: polyAABB(footprint) });
    return entry;
  };

  const pointInsideAny = (pt: Point, occupied: OccupiedBox[], count: number): boolean => {
    for (let i = 0; i < count; i++) {
      const occ = occupied[i];
      if (pointInAABB(pt, occ.box) && pointInPolygon(pt, occ.poly)) return true;
    }
    return false;
  };

  const canPlaceInWard = (ward: FortWardLayoutInput, footprint: Point[], gapMeters: number): boolean => {
    if (!simpleContour(footprint, true)) return false;
    const ws = wardStates.get(ward)!;
    if (!rectInsideCourt(footprint, ws.court, ws.courtConvex, input.outerBoundary)) return false;
    const fpBox = polyAABB(footprint);
    for (const occ of ws.occupied) {
      if (polygonsWithinGap(footprint, fpBox, occ.poly, occ.box, gapMeters)) return false;
    }
    return true;
  };

  const getSortedCandidates = (ws: WardState, prefer: PreferMode, step: number): ScoredCandidate[] => {
    const key = `${prefer}:${step}`;
    const cached = ws.sortedGridCache.get(key);
    if (cached) return cached;

    let raw = ws.rawGridCache.get(step);
    if (!raw) {
      raw = [];
      const { court, courtBox, center, gatePt, occupied, staticOccupiedCount } = ws;
      for (let x = courtBox.minX + step / 2; x <= courtBox.maxX - step / 2; x += step) {
        for (let y = courtBox.minY + step / 2; y <= courtBox.maxY - step / 2; y += step) {
          const pt: Point = [x, y];
          if (!pointInPolygon(pt, court)) continue;
          if (staticOccupiedCount > 0 && pointInsideAny(pt, occupied, staticOccupiedCount)) continue;
          raw.push({
            pt,
            distEdge: distToRing(pt, court),
            distCenter: Math.hypot(x - center[0], y - center[1]),
            distGate: Math.hypot(x - gatePt[0], y - gatePt[1])
          });
        }
      }
      ws.rawGridCache.set(step, raw);
    }

    const sorted: ScoredCandidate[] = raw.map(c => {
      let score: number;
      if (prefer === "center") {
        score = -c.distCenter - Math.max(0, 8 - c.distEdge) * 2;
      } else if (prefer === "near-gate") {
        score = -c.distGate - c.distEdge * 0.4;
      } else if (prefer === "quiet") {
        score = c.distGate * 0.6 - c.distEdge * 0.5;
      } else {
        // Prefer closer to perimeter so the central training yard stays open.
        score = -c.distEdge * 1.4 + c.distCenter * 0.35;
      }
      return { pt: c.pt, distEdge: c.distEdge, score };
    });
    sorted.sort((a, b) => b.score - a.score);
    ws.sortedGridCache.set(key, sorted);
    return sorted;
  };

  const tryPlaceInWard = (
    ward: FortWardLayoutInput,
    specId: FortFacilityId,
    options: {
      prefer?: PreferMode;
      gapMeters?: number;
      stepMeters?: number;
      widthOverride?: number;
      depthOverride?: number;
      heightOverride?: number;
      storeysOverride?: number;
      capacityOverride?: number;
      cursors?: Map<string, number>;
      cursorKey?: string;
    } = {}
  ): PlacedFortFacility | undefined => {
    const ws = wardStates.get(ward)!;
    const prefer: PreferMode = options.prefer ?? "perimeter";
    const step = options.stepMeters ?? 3.5;
    const candidates = getSortedCandidates(ws, prefer, step);
    const startIdx = options.cursorKey && options.cursors ? (options.cursors.get(options.cursorKey) ?? 0) : 0;
    if (startIdx >= candidates.length) return undefined;

    const spec = FORT_FACILITY_CATALOG[specId];
    const w = options.widthOverride ?? spec.widthMeters;
    const d = options.depthOverride ?? spec.depthMeters;
    const gap = options.gapMeters ?? 1.5;
    const minHalf = Math.min(w, d) / 2;
    const circumRadius = Math.hypot(w, d) / 2;
    const dirs = Math.abs(w - d) < 1e-6 ? ws.squareAxes : ws.axes;
    const outerBoundary = input.outerBoundary;

    for (let i = startIdx; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.distEdge < minHalf - 1e-6) continue;
      if (pointInsideAny(c.pt, ws.occupied, ws.occupied.length)) continue;
      const guaranteedInsideCourt = c.distEdge > circumRadius + 1e-6;

      for (const dir of dirs) {
        const fp = facilityFootprint(c.pt, w, d, dir);
        if (!guaranteedInsideCourt) {
          if (!rectInsideCourt(fp, ws.court, ws.courtConvex, outerBoundary)) continue;
        } else if (outerBoundary) {
          let allInOuter = true;
          for (let k = 0; k < fp.length; k++) {
            if (!pointInPolygon(fp[k], outerBoundary)) {
              allInOuter = false;
              break;
            }
          }
          if (!allInOuter) continue;
        }
        const fpBox = polyAABB(fp);
        let overlaps = false;
        for (let m = 0; m < ws.occupied.length; m++) {
          const occ = ws.occupied[m];
          if (polygonsWithinGap(fp, fpBox, occ.poly, occ.box, gap)) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        const towardCenter = (ws.center[0] - c.pt[0]) * dir[0] + (ws.center[1] - c.pt[1]) * dir[1];
        const frontUnit: Point = towardCenter >= 0 ? dir : [-dir[0], -dir[1]];
        const finalFp = frontUnit === dir ? fp : facilityFootprint(c.pt, w, d, frontUnit);
        if (options.cursorKey && options.cursors) options.cursors.set(options.cursorKey, i + 1);
        return recordFacility(ward, specId, c.pt, frontUnit, finalFp, {
          widthMeters: w,
          depthMeters: d,
          ...(options.heightOverride !== undefined ? { heightMeters: options.heightOverride } : {}),
          ...(options.storeysOverride !== undefined ? { storeys: options.storeysOverride } : {}),
          ...(options.capacityOverride !== undefined ? { capacity: options.capacityOverride } : {})
        });
      }
    }
    if (options.cursorKey && options.cursors) options.cursors.set(options.cursorKey, candidates.length);
    return undefined;
  };

  // Step B: Core command & keep facilities in inner ward (§2.2).
  if (input.motteSummitKeep) {
    const m = input.motteSummitKeep;
    const spec = FORT_FACILITY_CATALOG["fort.keep-tower.small"];
    const side = Math.min(spec.widthMeters, Math.max(6, m.radiusMeters * 1.15));
    const front: Point = [0, -1];
    const fp = facilityFootprint(m.center, side, side, front);
    recordFacility(innerWard, "fort.keep-tower.small", m.center, front, fp, {
      widthMeters: side,
      depthMeters: side,
      elevationMeters: m.elevationMeters,
      capacity: spec.baseCapacity
    });
  } else {
    const keepId: FortFacilityId = target >= 300 ? "fort.keep-tower.large" : "fort.keep-tower.small";
    const keepPlaced =
      tryPlaceInWard(innerWard, keepId, { prefer: "center", gapMeters: 1.5, stepMeters: 2.5 }) ??
      (keepId === "fort.keep-tower.large"
        ? tryPlaceInWard(innerWard, "fort.keep-tower.small", { prefer: "center", gapMeters: 1.2, stepMeters: 2.5 })
        : undefined);
    if (!keepPlaced && isMultiWard && outerWard) {
      tryPlaceInWard(outerWard, "fort.keep-tower.small", { prefer: "center", gapMeters: 1.2, stepMeters: 3.0 });
    }
  }

  if (target >= 80) {
    tryPlaceInWard(innerWard, "fort.officers-hall", { prefer: "center", gapMeters: 1.5, stepMeters: 3.0 });
    tryPlaceInWard(innerWard, "fort.chapel", { prefer: "quiet", gapMeters: 1.4, stepMeters: 3.0 }) ??
      (outerWard ? tryPlaceInWard(outerWard, "fort.chapel", { prefer: "quiet", gapMeters: 1.4 }) : undefined);
  }

  // Wells: 1 in inner ward courtyard (+ 1 in outer ward when multi-ward).
  tryPlaceInWard(innerWard, "fort.well-cistern", { prefer: "center", gapMeters: 1.5, stepMeters: 3.0 });
  if (isMultiWard && outerWard) {
    tryPlaceInWard(outerWard, "fort.well-cistern", { prefer: "near-gate", gapMeters: 1.5, stepMeters: 3.5 });
  }

  // Step C: Place initial curtain-wall barracks along straight curtain segments (§2.2).
  const placeCurtainRuns = (ward: FortWardLayoutInput, maxRuns: number, storeys: number, gapMeters: number) => {
    let placedCount = 0;
    const unit = FORT_FACILITY_CATALOG["fort.curtain-barracks.module"];
    const d = unit.depthMeters;
    const h = storeys >= 3 ? unit.heightMeters + 3.0 : unit.heightMeters;
    const edges = [...ward.curtainEdgeSegments].sort((a, b) => b.lengthMeters - a.lengthMeters);
    for (const edge of edges) {
      if (placedCount >= maxRuns) break;
      const len = edge.lengthMeters;
      if (len < unit.widthMeters + 4) continue;
      const along: Point = [(edge.to[0] - edge.from[0]) / len, (edge.to[1] - edge.from[1]) / len];
      const inward = edge.inward;
      for (let count = 3; count >= 1; count--) {
        if (placedCount >= maxRuns) break;
        const w = unit.widthMeters * count;
        if (w > len - 4) continue;
        for (let s = 2 + w / 2; s + w / 2 <= len - 2; s += w + 3) {
          if (placedCount >= maxRuns) break;
          const center: Point = [
            edge.from[0] + along[0] * s + inward[0] * (d / 2 + 0.15),
            edge.from[1] + along[1] * s + inward[1] * (d / 2 + 0.15)
          ];
          if (ward.gatePoints.some(g => Math.hypot(center[0] - g.point[0], center[1] - g.point[1]) < 10 + w / 2)) {
            continue;
          }
          const fp = facilityFootprint(center, w, d, inward);
          if (!canPlaceInWard(ward, fp, gapMeters)) continue;
          const cap = Math.floor((w * d * storeys) / FORT_BARRACKS_M2_PER_SOLDIER);
          const highSide: Point = [center[0] - inward[0] * (d / 2), center[1] - inward[1] * (d / 2)];
          recordFacility(ward, "fort.curtain-barracks.module", center, inward, fp, {
            widthMeters: w,
            depthMeters: d,
            heightMeters: h,
            storeys,
            capacity: cap,
            highSide
          });
          placedCount++;
        }
      }
    }
    return placedCount;
  };

  const primaryWard = outerWard ?? innerWard;
  // The training yard (design doc 1 §5.2): an open square kept by the primary ward's way, before the barracks fill the
  // court, nearest its middle where it fits.
  const ySide = target >= 350 ? 14 : 10;
  let trainingYard: Point[] | undefined;
  {
    const ws = wardStates.get(primaryWard)!,
      angle = rng() * 0.2;
    for (const c of getSortedCandidates(ws, "center", 3)) {
      const yard = createRotatedRect(c.pt, ySide, ySide, angle);
      if (canPlaceInWard(primaryWard, yard, 0.5)) {
        trainingYard = yard;
        ws.occupied.push({ poly: yard, box: polyAABB(yard) });
        break;
      }
    }
  }
  const curtainStoreys = target >= 350 ? 3 : 2;
  if (target > 80) {
    placeCurtainRuns(primaryWard, 2, curtainStoreys, 1.5);
  }

  // Step D: Required logistics & support facilities by garrison tier (§2.2).
  // Cap interior logistics counts to the fort curtain's maximum saturation scale; overflow sleeps in the outer camp.
  const logisticsQueue: { id: FortFacilityId; prefer: "perimeter" | "near-gate" | "quiet" }[] = [];
  if (target <= 80) {
    logisticsQueue.push({ id: "fort.granary", prefer: "perimeter" });
    logisticsQueue.push({ id: "fort.guard-post", prefer: "near-gate" });
  } else if (target <= 350) {
    logisticsQueue.push({ id: "fort.stables", prefer: "near-gate" });
    logisticsQueue.push({ id: "fort.granary", prefer: "perimeter" });
    if (target >= 200) logisticsQueue.push({ id: "fort.granary", prefer: "perimeter" });
    logisticsQueue.push({ id: "fort.armory-smithy", prefer: "perimeter" });
  } else {
    const interiorScale = Math.min(target, 2000);
    const stablesCount = target > 1000 ? Math.min(6, Math.max(2, Math.floor(interiorScale / 300))) : 2;
    const granaryCount =
      target > 1000 ? Math.min(8, Math.max(3, Math.floor(interiorScale / 250))) : target >= 700 ? 3 : 2;
    const armoryCount = target >= 700 ? 2 : 1;
    for (let i = 0; i < stablesCount; i++) logisticsQueue.push({ id: "fort.stables", prefer: "near-gate" });
    for (let i = 0; i < granaryCount; i++) logisticsQueue.push({ id: "fort.granary", prefer: "perimeter" });
    for (let i = 0; i < armoryCount; i++) logisticsQueue.push({ id: "fort.armory-smithy", prefer: "perimeter" });
    logisticsQueue.push({ id: "fort.infirmary", prefer: "quiet" });
  }

  const logisticsCursors = new Map<string, number>();
  for (const item of logisticsQueue) {
    const placed = tryPlaceInWard(primaryWard, item.id, {
      prefer: item.prefer,
      gapMeters: 1.4,
      stepMeters: 3.5,
      cursors: logisticsCursors,
      cursorKey: `${primaryWard.wardId}:${item.id}:${item.prefer}`
    });
    if (!placed && isMultiWard) {
      tryPlaceInWard(innerWard, item.id, {
        prefer: item.prefer,
        gapMeters: 1.2,
        stepMeters: 3.0,
        cursors: logisticsCursors,
        cursorKey: `${innerWard.wardId}:${item.id}:${item.prefer}`
      });
    }
  }

  // Step E: Housing fill loop until castleHoused >= targetCapacity or space is exhausted (§2.2).
  const wardOrder = isMultiWard ? [outerWard!, innerWard] : [innerWard];

  for (const pass of [
    { gap: 1.5, step: 3.5 },
    { gap: 0.8, step: 2.5 }
  ]) {
    const passCursors = new Map<string, number>();
    const curtainExhausted = new Set<string>();
    let progress = true;
    while (housedSoFar < target && progress) {
      progress = false;
      const deficit = target - housedSoFar;
      const tryList: FortFacilityId[] =
        deficit >= 95
          ? ["fort.barracks.large", "fort.barracks.medium", "fort.barracks.small"]
          : deficit >= 40
            ? ["fort.barracks.medium", "fort.barracks.small"]
            : ["fort.barracks.small", "fort.guard-post"];

      for (const ward of wardOrder) {
        for (const id of tryList) {
          const hit = tryPlaceInWard(ward, id, {
            prefer: "perimeter",
            gapMeters: pass.gap,
            stepMeters: pass.step,
            cursors: passCursors,
            cursorKey: `${ward.wardId}:${id}`
          });
          if (hit) {
            progress = true;
            break;
          }
        }
        if (progress) break;
        if (!curtainExhausted.has(ward.wardId)) {
          if (placeCurtainRuns(ward, 2, curtainStoreys, pass.gap) > 0) {
            progress = true;
            break;
          }
          curtainExhausted.add(ward.wardId);
        }
      }
    }

    // If tight geometry still leaves a deficit, upgrade 2-storey barracks/curtain-barracks up to 3 storeys.
    if (housedSoFar < target) {
      for (const f of facilities) {
        if (housedSoFar >= target) break;
        if (
          f.storeys < 3 &&
          (f.fortFacilityId === "fort.curtain-barracks.module" || f.fortFacilityId === "fort.barracks.medium")
        ) {
          const oldStoreys = f.storeys;
          const oldCap = f.capacity;
          f.storeys = 3;
          f.heightMeters += 3.0;
          f.capacity =
            f.fortFacilityId === "fort.curtain-barracks.module"
              ? Math.floor((f.widthMeters * f.depthMeters * 3) / FORT_BARRACKS_M2_PER_SOLDIER)
              : Math.round((oldCap * 3) / oldStoreys);
          housedSoFar += f.capacity - oldCap;
        }
      }
    }
  }

  return {
    facilities,
    gatehouseCapacity,
    castleHoused: housedSoFar,
    overflowPopulation: Math.max(0, target - housedSoFar),
    ...(trainingYard ? { trainingYard } : {}),
    circulation
  };
}
