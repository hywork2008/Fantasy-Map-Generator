import { curveCatmullRom, line } from "d3";
import Delaunator from "delaunator";
import type { AppServices } from "@/context/appServices";
import { appServices } from "@/context/appServices";
import type { ViewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import { getRaceById } from "@/data/races";
import { BankRouteGraph } from "@/services/bankRouteGraph";
import {
  type HarbourLanes,
  prepareHarbourLanes,
  RIVER_QUAY_LEG_MAX_METERS,
  type RiverLaneCentreline,
  riverLaneGeometry,
  seaLaneEdgeOpen,
  seaLaneGeometry,
  seaLaneQuay
} from "@/services/harbourLanes";
import { riverQuay } from "@/services/harbourModel";
import { harbourModelEnabled } from "@/services/harbourSiting";
import { riverCenterline, riverMouthAtCoast } from "@/services/riverCoastCut";
import { catmullRomRiverCubics } from "@/services/riverCurveGeometry";
import {
  NO_RIVER_ROAD_CONVERGENCE,
  resolveRiverCrossingsForRoutes,
  resolveRiverRouteCrossings
} from "@/services/riverRouteCrossings";
import { DEFAULT_ROUTE_GRADE_THRESHOLDS, sampleEdgeGrade } from "@/services/routeGrade";
import { densifyLandRoutePoints, routeRenderPoints } from "@/services/routeRenderGeometry";
import { findClosestCell } from "@/services/worldCellLookup";
import { generateWorldLandConnections } from "@/services/worldLandConnectionRuntime";
import { pow } from "@/simulation/deterministicMath";
import { markLoadRepairCurrent } from "@/simulation/loadRepairs";
import { mapSetting } from "@/simulation/mapOptions";
import type {
  Burg,
  InternationalRoutePolicy,
  LandRouteGenerationMode,
  PrunedRoute,
  Route,
  SeaRouteGenerationMode,
  State
} from "@/types/models";
import type { PackedGraph } from "@/types/PackedGraph";
import type { WorldState } from "@/types/WorldState";
import { distanceSquared, findPath, getAdjective, getPortAnchorPosition, ra, rn, round, rw } from "@/utils";
import { TIME } from "@/utils/debug";
import type { RelationKey } from "@/utils/diplomacyRelations";
import { allowsGeneratedSeaLanes } from "@/utils/frontierStartMode";
import { isLand } from "@/utils/graphUtils";
import { normalizeHeightExponent } from "@/utils/height";
import { mapUnitMeters } from "@/utils/mapUnitMeters";
import { isTrueOceanPortBurg } from "@/utils/oceanPort";
import { RIVER_CARGO_VESSEL, SEA_SAILING_VESSEL } from "@/utils/riverCrossing";
import { isRiverLane, isSeaLane } from "@/utils/routeVessel";
import { measureGenerationStep } from "./generationProfiler";
import { MIN_NAVIGABLE_FLUX, Rivers } from "./river-generator";
import { buildRiverNavigationGraph, findDownstreamRiverPath } from "./riverNavigationGraph";
import { getSettlementBaseSize } from "./settlementSuitability";
import type { Point } from "./voronoi";

/** The river curve (riverCoastCut RIVER_CURVE_ALPHA): river lanes on harbour-model maps follow it. */
const RIVER_LANE_CURVE_ALPHA = 0.1;
const ROUTES_SHARP_ANGLE = 135;
const ROUTES_VERY_SHARP_ANGLE = 115;

// Hoisted out of getPath(), which is called once per route on every redraw.
const ROUTE_CURVES: Record<string, import("d3").CurveFactory | import("d3").CurveFactoryLineOnly> = {
  roads: curveCatmullRom.alpha(0.1),
  trails: curveCatmullRom.alpha(0.1),
  searoutes: curveCatmullRom.alpha(0.5),
  railways: curveCatmullRom.alpha(0.1),
  default: curveCatmullRom.alpha(0.1)
};

const MIN_PASSABLE_SEA_TEMP = -4;
/**
 * A pruned route's gap is repaired only near the route: its bounding box grown by half its
 * larger side, but at least this many grid spacings, bounds both the connectivity check and
 * the detour search.
 */
const DETOUR_REGION_MIN_MARGIN_SPACINGS = 8;
/** Detour searches per network component before an impassable river is given up on. */
const MAX_DETOUR_ATTEMPTS = 8;
const PEACEFUL_ROUTE_RELATIONS: ReadonlySet<RelationKey> = new Set([
  "Ally",
  "Friendly",
  "Neutral",
  "Vassal",
  "Suzerain"
]);
const ROUTE_TYPE_MODIFIERS: Record<string, number> = {
  "-1": 1, // coastline
  "-2": 1.8, // sea
  "-3": 4, // open sea
  "-4": 6, // ocean
  default: 8 // far ocean
};

/**
 * Land-route pathfinding elevation aversion (docs/plan/land-route-elevation-cost.md §2.2,
 * revised per §"wagon-plausibility review" to grade the climb term in real terrain, not the
 * raw pack height index — see `landRouteSlopeModifier`).
 *
 * Goals (default aversion = 1):
 * - Mild hills / short mid-ridge (~h 50, ~500 m) may stay if far shorter than a valley loop.
 * - High peaks (h ≥ ~52, ≳600 m; e.g. 1227 m cells) lose to longer lowland corridors.
 * - Sole mountain passes still connect (cost is large but finite).
 *
 * Peak term is uncapped so a single 1000 m+ cell can outweigh a long planar detour.
 */
export type LandRouteMode = "roads" | "trails";

/**
 * How many domestic hubs a capital's paved roads reach. Rome paved some 80,000 km of roads that
 * tied provincial towns to the capital, far denser than the medieval norm; late antiquity still
 * had most of them (docs/plan/classical-antiquity-historical-period.md §5.2).
 */
export function domesticRoadHubPolicy(period: string | undefined): { maxHubs: number; perSqrt: number } {
  if (period === "classicalAntiquity") return { maxHubs: 8, perSqrt: 2 };
  if (period === "lateAntiquity") return { maxHubs: 5, perSqrt: 1.5 };
  return { maxHubs: 3, perSqrt: 1 };
}

/** Soft height bias starts above this pack height index (~116 m at exp 1.8). */
const LAND_ROUTE_ELEVATION_H0 = 32;
const LAND_ROUTE_HEIGHT_SOFT = 1.2;
/** Climb (grade) scale — same shape as before, re-based onto a physical unit (see below). */
const LAND_ROUTE_SLOPE_S = 1.4;
const LAND_ROUTE_SLOPE_Q = 1.3;
/**
 * Hard peak barrier starts strictly above this height. At heightExponent 1.8:
 * h=55 ≈665 m is still allowed as a short local ridge (Nesia 5100–5101–5102–5272);
 * h=70 ≈1227 m (cell 5271) is heavily penalized so it is not used as a shortcut.
 */
const LAND_ROUTE_PEAK_H0 = 55;
const LAND_ROUTE_PEAK_K = 20;
const LAND_ROUTE_PEAK_REF = 10;
const LAND_ROUTE_PEAK_P = 2.5;
/** Trails tolerate steeper / higher ground better than roads. */
const LAND_ROUTE_TRAILS_SENSITIVITY = 0.6;

/**
 * Clamp generation aversion strength. 0 disables height/slope penalties;
 * 1 matches the plan defaults; values above 1 amplify them.
 */
export function clampLandRouteElevationAversion(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return 1;
  return Math.min(3, Math.max(0, raw));
}

/** Soft absolute-height factor (exported for unit tests). */
export function landRouteElevationModifier(h: number, sensitivity = 1, aversion = 1): number {
  const span = 100 - LAND_ROUTE_ELEVATION_H0;
  const base = Math.max(0, h - LAND_ROUTE_ELEVATION_H0) / span;
  return 1 + LAND_ROUTE_HEIGHT_SOFT * sensitivity * aversion * base;
}

/**
 * Climb-only slope multiplier, driven by real grade (rise/run — the same `grade` quantity
 * `sampleEdgeGrade()` computes for travel time in `src/services/routeGrade.ts`), not the raw
 * pack height-index difference. `heightToMeters` is convex, so an equal index-Δh represents a
 * far larger real climb at high altitude than at low altitude; keying the slope term to the raw
 * index conflated "how much the abstract index changed" with "how hard this specific climb was"
 * for a laden wagon. Grading it in real terrain also lets this term and the travel-side
 * hardPass/wagonHard classification (`DEFAULT_ROUTE_GRADE_THRESHOLDS.G_hard`, 15%) agree on what
 * counts as a rough climb, instead of a road being drawn through a hop the travel model then
 * independently flags as too steep for a cart.
 *
 * `grade` is signed (positive = uphill); descents (`grade <= 0`) get no bonus or extra penalty —
 * gravity assists a laden wagon downhill even though braking/control is a real, separate concern
 * this model does not represent.
 */
export function landRouteSlopeModifier(grade: number, sensitivity = 1, aversion = 1): number {
  if (grade <= 0) return 1;
  return (
    1 +
    LAND_ROUTE_SLOPE_S * sensitivity * aversion * pow(grade / DEFAULT_ROUTE_GRADE_THRESHOLDS.G_hard, LAND_ROUTE_SLOPE_Q)
  );
}

/** Uncapped peak multiplier for heights above LAND_ROUTE_PEAK_H0. */
export function landRoutePeakMultiplier(hTo: number, sensitivity = 1, aversion = 1): number {
  const peak = Math.max(0, hTo - LAND_ROUTE_PEAK_H0);
  if (peak === 0) return 1;
  return 1 + LAND_ROUTE_PEAK_K * sensitivity * aversion * pow(peak / LAND_ROUTE_PEAK_REF, LAND_ROUTE_PEAK_P);
}

/** Combined terrain multiplier (no low cap — high peaks may be arbitrarily expensive). */
export function landRouteTerrainMultiplier(hTo: number, grade: number, sensitivity = 1, aversion = 1): number {
  return (
    landRouteElevationModifier(hTo, sensitivity, aversion) *
    landRouteSlopeModifier(grade, sensitivity, aversion) *
    landRoutePeakMultiplier(hTo, sensitivity, aversion)
  );
}

function landRouteSensitivity(mode: LandRouteMode): number {
  return mode === "trails" ? LAND_ROUTE_TRAILS_SENSITIVITY : 1;
}

type RouteGraphEdge = { from: number; to: number; triangleIndex: number };
type PortEdge = [number, number];
type StateFeatureBurgGroup = { feature: number; stateId: number; burgs: Burg[] };
type FeatureBurgGroup = { feature: number; burgs: Burg[] };
type AutonomousBurgGroup = { feature: number; burgs: Burg[]; allowedCells?: ReadonlySet<number> };

// name generator data
const models: Record<string, Record<string, number>> = {
  roads: {
    burg_suffix: 3,
    prefix_suffix: 6,
    the_descriptor_prefix_suffix: 2,
    the_descriptor_burg_suffix: 1
  },
  trails: { burg_suffix: 8, prefix_suffix: 1, the_descriptor_burg_suffix: 1 },
  searoutes: {
    burg_suffix: 4,
    prefix_suffix: 2,
    the_descriptor_prefix_suffix: 1
  }
};

const prefixes: string[] = [
  "King",
  "Queen",
  "Military",
  "Old",
  "New",
  "Ancient",
  "Royal",
  "Imperial",
  "Great",
  "Grand",
  "High",
  "Silver",
  "Dragon",
  "Shadow",
  "Star",
  "Mystic",
  "Whisper",
  "Eagle",
  "Golden",
  "Crystal",
  "Enchanted",
  "Frost",
  "Moon",
  "Sun",
  "Thunder",
  "Phoenix",
  "Sapphire",
  "Celestial",
  "Wandering",
  "Echo",
  "Twilight",
  "Crimson",
  "Serpent",
  "Iron",
  "Forest",
  "Flower",
  "Whispering",
  "Eternal",
  "Frozen",
  "Rain",
  "Luminous",
  "Stardust",
  "Arcane",
  "Glimmering",
  "Jade",
  "Ember",
  "Azure",
  "Gilded",
  "Divine",
  "Shadowed",
  "Cursed",
  "Moonlit",
  "Sable",
  "Everlasting",
  "Amber",
  "Nightshade",
  "Wraith",
  "Scarlet",
  "Platinum",
  "Whirlwind",
  "Obsidian",
  "Ethereal",
  "Ghost",
  "Spike",
  "Dusk",
  "Raven",
  "Spectral",
  "Burning",
  "Verdant",
  "Copper",
  "Velvet",
  "Falcon",
  "Enigma",
  "Glowing",
  "Silvered",
  "Molten",
  "Radiant",
  "Astral",
  "Wild",
  "Flame",
  "Amethyst",
  "Aurora",
  "Shadowy",
  "Solar",
  "Lunar",
  "Whisperwind",
  "Fading",
  "Titan",
  "Dawn",
  "Crystalline",
  "Jeweled",
  "Sylvan",
  "Twisted",
  "Ebon",
  "Thorn",
  "Cerulean",
  "Halcyon",
  "Infernal",
  "Storm",
  "Eldritch",
  "Sapphire",
  "Crimson",
  "Tranquil",
  "Paved"
];

const descriptors = [
  "Great",
  "Shrouded",
  "Sacred",
  "Fabled",
  "Frosty",
  "Winding",
  "Echoing",
  "Serpentine",
  "Breezy",
  "Misty",
  "Rustic",
  "Silent",
  "Cobbled",
  "Cracked",
  "Shaky",
  "Obscure"
];

const suffixes: Record<string, Record<string, number>> = {
  roads: { road: 7, route: 3, way: 2, highway: 1 },
  trails: { trail: 4, path: 1, track: 1, pass: 1 },
  searoutes: { "sea route": 5, lane: 2, passage: 1, seaway: 1 }
};

/** A number naming an object for as long as it lives, so a fingerprint can tell a replaced array from the same one. */
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;
function objectId(value: object | undefined | null): number {
  if (!value) return 0;
  let id = objectIds.get(value);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(value, id);
  }
  return id;
}

class RoutesModule {
  worldContext: WorldContext = worldContext;
  // Set by generate(); the simulation core never imports the live view context (S1).
  viewContext?: Readonly<ViewContext>;
  appServices: AppServices = appServices;

  private riverAdjacency = new Set<string>();
  /** Sea quays lanes end at (harbour-model maps, H4); null on older maps and between generations. */
  private harbourLanes: HarbourLanes | null = null;
  /** Land roads keep the river banks apart (harbour-model maps, H5); null on older maps and between generations. */
  private bankGraph: BankRouteGraph | null = null;
  private riverPolygons = new Map<number, [number, number, number][]>();
  private riverCentrelines = new Map<number, RiverLaneCentreline>();
  private cellPolygonIndex = new Map<number, { riverId: number; polygonIdx: number }>();
  /** `riverSyncKey()` of the rivers `sync()` last read; null before the first sync. */
  private syncedRiverKey: string | null = null;

  /**
   * A fingerprint of everything `sync()` reads: the pack, its rivers' cells, the flux and height of those cells,
   * the coastline features and the two river options. Cheap (one pass over the river cells) against the river
   * geometry it guards, which costs 100-160 ms a call on a world map (docs/plan/mineral-earth-composition.md §9).
   */
  private riverSyncKey(): string {
    const { pack, options } = this.worldContext;
    const { fl, h } = pack.cells;
    let hash = 2166136261;
    const mix = (value: number) => {
      hash = Math.imul(hash ^ (value | 0), 16777619);
      hash = Math.imul(hash ^ Math.round((value % 1) * 1e6), 16777619);
    };
    for (const river of pack.rivers ?? []) {
      if (!river) continue;
      mix(river.i);
      mix(river.cells.length);
      for (const cell of river.cells) {
        mix(cell);
        if (cell >= 0) {
          mix(fl?.[cell] ?? 0);
          mix(h?.[cell] ?? 0);
        }
      }
    }
    return [
      objectId(pack),
      objectId(pack.rivers),
      objectId(pack.features),
      options?.harbourModel === true ? 1 : 0,
      options?.riverMouthAtCoast === true ? 1 : 0,
      hash >>> 0
    ].join(":");
  }

  /** `sync()` unless the rivers it reads are the ones it last read: adding a road does not move a river. */
  private syncRivers(): void {
    if (this.syncedRiverKey !== null && this.syncedRiverKey === this.riverSyncKey()) return;
    this.sync();
  }

  sync(): void {
    const { pack } = this.worldContext;
    this.syncedRiverKey = null;
    this.riverAdjacency.clear();
    this.riverPolygons.clear();
    this.riverCentrelines.clear();
    this.cellPolygonIndex.clear();

    for (const river of pack.rivers ?? []) {
      if (!river) continue;

      for (let seqIdx = 0; seqIdx < river.cells.length; seqIdx++) {
        const cell = river.cells[seqIdx];
        if (cell < 0) continue;
        if (seqIdx + 1 < river.cells.length) {
          const nextCell = river.cells[seqIdx + 1];
          this.riverAdjacency.add(`${cell}-${nextCell}`);
          if (nextCell >= 0) this.riverAdjacency.add(`${nextCell}-${cell}`);
        }
      }

      // On coast-cut maps the river, and so its lanes, end at the drawn coast (H2, H4): a lane
      // projected onto the reach past the coast would sail out to sea and fold back.
      const meandered = Rivers.addMeandering(river.cells);
      const centreline = riverMouthAtCoast(this.worldContext)
        ? riverCenterline(this.worldContext, river, meandered, undefined, 1, false)
        : null;
      const polygon = centreline?.points ?? meandered;
      this.riverPolygons.set(river.i, polygon);
      // Harbour-model maps draw river lanes on the curve the physical water is built on (H4b).
      if (harbourModelEnabled(this.worldContext))
        this.riverCentrelines.set(river.i, {
          points: polygon,
          cubics: centreline
            ? centreline.cubics
            : catmullRomRiverCubics(
                meandered.map(p => [p[0], p[1]] as const),
                RIVER_LANE_CURVE_ALPHA
              )
        });

      let cursor = 0;
      for (const cell of river.cells) {
        if (cell < 0) continue;
        const [cx, cy] = pack.cells.p[cell];
        while (cursor < polygon.length && (polygon[cursor][0] !== cx || polygon[cursor][1] !== cy)) {
          cursor++;
        }
        if (cursor < polygon.length) {
          this.cellPolygonIndex.set(cell, { riverId: river.i, polygonIdx: cursor });
          cursor++;
        }
      }
    }
    this.syncedRiverKey = this.riverSyncKey();
  }

  getWaterPathCost(current: number, next: number): number {
    const { pack } = this.worldContext;
    const { h } = pack.cells;
    const haven = pack.cells.haven as typeof pack.cells.haven | undefined;

    const currentIsWater = h[current] < 20;
    const nextIsWater = h[next] < 20;

    // Sea routes enter and leave land only through an official haven. River
    // navigation is modeled by RiverNavigationGraph, not this bidirectional
    // sea-route evaluator.
    if (!currentIsWater && nextIsWater && haven?.[current] === next) {
      return distanceSquared(pack.cells.p[current], pack.cells.p[next]);
    }

    if (currentIsWater && !nextIsWater && haven?.[next] === current) {
      return distanceSquared(pack.cells.p[current], pack.cells.p[next]);
    }

    if (currentIsWater && nextIsWater) {
      return distanceSquared(pack.cells.p[current], pack.cells.p[next]);
    }

    return Infinity;
  }

  addMeandering(cells: number[], anchors: [number, number][]): [number, number, number][] {
    const result: [number, number, number][] = [];
    let i = 0;

    while (i < cells.length) {
      const cell = cells[i];
      const polyInfo = this.cellPolygonIndex.get(cell);

      if (!polyInfo) {
        const [ax, ay] = anchors[i];
        result.push([ax, ay, cell]);
        i++;
        continue;
      }

      const riverId = polyInfo.riverId;
      let runEnd = i + 1;
      while (runEnd < cells.length) {
        const nextInfo = this.cellPolygonIndex.get(cells[runEnd]);
        if (!nextInfo || nextInfo.riverId !== riverId) break;
        runEnd++;
      }

      const polygon = this.riverPolygons.get(riverId)!;
      const runCells = cells.slice(i, runEnd);
      const startPolyIdx = this.cellPolygonIndex.get(runCells[0])!.polygonIdx;
      const endPolyIdx = this.cellPolygonIndex.get(runCells[runCells.length - 1])!.polygonIdx;
      const isUpstream = startPolyIdx > endPolyIdx;

      const fromIdx = Math.min(startPolyIdx, endPolyIdx);
      const toIdx = Math.max(startPolyIdx, endPolyIdx);
      const rawSlice = polygon.slice(fromIdx, toIdx + 1);
      const orderedSlice = isUpstream ? rawSlice.slice().reverse() : rawSlice;

      const anchorSlicePos = new Map<number, number>();
      for (let ci = 0; ci < runCells.length; ci++) {
        const pIdx = this.cellPolygonIndex.get(runCells[ci])!.polygonIdx;
        const slicePos = isUpstream ? startPolyIdx - pIdx : pIdx - startPolyIdx;
        anchorSlicePos.set(slicePos, ci);
      }

      let cellRunIdx = 0;
      for (let k = 0; k < orderedSlice.length; k++) {
        const anchor = anchorSlicePos.get(k);
        if (anchor !== undefined) cellRunIdx = anchor;
        result.push([orderedSlice[k][0], orderedSlice[k][1], runCells[cellRunIdx]]);
      }

      i = runEnd;
    }

    return result;
  }

  buildLinks(routes: Route[]): Record<number, Record<number, number>> {
    const links: Record<number, Record<number, number>> = {};

    // Harbour-model maps derive port flags from harbours only (H10), never from lanes passing by.
    const flagsFromLanes = !harbourModelEnabled(this.worldContext);
    for (const route of routes) {
      const { points, i: routeId, group, registeredConnectionId } = route;
      const river = isRiverLane(route);
      if (group === "searoutes" && flagsFromLanes) {
        const flag = river ? "riverPort" : "seaPort";
        for (const point of points) {
          const burg = this.worldContext.pack.burgs?.[this.worldContext.pack.cells.burg?.[point[2]]];
          if (burg?.i && !burg.removed && burg[flag] === undefined) burg[flag] = true;
        }
      }
      // Retained legacy locks are archive data, not certified physical links.
      if (
        this.worldContext.options.landConnectionGeneration &&
        group !== "searoutes" &&
        registeredConnectionId === undefined
      )
        continue;
      // River routes are a charted visual aid. Their actual travel graph is
      // directional, so they must never enter this bidirectional link table.
      if (river) continue;
      const cells = points.map(p => p[2]);

      for (let i = 0; i < cells.length - 1; i++) {
        const cellId = cells[i];
        const nextCellId = cells[i + 1];

        if (cellId !== nextCellId) {
          if (!links[cellId]) links[cellId] = {};
          links[cellId][nextCellId] = routeId;

          if (!links[nextCellId]) links[nextCellId] = {};
          links[nextCellId][cellId] = routeId;
        }
      }
    }

    return links;
  }

  private sortBurgsByStateAndFeature(burgs: Burg[]) {
    const burgsByStateFeature = new Map<string, StateFeatureBurgGroup>();
    const capitalsByStateFeature = new Map<string, StateFeatureBurgGroup>();
    const portsByStateFeature = new Map<string, StateFeatureBurgGroup>();

    const addBurg = (collection: Map<string, StateFeatureBurgGroup>, feature: number, stateId: number, burg: Burg) => {
      const key = `${stateId}:${feature}`;
      const group = collection.get(key);
      if (group) {
        group.burgs.push(burg);
        return;
      }
      collection.set(key, { feature, stateId, burgs: [burg] });
    };

    for (const burg of burgs) {
      if (!burg.i || burg.removed || !burg.state) continue;
      const { feature, capital, port, state } = burg;
      addBurg(burgsByStateFeature, feature as number, state, burg);
      if (capital) addBurg(capitalsByStateFeature, feature as number, state, burg);
      if (port) addBurg(portsByStateFeature, port as number, state, burg);
    }

    return {
      burgsByStateFeature: [...burgsByStateFeature.values()],
      capitalsByStateFeature: [...capitalsByStateFeature.values()],
      portsByStateFeature: [...portsByStateFeature.values()]
    };
  }

  /**
   * Sea access is intentionally separate from land infrastructure. Standard
   * maps retain their historical international sea lanes; frontier settlement
   * patterns retain same-State access only.
   */
  private getInternationalRoutePolicy(): InternationalRoutePolicy {
    const policy = this.worldContext.options.internationalRoutePolicy;
    if (
      policy === "none" ||
      policy === "peacefulNeighbors" ||
      policy === "allAdjacentStates" ||
      policy === "settlementDefault"
    ) {
      return policy;
    }
    return "settlementDefault";
  }

  private allowsInternationalSeaRoutes(): boolean {
    return (
      this.getInternationalRoutePolicy() === "settlementDefault" &&
      this.worldContext.options.initialSettlementPattern === "standard"
    );
  }

  /** Land-origin frontier has no ships, so it must not chart searoutes. */
  private allowsGeneratedSeaLanes(): boolean {
    return allowsGeneratedSeaLanes(this.worldContext.options);
  }

  /**
   * Standard maps model a small number of pre-existing cross-border paths as
   * trade / pilgrimage trails. They are not State-built capital roads.
   */
  private allowsInternationalTrails(): boolean {
    return (
      this.getInternationalRoutePolicy() === "settlementDefault" &&
      this.worldContext.options.initialSettlementPattern === "standard"
    );
  }

  /** Returns each mutually neighboring State pair exactly once, without applying diplomacy policy. */
  private getAdjacentStatePairs(): [State, State][] {
    const states = this.worldContext.pack.states ?? [];
    const pairs: [State, State][] = [];
    for (const state of states) {
      if (!state.i || state.removed || !state.neighbors?.length) continue;
      for (const neighborId of state.neighbors) {
        const neighbor = states[neighborId];
        if (!neighbor?.i || neighbor.removed || state.i >= neighbor.i) continue;
        if (!neighbor.neighbors?.includes(state.i)) continue;
        pairs.push([state, neighbor]);
      }
    }
    return pairs;
  }

  /** Returns adjacent State pairs whose bilateral relation permits a route. */
  private getPeacefulNeighborStatePairs(): [State, State][] {
    if (this.getInternationalRoutePolicy() !== "peacefulNeighbors") return [];
    return this.getAdjacentStatePairs().filter(([firstState, secondState]) =>
      this.hasPeacefulRouteRelation(firstState, secondState)
    );
  }

  /** Returns all adjacent State pairs for low-grade cross-border routes, including hostile neighbors. */
  private getAllAdjacentStatePairs(): [State, State][] {
    return this.getInternationalRoutePolicy() === "allAdjacentStates" ? this.getAdjacentStatePairs() : [];
  }

  private hasPeacefulRouteRelation(from: State, to: State): boolean {
    const forward = from.diplomacy?.[to.i];
    const backward = to.diplomacy?.[from.i];
    return (
      typeof forward === "string" &&
      typeof backward === "string" &&
      PEACEFUL_ROUTE_RELATIONS.has(forward as RelationKey) &&
      PEACEFUL_ROUTE_RELATIONS.has(backward as RelationKey)
    );
  }

  private getSortedBurgPairs(
    first: Burg[],
    second: Burg[],
    sharesFeature: (firstBurg: Burg, secondBurg: Burg) => boolean
  ): Array<[Burg, Burg]> {
    const pairs: Array<[Burg, Burg]> = [];
    for (const firstBurg of first) {
      for (const secondBurg of second) {
        if (sharesFeature(firstBurg, secondBurg)) pairs.push([firstBurg, secondBurg]);
      }
    }
    return pairs.toSorted(([firstA, secondA], [firstB, secondB]) => {
      const distanceDelta =
        distanceSquared([firstA.x, firstA.y], [secondA.x, secondA.y]) -
        distanceSquared([firstB.x, firstB.y], [secondB.x, secondB.y]);
      if (distanceDelta !== 0) return distanceDelta;
      return (firstA.i ?? 0) - (firstB.i ?? 0) || (secondA.i ?? 0) - (secondB.i ?? 0);
    });
  }

  /** Groups burgs by land / water feature without imposing a State boundary. */
  private sortBurgsByFeature(burgs: Burg[]) {
    const burgsByFeature = new Map<number, FeatureBurgGroup>();
    const capitalsByFeature = new Map<number, FeatureBurgGroup>();
    const portsByFeature = new Map<number, FeatureBurgGroup>();

    const addBurg = (collection: Map<number, FeatureBurgGroup>, feature: number, burg: Burg) => {
      const group = collection.get(feature);
      if (group) {
        group.burgs.push(burg);
        return;
      }
      collection.set(feature, { feature, burgs: [burg] });
    };

    for (const burg of burgs) {
      if (!burg.i || burg.removed || !burg.state) continue;
      addBurg(burgsByFeature, burg.feature as number, burg);
      if (burg.capital) addBurg(capitalsByFeature, burg.feature as number, burg);
      if (burg.port) addBurg(portsByFeature, burg.port as number, burg);
    }

    return {
      burgsByFeature: [...burgsByFeature.values()],
      capitalsByFeature: [...capitalsByFeature.values()],
      portsByFeature: [...portsByFeature.values()]
    };
  }

  // Urquhart graph is obtained by removing the longest edge from each triangle in the Delaunay triangulation
  // this gives us an aproximation of a desired road network, i.e. connections between burgs
  // code from https://observablehq.com/@mbostock/urquhart-graph
  private calculateUrquhartEdges(points: Point[]): PortEdge[] {
    if (points.length < 2) return []; // No connection for less than 2 points
    if (points.length === 2) return [[0, 1]]; // Direct connection for exactly two points

    const { edges, removed } = this.calculateDelaunayEdges(points);
    return edges.filter(edge => !removed[edge.triangleIndex]).map(({ from, to }) => [from, to]);
  }

  /**
   * Retains the sparse Urquhart network and restores each port's closest
   * Delaunay neighbour that the Urquhart pass removed. This is deliberately
   * not the absolute nearest neighbour: Urquhart already retains those edges.
   */
  private calculateAugmentedEdges(points: Point[]): PortEdge[] {
    if (points.length < 2) return []; // No connection for less than 2 points
    if (points.length === 2) return [[0, 1]]; // Direct connection for exactly two points

    const { edges, removed } = this.calculateDelaunayEdges(points);
    const selectedEdges = new Map<string, PortEdge>();
    const closestRemovedEdge = Array.from({ length: points.length }, () => ({
      edge: undefined as RouteGraphEdge | undefined,
      distance: Infinity
    }));

    for (const edge of edges) {
      if (!removed[edge.triangleIndex]) {
        selectedEdges.set(this.getRouteEdgeKey(edge.from, edge.to), [edge.from, edge.to]);
        continue;
      }

      const distance = distanceSquared(points[edge.from], points[edge.to]);
      for (const portId of [edge.from, edge.to]) {
        if (distance < closestRemovedEdge[portId].distance) {
          closestRemovedEdge[portId] = { edge, distance };
        }
      }
    }

    for (const { edge } of closestRemovedEdge) {
      if (!edge) continue;
      selectedEdges.set(this.getRouteEdgeKey(edge.from, edge.to), [edge.from, edge.to]);
    }

    return [...selectedEdges.values()];
  }

  private calculateDelaunayEdges(points: Point[]) {
    const score = (p0: number, p1: number) => distanceSquared(points[p0], points[p1]);

    const { halfedges, triangles } = Delaunator.from(points);
    const n = triangles.length;

    const removed = new Uint8Array(n);

    for (let e = 0; e < n; e += 3) {
      const p0 = triangles[e],
        p1 = triangles[e + 1],
        p2 = triangles[e + 2];

      const p01 = score(p0, p1),
        p12 = score(p1, p2),
        p20 = score(p2, p0);

      removed[
        p20 > p01 && p20 > p12
          ? Math.max(e + 2, halfedges[e + 2])
          : p12 > p01 && p12 > p20
            ? Math.max(e + 1, halfedges[e + 1])
            : Math.max(e, halfedges[e])
      ] = 1;
    }

    const edges: RouteGraphEdge[] = [];
    for (let e = 0; e < n; ++e) {
      if (e > halfedges[e]) {
        const t0 = triangles[e];
        const t1 = triangles[e % 3 === 2 ? e - 2 : e + 1];
        edges.push({ from: t0, to: t1, triangleIndex: e });
      }
    }

    return { edges, removed };
  }

  private getRouteEdgeKey(from: number, to: number): string {
    return from < to ? `${from}-${to}` : `${to}-${from}`;
  }

  /**
   * Preserve a coastal sea-lane backbone even when navigable river ports alter
   * the all-port Delaunay graph. River ports still contribute to `portEdges`;
   * this only adds missing edges between ports that have a direct sea haven.
   */
  private addCoastalBackboneEdges(points: Point[], portEdges: PortEdge[], coastalPortIndices: number[]): PortEdge[] {
    if (coastalPortIndices.length < 2) return portEdges;

    const mergedEdges = new Map<string, PortEdge>();
    for (const edge of portEdges) mergedEdges.set(this.getRouteEdgeKey(...edge), edge);

    const coastalPoints = coastalPortIndices.map(index => points[index]);
    for (const [fromId, toId] of this.calculateUrquhartEdges(coastalPoints)) {
      const edge: PortEdge = [coastalPortIndices[fromId], coastalPortIndices[toId]];
      mergedEdges.set(this.getRouteEdgeKey(...edge), edge);
    }

    return [...mergedEdges.values()];
  }

  private createCostEvaluator({
    isWater,
    connections,
    seaRouteGenerationMode,
    landMode = "roads",
    landRouteGenerationMode,
    bankGraph = false
  }: {
    isWater: boolean;
    connections: Map<string, boolean>;
    seaRouteGenerationMode?: SeaRouteGenerationMode;
    /** Only used when isWater is false. Roads avoid high ground more than trails. */
    landMode?: LandRouteMode;
    /**
     * Which land cost formula to use. Defaults to the map's persisted option, then
     * elevationAware for new generation.
     */
    landRouteGenerationMode?: LandRouteGenerationMode;
    /** Bank-graph roads (H5) may follow a river along its bank: the banks are separate nodes. */
    bankGraph?: boolean;
  }) {
    const { pack, biomesData, grid, distanceScale } = this.worldContext;
    const sensitivity = landRouteSensitivity(landMode);
    const resolvedLandGenerationMode: LandRouteGenerationMode =
      landRouteGenerationMode ?? this.worldContext.options.landRouteGenerationMode ?? "elevationAware";
    const aversion = clampLandRouteElevationAversion(this.worldContext.options.landRouteElevationAversion);
    // Shared with travel time (route-grade-movement.md): grade is rise/run in real terrain, not
    // the raw pack height index, so a generated road's steepness and its later-computed travel
    // difficulty agree on what "steep" means.
    const heightExponent = normalizeHeightExponent(mapSetting("heightExponent"));
    const isNavigableRiverLeg = (current: number, next: number): boolean => {
      const riverIds = pack.cells.r as Uint16Array | number[] | undefined;
      const flux = pack.cells.fl as Uint16Array | number[] | undefined;
      if (!riverIds || !flux) return false;
      const riverId = riverIds[current];
      return (
        riverId !== 0 &&
        riverId === riverIds[next] &&
        flux[current] >= MIN_NAVIGABLE_FLUX &&
        flux[next] >= MIN_NAVIGABLE_FLUX &&
        this.riverAdjacency.has(`${current}-${next}`)
      );
    };

    function getLandPathCost(current: number, next: number) {
      if (pack.cells.h[next] < 20) return Infinity; // ignore water cells
      // A route may reach a river port or cross one river cell, but it must
      // never use the navigable channel itself as a longitudinal road.
      if (!bankGraph && isNavigableRiverLeg(current, next)) return Infinity;

      const habitability = biomesData.habitability[pack.cells.biomeCode[next]];
      if (!habitability) return Infinity; // inhabitable cells are not passable (e.g. glacier)

      const habitabilityModifier = 1 + Math.max(100 - habitability, 0) / 1000; // [1, 1.1];
      const connectionModifier = connections.has(`${current}-${next}`) ? 0.5 : 1;
      const burgModifier = pack.cells.burg[next] ? 1 : 3;
      const [x1, y1] = pack.cells.p[current];
      const [x2, y2] = pack.cells.p[next];

      if (resolvedLandGenerationMode === "legacy") {
        // Pre-elevation-aware formula: distanceSquared + weak absolute-height only.
        const distanceCost = distanceSquared(pack.cells.p[current], pack.cells.p[next]);
        const heightModifier = 1 + Math.max(pack.cells.h[next] - 25, 25) / 25;
        return distanceCost * habitabilityModifier * heightModifier * connectionModifier * burgModifier;
      }

      // Linear planar length so multi-hop valleys are not artificially cheap vs few edges
      // (sum of squared lengths under-penalizes many short steps). Terrain mult is capped.
      // Aversion is set from Tools → Regenerate routes. See land-route-elevation-cost.md.
      const run = Math.hypot(x2 - x1, y2 - y1);
      const { grade } = sampleEdgeGrade(current, next, run, {
        distanceScale,
        heightExponent,
        heights: pack.cells.h
      });
      const terrain = landRouteTerrainMultiplier(pack.cells.h[next], grade, sensitivity, aversion);
      return run * habitabilityModifier * terrain * connectionModifier * burgModifier;
    }

    const getLegacyWaterPathCost = (current: number, next: number) => {
      const currentIsWater = pack.cells.h[current] < 20;
      const nextIsWater = pack.cells.h[next] < 20;

      if (!currentIsWater && !nextIsWater) return Infinity;

      if (!currentIsWater) {
        // A coastal port has one official sea entrance: its haven cell.
        if (pack.cells.haven[current] !== next) return Infinity;
      } else if (!nextIsWater) {
        // The same restriction applies when arriving at the destination port.
        if (pack.cells.haven[next] !== current) return Infinity;
      }

      const waterCell = nextIsWater ? next : current;
      if (grid.cells.temp[pack.cells.g[waterCell]] < MIN_PASSABLE_SEA_TEMP) return Infinity; // ignore too cold cells

      const distanceCost = distanceSquared(pack.cells.p[current], pack.cells.p[next]);
      const typeModifier = nextIsWater ? (ROUTE_TYPE_MODIFIERS[pack.cells.t[next]] ?? ROUTE_TYPE_MODIFIERS.default) : 1;
      const connectionModifier = connections.has(`${current}-${next}`) ? 0.5 : 1;
      return distanceCost * typeModifier * connectionModifier;
    };

    const getAugmentedWaterPathCost = (current: number, next: number) => {
      const nextIsWater = pack.cells.h[next] < 20;
      if (nextIsWater && grid.cells.temp[pack.cells.g[next]] < MIN_PASSABLE_SEA_TEMP) return Infinity; // ignore too cold cells

      const distanceCost = this.getWaterPathCost(current, next);
      if (distanceCost === Infinity) return Infinity;

      const typeModifier = nextIsWater ? (ROUTE_TYPE_MODIFIERS[pack.cells.t[next]] ?? ROUTE_TYPE_MODIFIERS.default) : 1;
      const connectionModifier = connections.has(`${current}-${next}`) ? 0.5 : 1;

      const pathCost = distanceCost * typeModifier * connectionModifier;
      return pathCost;
    };
    if (!isWater) return getLandPathCost;
    const getWaterCost = seaRouteGenerationMode === "legacy" ? getLegacyWaterPathCost : getAugmentedWaterPathCost;
    // Harbour-model maps (H4b): water cells connect only through an edge the drawn coast leaves
    // clear (a portal), so the cell path is one a lane can follow on the drawn water.
    const lanes = this.harbourLanes;
    if (!lanes) return getWaterCost;
    return (current: number, next: number) =>
      seaLaneEdgeOpen(lanes, current, next) ? getWaterCost(current, next) : Infinity;
  }

  private getRouteSegments(pathCells: number[], connections: Map<string, boolean>) {
    const segments = [];
    let segment = [];

    for (let i = 0; i < pathCells.length; i++) {
      const cellId = pathCells[i];
      const nextCellId = pathCells[i + 1];
      const isConnected = connections.has(`${cellId}-${nextCellId}`) || connections.has(`${nextCellId}-${cellId}`);

      if (isConnected) {
        if (segment.length) {
          // segment stepped into existing segment
          segment.push(pathCells[i]);
          segments.push(segment);
          segment = [];
        }
        continue;
      }

      segment.push(pathCells[i]);
    }

    if (segment.length > 1) segments.push(segment);

    return segments;
  }

  private getGroupConnections(group: Route["group"]): Map<string, boolean> {
    const connections = new Map<string, boolean>();
    for (const route of this.worldContext.pack.routes) {
      if (route.group !== group) continue;
      this.addConnections(
        route.points.map(point => point[2]),
        connections
      );
    }
    return connections;
  }

  private findPathSegments({
    isWater,
    connections,
    start,
    exit,
    stateId,
    allowedStateIds,
    allowedCells,
    seaRouteGenerationMode,
    landMode,
    landRouteGenerationMode
  }: {
    isWater: boolean;
    connections: Map<string, boolean>;
    start: number;
    exit: number;
    stateId?: number;
    /** Non-zero State ids permitted for a cross-border trail. Unclaimed cells remain traversable. */
    allowedStateIds?: ReadonlySet<number>;
    /** Optional spatial boundary for a local settlement network. */
    allowedCells?: ReadonlySet<number>;
    seaRouteGenerationMode?: SeaRouteGenerationMode;
    landMode?: LandRouteMode;
    landRouteGenerationMode?: LandRouteGenerationMode;
  }) {
    const { pack } = this.worldContext;
    if (!isWater && this.bankGraph)
      return this.findBankPathSegments({
        connections,
        start,
        exit,
        stateId,
        allowedStateIds,
        allowedCells,
        landMode,
        landRouteGenerationMode
      });
    const baseCost = this.createCostEvaluator({
      isWater,
      connections,
      seaRouteGenerationMode,
      landMode,
      landRouteGenerationMode
    });
    const getCost = (from: number, to: number) => {
      if (allowedCells && !allowedCells.has(to)) return Infinity;
      if (stateId && pack.cells.state[to] !== 0 && pack.cells.state[to] !== stateId) return Infinity;
      if (allowedStateIds && pack.cells.state[to] !== 0 && !allowedStateIds.has(pack.cells.state[to])) return Infinity;
      return baseCost(from, to);
    };
    const pathCells = findPath(start, current => current === exit, getCost, pack);
    if (!pathCells) return [];
    const segments = this.getRouteSegments(pathCells, connections);
    return segments;
  }

  /**
   * Bank-graph search (H5): nodes are the banks of the cells rivers divide; `start` and `exit` are
   * nodes (`landNode`). Moves between cells cost what they cost on the cell graph; a crossing costs
   * its length and its burden (bankRouteGraph.ts). Segments are node paths.
   */
  private findBankPathSegments({
    connections,
    start,
    exit,
    stateId,
    allowedStateIds,
    allowedCells,
    landMode,
    landRouteGenerationMode
  }: {
    connections: Map<string, boolean>;
    start: number;
    exit: number;
    stateId?: number;
    allowedStateIds?: ReadonlySet<number>;
    allowedCells?: ReadonlySet<number>;
    landMode?: LandRouteMode;
    landRouteGenerationMode?: LandRouteGenerationMode;
  }): number[][] {
    const { pack } = this.worldContext;
    const bank = this.bankGraph!;
    const cellCost = this.createCostEvaluator({
      isWater: false,
      connections: new Map(),
      landMode,
      landRouteGenerationMode,
      bankGraph: true
    });
    const getCost = (from: number, to: number) => {
      const fromCell = bank.cellOf(from),
        toCell = bank.cellOf(to);
      if (allowedCells && !allowedCells.has(toCell)) return Infinity;
      const state = pack.cells.state[toCell];
      if (stateId && state !== 0 && state !== stateId) return Infinity;
      if (allowedStateIds && state !== 0 && !allowedStateIds.has(state)) return Infinity;
      let cost: number;
      if (fromCell === toCell) cost = bank.crossing(from, to)?.cost ?? Infinity;
      else {
        cost = cellCost(fromCell, toCell);
        if (cost === Infinity || !bank.edgeOpen(from, to)) return Infinity;
      }
      return connections.has(`${from}-${to}`) ? cost * 0.5 : cost;
    };
    const path = findPath(start, current => current === exit, getCost, bank.graph);
    if (!path) return [];
    return this.getRouteSegments(path, connections);
  }

  /** The node a town's land roads start and end at: its bank on harbour-model maps (H5), else its cell. */
  private landNode(burg: Burg): number {
    return this.bankGraph ? this.bankGraph.burgNode(burg) : burg.cell;
  }

  private generateMainRoads(connections: Map<string, boolean>) {
    const { pack } = this.worldContext;
    TIME && console.time("generateMainRoads");
    const { burgsByStateFeature } = this.sortBurgsByStateAndFeature(pack.burgs);
    const mainRoads: Route[] = [];

    for (const { feature, stateId, burgs: featureBurgs } of burgsByStateFeature) {
      const roadHubs = this.getDomesticRoadHubs(featureBurgs);
      const points = roadHubs.map(burg => [burg.x, burg.y] as Point);
      const urquhartEdges = this.calculateUrquhartEdges(points);
      urquhartEdges.forEach(([fromId, toId]) => {
        const start = this.landNode(roadHubs[fromId]);
        const exit = this.landNode(roadHubs[toId]);

        const segments = this.findPathSegments({
          isWater: false,
          connections,
          start,
          exit,
          stateId,
          landMode: "roads"
        });
        for (const segment of segments) {
          this.addConnections(segment, connections);
          mainRoads.push({ feature, cells: segment } as Route);
        }
      });
    }

    TIME && console.timeEnd("generateMainRoads");
    return mainRoads;
  }

  /**
   * State-funded roads join a capital to a deliberately small set of domestic
   * hubs. Ports rank first, then the most populous burgs; this avoids treating
   * every settlement trail as a maintained highway.
   */
  private getDomesticRoadHubs(burgs: Burg[]): Burg[] {
    const capital = burgs.find(burg => burg.capital);
    if (!capital) return burgs;

    const baseSize = (burg: Burg): number => {
      if (burg.population !== undefined) return burg.population;
      const { pack, grid } = this.worldContext;
      const culture = pack.cultures?.[burg.culture ?? pack.cells.culture?.[burg.cell] ?? 0];
      const race = getRaceById(pack.races, culture?.race);
      if (race?.key && race.key !== "human") return Math.max(0, pack.cells.s[burg.cell] ?? 0) / 5;
      return getSettlementBaseSize(pack.cells, burg.cell, grid.cells.temp, grid.cells.prec, pack.features) / 5;
    };
    const candidates = burgs
      .filter(burg => burg !== capital)
      .sort(
        (a, b) =>
          Number(Boolean(b.port)) - Number(Boolean(a.port)) || baseSize(b) - baseSize(a) || (a.i ?? 0) - (b.i ?? 0)
      );
    const { maxHubs, perSqrt } = domesticRoadHubPolicy(this.worldContext.options?.historicalPeriod);
    const hubCount = Math.min(maxHubs, Math.max(1, Math.floor(perSqrt * Math.sqrt(candidates.length))));
    return [capital, ...candidates.slice(0, hubCount)];
  }

  private addConnections(segment: number[], connections: Map<string, boolean>) {
    for (let i = 0; i < segment.length; i++) {
      const cellId = segment[i];
      const nextCellId = segment[i + 1];
      if (nextCellId !== undefined) {
        connections.set(`${cellId}-${nextCellId}`, true);
        connections.set(`${nextCellId}-${cellId}`, true);
      }
    }
  }

  private generateTrails(connections: Map<string, boolean>) {
    const { pack } = this.worldContext;
    TIME && console.time("generateTrails");
    const { burgsByStateFeature } = this.sortBurgsByStateAndFeature(pack.burgs);
    const trails: Route[] = [];

    for (const { feature, stateId, burgs: featureBurgs } of burgsByStateFeature) {
      const points = featureBurgs.map(burg => [burg.x, burg.y] as Point);
      const urquhartEdges = this.calculateUrquhartEdges(points);
      urquhartEdges.forEach(([fromId, toId]) => {
        const start = this.landNode(featureBurgs[fromId]);
        const exit = this.landNode(featureBurgs[toId]);

        const segments = this.findPathSegments({
          isWater: false,
          connections,
          start,
          exit,
          stateId,
          landMode: "trails"
        });
        for (const segment of segments) {
          this.addConnections(segment, connections);
          trails.push({ feature, cells: segment } as Route);
        }
      });
    }

    TIME && console.timeEnd("generateTrails");
    return trails;
  }

  /**
   * Groups independent burgs into local settlement networks. A state id of 0 normally means wilderness,
   * but a burg at that id is an inhabited autonomous settlement and must not be treated as roadless terrain.
   */
  private getAutonomousBurgGroups(): AutonomousBurgGroup[] {
    const { pack } = this.worldContext;
    const autonomousBurgs = pack.burgs.filter(burg => Boolean(burg?.i && !burg.removed && !burg.state));
    if (!autonomousBurgs.length) return [];

    const regionsByCell = new Map<number, { id: number; cells: ReadonlySet<number> }>();
    for (const region of pack.settlementFoundation?.regions ?? []) {
      const cells = new Set(region.cells);
      for (const cellId of region.cells) regionsByCell.set(cellId, { id: region.id, cells });
    }

    const groups = new Map<string, AutonomousBurgGroup>();
    for (const burg of autonomousBurgs) {
      const region = regionsByCell.get(burg.cell);
      const feature = burg.feature as number;
      // Older saves have no settlement plan. Keep their free burgs connected by land feature,
      // while the unclaimed-state filter below still prevents routes from crossing a State.
      const key = region ? `region:${region.id}:feature:${feature}` : `feature:${feature}`;
      const group = groups.get(key);
      if (group) {
        group.burgs.push(burg);
        continue;
      }
      groups.set(key, { feature, burgs: [burg], allowedCells: region?.cells });
    }

    return [...groups.values()];
  }

  /** Creates local low-grade trails for autonomous settlements without traversing State territory. */
  private generateAutonomousSettlementTrails(connections: Map<string, boolean>) {
    // Non-standard map generation runs Routes once before States initializes cells.state.
    // The second Routes pass, after State ownership is known, materializes these local networks.
    if (!this.worldContext.pack.cells.state) return [];

    const trails: Route[] = [];
    const unclaimedOnly = new Set<number>();

    for (const { feature, burgs, allowedCells } of this.getAutonomousBurgGroups()) {
      const points = burgs.map(burg => [burg.x, burg.y] as Point);
      for (const [fromId, toId] of this.calculateUrquhartEdges(points)) {
        const segments = this.findPathSegments({
          isWater: false,
          connections,
          start: this.landNode(burgs[fromId]),
          exit: this.landNode(burgs[toId]),
          allowedStateIds: unclaimedOnly,
          allowedCells,
          landMode: "trails"
        });
        for (const segment of segments) {
          this.addConnections(segment, connections);
          trails.push({ feature, cells: segment } as Route);
        }
      }
    }

    return trails;
  }

  /**
   * Adds sparse cross-border trails between geometrically neighbouring burgs.
   * Unlike main roads, capitals receive no special treatment. The path may use
   * either endpoint State and unclaimed land, but cannot become a shortcut
   * across a third State.
   */
  private generateInternationalTrails(connections: Map<string, boolean>) {
    if (!this.allowsInternationalTrails()) return [];

    const { pack } = this.worldContext;
    TIME && console.time("generateInternationalTrails");
    const { burgsByFeature } = this.sortBurgsByFeature(pack.burgs);
    const internationalTrails: Route[] = [];

    for (const { feature, burgs } of burgsByFeature) {
      const points = burgs.map(burg => [burg.x, burg.y] as Point);
      for (const [fromId, toId] of this.calculateUrquhartEdges(points)) {
        const from = burgs[fromId];
        const to = burgs[toId];
        if (from.state === to.state || !from.state || !to.state) continue;

        const segments = this.findPathSegments({
          isWater: false,
          connections,
          start: this.landNode(from),
          exit: this.landNode(to),
          allowedStateIds: new Set([from.state, to.state]),
          landMode: "trails"
        });
        for (const segment of segments) {
          this.addConnections(segment, connections);
          internationalTrails.push({ feature, cells: segment, international: true } as Route);
        }
      }
    }

    TIME && console.timeEnd("generateInternationalTrails");
    return internationalTrails;
  }

  /**
   * Adds one practical border crossing for every peaceful neighboring State pair on each shared land feature.
   * This is deliberately pair-based instead of filtering a global Delaunay graph, so an ineligible neighboring
   * State cannot consume the one candidate edge that would otherwise connect two eligible States.
   */
  private generatePeacefulNeighborTrails(connections: Map<string, boolean>) {
    return this.generateNeighborTrails(connections, this.getPeacefulNeighborStatePairs());
  }

  /** Adds low-grade border trails for all adjacent States, irrespective of their current diplomatic relation. */
  private generateAllAdjacentStateTrails(connections: Map<string, boolean>) {
    return this.generateNeighborTrails(connections, this.getAllAdjacentStatePairs());
  }

  private generateNeighborTrails(connections: Map<string, boolean>, statePairs: ReadonlyArray<[State, State]>) {
    const { pack } = this.worldContext;
    const trails: Route[] = [];

    for (const [firstState, secondState] of statePairs) {
      const firstBurgs = pack.burgs.filter(burg => Boolean(burg?.i && !burg.removed && burg.state === firstState.i));
      const secondBurgs = pack.burgs.filter(burg => Boolean(burg?.i && !burg.removed && burg.state === secondState.i));
      const pairs = this.getSortedBurgPairs(firstBurgs, secondBurgs, (firstBurg, secondBurg) =>
        Boolean(firstBurg.feature && firstBurg.feature === secondBurg.feature)
      );
      const connectedFeatures = new Set<number>();

      for (const [from, to] of pairs) {
        const feature = from.feature as number;
        if (connectedFeatures.has(feature)) continue;
        const segments = this.findPathSegments({
          isWater: false,
          connections,
          start: this.landNode(from),
          exit: this.landNode(to),
          allowedStateIds: new Set([firstState.i, secondState.i]),
          landMode: "trails"
        });
        if (!segments.length) continue;
        for (const segment of segments) {
          this.addConnections(segment, connections);
          trails.push({ feature, cells: segment, international: true } as Route);
        }
        connectedFeatures.add(feature);
      }
    }

    return trails;
  }

  private generateSeaRoutes(connections: Map<string, boolean>, seaRouteGenerationMode: SeaRouteGenerationMode) {
    const { pack } = this.worldContext;
    TIME && console.time("generateSeaRoutes");
    if (!this.allowsGeneratedSeaLanes()) {
      TIME && console.timeEnd("generateSeaRoutes");
      return [];
    }
    const international = this.allowsInternationalSeaRoutes();
    const portGroups: Array<FeatureBurgGroup & Partial<Pick<StateFeatureBurgGroup, "stateId">>> = international
      ? this.sortBurgsByFeature(pack.burgs).portsByFeature
      : this.sortBurgsByStateAndFeature(pack.burgs).portsByStateFeature;
    const seaRoutes: Route[] = [];

    for (const portGroup of portGroups) {
      const { feature } = portGroup;
      // Drain-resolved inland ports share burg.port with the ocean but are not
      // sea ports. Only a true ocean haven may open a sea lane.
      const featurePorts = portGroup.burgs.filter(burg => this.opensSeaLane(burg));
      if (featurePorts.length < 2) continue;
      const points = featurePorts.map(burg => [burg.x, burg.y] as Point);
      const allPortEdges =
        seaRouteGenerationMode === "augmented"
          ? this.calculateAugmentedEdges(points)
          : this.calculateUrquhartEdges(points);
      const coastalPortIndices = featurePorts.map((_, index) => index);
      const portEdges =
        seaRouteGenerationMode === "augmented"
          ? this.addCoastalBackboneEdges(points, allPortEdges, coastalPortIndices)
          : allPortEdges;

      portEdges.forEach(([fromId, toId]) => {
        const start = featurePorts[fromId].cell;
        const exit = featurePorts[toId].cell;
        const segments = this.findPathSegments({
          isWater: true,
          connections,
          start,
          exit,
          stateId: international ? undefined : portGroup.stateId,
          seaRouteGenerationMode
        });
        for (const segment of segments) {
          this.addConnections(segment, connections);
          seaRoutes.push({
            feature,
            cells: segment
          } as Route);
        }
      });
    }

    TIME && console.timeEnd("generateSeaRoutes");
    return seaRoutes;
  }

  /** Creates local sea lanes between autonomous ports sharing the same water feature. */
  private generateAutonomousSettlementSeaRoutes(
    connections: Map<string, boolean>,
    seaRouteGenerationMode: SeaRouteGenerationMode
  ) {
    const { pack } = this.worldContext;
    // Keep autonomous ports out of the pre-State route pass for the same reason as local trails.
    if (!pack.cells.state || !this.allowsGeneratedSeaLanes()) return [];

    const portsByFeature = new Map<number, Burg[]>();
    for (const burg of pack.burgs) {
      if (!burg?.i || burg.removed || burg.state || !this.opensSeaLane(burg)) continue;
      const portFeature = burg.port;
      if (!portFeature) continue;
      const ports = portsByFeature.get(portFeature) ?? [];
      ports.push(burg);
      portsByFeature.set(portFeature, ports);
    }

    const seaRoutes: Route[] = [];
    for (const [feature, ports] of portsByFeature) {
      if (ports.length < 2) continue;
      const points = ports.map(port => [port.x, port.y] as Point);
      const allPortEdges =
        seaRouteGenerationMode === "augmented"
          ? this.calculateAugmentedEdges(points)
          : this.calculateUrquhartEdges(points);
      const portEdges =
        seaRouteGenerationMode === "augmented"
          ? this.addCoastalBackboneEdges(
              points,
              allPortEdges,
              ports.map((_, index) => index)
            )
          : allPortEdges;

      for (const [fromId, toId] of portEdges) {
        const segments = this.findPathSegments({
          isWater: true,
          connections,
          start: ports[fromId].cell,
          exit: ports[toId].cell,
          seaRouteGenerationMode
        });
        for (const segment of segments) {
          this.addConnections(segment, connections);
          seaRoutes.push({ feature, cells: segment } as Route);
        }
      }
    }

    return seaRoutes;
  }

  /** Adds one sea lane for every peaceful neighboring State pair sharing a navigable water feature. */
  private generatePeacefulNeighborSeaRoutes(
    connections: Map<string, boolean>,
    seaRouteGenerationMode: SeaRouteGenerationMode
  ) {
    return this.generateNeighborSeaRoutes(connections, seaRouteGenerationMode, this.getPeacefulNeighborStatePairs());
  }

  /** Adds low-grade sea lanes for all adjacent States, irrespective of their current diplomatic relation. */
  private generateAllAdjacentStateSeaRoutes(
    connections: Map<string, boolean>,
    seaRouteGenerationMode: SeaRouteGenerationMode
  ) {
    return this.generateNeighborSeaRoutes(connections, seaRouteGenerationMode, this.getAllAdjacentStatePairs());
  }

  private generateNeighborSeaRoutes(
    connections: Map<string, boolean>,
    seaRouteGenerationMode: SeaRouteGenerationMode,
    statePairs: ReadonlyArray<[State, State]>
  ) {
    const { pack } = this.worldContext;
    if (!this.allowsGeneratedSeaLanes()) return [];
    const seaRoutes: Route[] = [];

    for (const [firstState, secondState] of statePairs) {
      const firstPorts = pack.burgs.filter(burg => burg.state === firstState.i && this.opensSeaLane(burg));
      const secondPorts = pack.burgs.filter(burg => burg.state === secondState.i && this.opensSeaLane(burg));
      const pairs = this.getSortedBurgPairs(firstPorts, secondPorts, (firstPort, secondPort) =>
        Boolean(firstPort.port && firstPort.port === secondPort.port)
      );
      const connectedFeatures = new Set<number>();

      for (const [from, to] of pairs) {
        const feature = from.port as number;
        if (connectedFeatures.has(feature)) continue;
        const segments = this.findPathSegments({
          isWater: true,
          connections,
          start: from.cell,
          exit: to.cell,
          seaRouteGenerationMode
        });
        if (!segments.length) continue;
        for (const segment of segments) {
          this.addConnections(segment, connections);
          seaRoutes.push({ feature, cells: segment, international: true } as Route);
        }
        connectedFeatures.add(feature);
      }
    }

    return seaRoutes;
  }

  /**
   * Creates charted river-trade lines between successive downstream river ports.
   * They share the existing sea-route presentation layer, but remain visual-only:
   * RiverNavigationGraph is the sole authority for directed river travel.
   */
  private generateRiverRoutes(): Route[] {
    const { pack } = this.worldContext;
    // Land-origin frontier has no ships; river lines share the searoutes layer.
    if (!this.allowsGeneratedSeaLanes()) return [];
    const riverGraph = buildRiverNavigationGraph(pack, { respectCrossings: false });
    const riverPorts = pack.burgs.filter(burg => this.opensRiverLane(burg));
    const riverRoutes: Route[] = [];

    for (const source of riverPorts) {
      const lane = this.riverLaneFrom(source, riverPorts, riverGraph);
      if (lane) riverRoutes.push(lane);
    }

    return riverRoutes;
  }

  /** The charted lane from a river port down to the nearest port downstream, if any. */
  private riverLaneFrom(
    source: Burg,
    riverPorts: Burg[],
    riverGraph: ReturnType<typeof buildRiverNavigationGraph>
  ): Route | undefined {
    const { pack } = this.worldContext;
    const sourcePortFeature = source.port;
    if (!sourcePortFeature) return;
    if (!riverGraph.getOutgoing(source.cell).length) return;

    let nearest: { cells: number[]; distance: number; target: Burg } | undefined;
    for (const target of riverPorts) {
      if (target.i === source.i) continue;
      const path = findDownstreamRiverPath(riverGraph, source.cell, target.cell);
      if (!path) continue;

      if (
        !nearest ||
        path.distanceMapUnits < nearest.distance ||
        (path.distanceMapUnits === nearest.distance && target.cell < nearest.target.cell)
      ) {
        nearest = { cells: path.cellIds, distance: path.distanceMapUnits, target };
      }
    }
    if (!nearest) return;

    const anchors = nearest.cells.map(cellId => pack.cells.p[cellId] as [number, number]);
    // Leave and reach each town where the drawn river passes its bank site (its river quay on
    // harbour-model maps), not at the cell centre: a straight centre-to-town leg can cross land.
    const from = this.riverLaneEnd(source),
      to = this.riverLaneEnd(nearest.target);
    if (!from || !to) return;
    const points = this.alongRiverToBurg(
      this.alongRiverToBurg(this.addMeandering(nearest.cells, anchors), from).reverse(),
      to
    ).reverse();
    const [firstX, firstY] = points[0];
    if (from.x !== firstX || from.y !== firstY) points.unshift([from.x, from.y, source.cell]);
    const [lastX, lastY] = points.at(-1)!;
    if (to.x !== lastX || to.y !== lastY) points.push([to.x, to.y, nearest.target.cell]);
    // An estuary's river quay can stand on the physical river's short seaward stretch (H2): the
    // lane stops where the river meets the drawn coast instead of sailing out to it (H4).
    if (this.harbourLanes)
      for (const end of [points.length - 1, 0]) {
        const [x, y] = points[end];
        if (points.length > 2 && !this.harbourLanes.land.onLand(x, y)) points.splice(end, 1);
      }
    // H4b: nor does it run out past its quay to the mouth and back (a hairpin over the sea).
    if (this.harbourLanes) {
      const { land } = this.harbourLanes;
      while (points.length > 2 && !land.onLand(points[1][0], points[1][1])) points.splice(1, 1);
      while (points.length > 2 && !land.onLand(points.at(-2)![0], points.at(-2)![1])) points.splice(-2, 1);
    }
    // H4b: drawn on the river's own centreline curve, not re-curved at α 0.5.
    let lane = points;
    if (this.harbourLanes) {
      const metres = this.harbourLanes.metersPerMapUnit;
      const curve = riverLaneGeometry(points, this.riverCentrelines, 20 / metres, RIVER_QUAY_LEG_MAX_METERS / metres);
      if (!curve) {
        this.harbourLanes.record.droppedRiverLanes++;
        return;
      }
      lane = curve;
    }
    return {
      i: -1,
      group: "searoutes",
      feature: sourcePortFeature,
      cells: nearest.cells,
      points: lane,
      vessel: "river",
      ...(this.harbourLanes ? { geometry: "waterMesh" as const } : {})
    };
  }

  /**
   * Charts the river lane of a town that became a river port after generation.
   * Uses the cargo-vessel graph that generation prunes with, so the lane is passable.
   */
  connectRiverPort(cellId: number): Route | undefined {
    const { pack } = this.worldContext;
    const source = pack.burgs[pack.cells.burg[cellId]];
    if (!this.allowsGeneratedSeaLanes() || !this.opensRiverLane(source)) return;
    this.syncRivers();
    const riverPorts = pack.burgs.filter(burg => this.opensRiverLane(burg));
    this.harbourLanes = this.prepareHarbourLanes();
    let lane: Route | undefined;
    try {
      lane = this.riverLaneFrom(source, riverPorts, buildRiverNavigationGraph(pack, { vessel: RIVER_CARGO_VESSEL }));
    } finally {
      this.harbourLanes = null;
    }
    if (!lane) return;
    lane.i = this.getNextId();
    pack.routes.push(lane);
    pack.cells.routes = this.buildLinks(pack.routes);
    return lane;
  }

  /**
   * Moves the start of a meandered river lane along the drawn river polyline to
   * the point nearest `burg`: trims the lane when the town lies ahead of the
   * cell centre, extends it along the river otherwise. The search covers the
   * town's own river stretch, reaching the polyline end at a mouth.
   */
  private alongRiverToBurg(
    points: [number, number, number][],
    burg: { x: number; y: number }
  ): [number, number, number][] {
    const cellId = points[0]?.[2];
    const { pack } = this.worldContext;
    // A confluence cell belongs to several rivers; follow the one the town stands on.
    const riverId = cellId === undefined ? 0 : pack.cells.r[cellId];
    const river = pack.rivers.find(r => r.i === riverId);
    const polygon = this.riverPolygons.get(riverId);
    if (!river || !polygon) return points;
    const indexOf = (cell: number | undefined) => {
      if (cell === undefined || cell < 0) return -1;
      const [cx, cy] = pack.cells.p[cell];
      return polygon.findIndex(p => p[0] === cx && p[1] === cy);
    };
    const idx0 = indexOf(cellId);
    if (idx0 < 0) return points;
    const seq = river.cells.indexOf(cellId);
    const previous = indexOf(river.cells[seq - 1]);
    const next = indexOf(river.cells[seq + 1]);
    // A mouth cell's next river cell is the sea: its stretch runs to the polyline end.
    const lo = Math.min(previous < 0 ? (seq === 0 ? 0 : idx0) : previous, idx0);
    const hi = Math.max(next < 0 ? polygon.length - 1 : next, idx0);

    // Nearest point on the drawn polyline, as fractional polyline index `at`.
    let at = idx0;
    let nearest: [number, number] = [polygon[idx0][0], polygon[idx0][1]];
    let nearestDistance = Math.hypot(nearest[0] - burg.x, nearest[1] - burg.y);
    for (let k = lo; k < hi; k++) {
      const [ax, ay] = polygon[k];
      const [bx, by] = polygon[k + 1];
      const length = pow(bx - ax, 2) + pow(by - ay, 2);
      const t = length ? Math.max(0, Math.min(1, ((burg.x - ax) * (bx - ax) + (burg.y - ay) * (by - ay)) / length)) : 0;
      const q: [number, number] = [ax + (bx - ax) * t, ay + (by - ay) * t];
      const d = Math.hypot(q[0] - burg.x, q[1] - burg.y);
      if (d < nearestDistance) {
        at = k + t;
        nearest = q;
        nearestDistance = d;
      }
    }
    if (at === idx0) return points;

    const sameAs = (point: readonly number[] | undefined, k: number) =>
      !!point && !!polygon[k] && point[0] === polygon[k][0] && point[1] === polygon[k][1];
    const direction = sameAs(points[1], idx0 - 1) ? -1 : 1;
    const start: [number, number, number] = [nearest[0], nearest[1], cellId];
    if ((at - idx0) * direction > 0) {
      // The town lies ahead along the lane: drop the vertices it passes.
      let skip = 0;
      while (
        skip < points.length - 1 &&
        sameAs(points[skip], idx0 + skip * direction) &&
        (idx0 + skip * direction - at) * direction <= 0
      )
        skip++;
      return [start, ...points.slice(skip)];
    }
    // The town lies behind the lane start: extend along the river towards it.
    const extension: [number, number, number][] = [start];
    for (let k = direction > 0 ? Math.ceil(at) : Math.floor(at); k !== idx0; k += direction)
      extension.push([polygon[k][0], polygon[k][1], cellId]);
    return [...extension, ...points];
  }

  /** A town that may open river lanes: a river port with, on harbour-model maps, a river quay (H4, H10). */
  private opensRiverLane(burg: Burg | undefined): boolean {
    const { pack } = this.worldContext;
    if (!burg?.i || burg.removed || !burg.port || burg.riverPort === false || !pack.cells.r[burg.cell]) return false;
    if (!harbourModelEnabled(this.worldContext)) return true;
    return Boolean(burg.waterAccess?.port.river && this.riverLaneEnd(burg));
  }

  /** Where a river lane ends at a town: its river quay on harbour-model maps, else the town. */
  private riverLaneEnd(burg: Burg): { x: number; y: number } | null {
    if (!harbourModelEnabled(this.worldContext)) return { x: burg.x, y: burg.y };
    const metres = mapUnitMeters(this.worldContext.distanceScale, mapSetting("distanceUnit"));
    const bank = riverQuay(burg, metres);
    return bank ? { x: bank.quay[0], y: bank.quay[1] } : null;
  }

  /** Sea quays for harbour-model maps (H4), or null where lanes keep their cell-edge anchors. */
  private prepareHarbourLanes(): HarbourLanes | null {
    if (!harbourModelEnabled(this.worldContext) || !this.allowsGeneratedSeaLanes()) return null;
    return prepareHarbourLanes(this.worldContext, mapSetting("distanceUnit"));
  }

  /** A port that may open sea lanes: a true ocean port and, on harbour-model maps, one with a sea quay. */
  private opensSeaLane(burg: Burg | undefined): boolean {
    if (!isTrueOceanPortBurg(burg, this.worldContext.pack)) return false;
    return !this.harbourLanes || Boolean(seaLaneQuay(this.harbourLanes, burg));
  }

  /** Water cells sea lanes end at: where a lane joins another one. */
  private seaLaneJunctions(routes: readonly Pick<Route, "cells" | "points">[]): Set<number> {
    const { cells } = this.worldContext.pack;
    const junctions = new Set<number>();
    for (const route of routes) {
      const path = route.cells ?? route.points.map(p => p[2]);
      for (const cell of [path[0], path.at(-1)]) if (cell !== undefined && cells.h[cell] < 20) junctions.add(cell);
    }
    return junctions;
  }

  /**
   * Sea-lane points: on harbour-model maps the lane on the drawn water, quay to quay (H4b), or null
   * when no clear water line follows the cell path (the lane is not generated); else cell anchors.
   */
  private seaLanePoints(
    cells: number[],
    pointsArray: Point[],
    junctions: ReadonlySet<number> = new Set()
  ): [number, number, number][] | null {
    if (!this.harbourLanes) return this.getPoints("searoutes", cells, pointsArray);
    const points = seaLaneGeometry(this.harbourLanes, cells, junctions);
    if (!points) this.harbourLanes.record.droppedLanes++;
    return points;
  }

  /** Keeps the record of the last harbour-model lane generation for diagnostics. */
  private recordHarbourLanes(): void {
    if (this.harbourLanes) this.worldContext.pack.harbourLanes = this.harbourLanes.record;
  }

  private preparePointsArray(): Point[] {
    const { pack } = this.worldContext;
    const { cells, burgs } = pack;
    return cells.p.map(([x, y], cellId) => {
      const burgId = cells.burg[cellId];
      if (burgId) return [burgs[burgId].x, burgs[burgId].y];
      return [x, y];
    });
  }

  private getPoints(group: string, cells: number[], points: Point[]): [number, number, number][] {
    const { pack } = this.worldContext;
    const data: [number, number, number][] = cells.map(cellId => {
      const burg = pack.burgs[pack.cells.burg[cellId]];
      const position = group === "searoutes" && burg?.port ? getPortAnchorPosition(pack, burg) : points[cellId];
      return [...position, cellId] as [number, number, number];
    });

    // resolve sharp angles
    if (group !== "searoutes") {
      for (let i = 1; i < cells.length - 1; i++) {
        const cellId = cells[i];
        if (pack.cells.burg[cellId]) continue;

        const [prevX, prevY] = data[i - 1];
        const [currX, currY] = data[i];
        const [nextX, nextY] = data[i + 1];

        const dAx = prevX - currX;
        const dAy = prevY - currY;
        const dBx = nextX - currX;
        const dBy = nextY - currY;
        const angle = Math.abs((Math.atan2(dAx * dBy - dAy * dBx, dAx * dBx + dAy * dBy) * 180) / Math.PI);

        if (angle < ROUTES_SHARP_ANGLE) {
          const middleX = (prevX + nextX) / 2;
          const middleY = (prevY + nextY) / 2;
          let newX: number, newY: number;

          if (angle < ROUTES_VERY_SHARP_ANGLE) {
            newX = rn((currX + middleX * 2) / 3, 2);
            newY = rn((currY + middleY * 2) / 3, 2);
          } else {
            newX = rn((currX + middleX) / 2, 2);
            newY = rn((currY + middleY) / 2, 2);
          }

          if (findClosestCell(newX, newY, undefined, pack) === cellId) {
            // Local only — do NOT write back into the shared points[] array.
            // Mutating the shared array made later routes freeze different coords for the
            // same cell than earlier routes, so stub trails failed to meet the main path
            // at junctions (e.g. Nesia route 151 end vs 166 at cell 3652, ~5 map units apart).
            data[i] = [newX, newY, cellId];
          }
        }
      }
    }

    // Keep one control point per cell. Peak-clip avoidance is applied only when
    // rendering (getPath → densifyLandRoutePoints) so stored geometry stays smooth.
    return data; // [[x, y, cell], [x, y, cell]];
  }

  // merge routes so that the last cell of one route is the first cell of the next route
  private mergeRoutes(routes: Route[]): Route[] {
    let routesMerged = 0;

    for (let i = 0; i < routes.length; i++) {
      const thisRoute = routes[i];
      if (thisRoute.merged) continue;

      for (let j = i + 1; j < routes.length; j++) {
        const nextRoute = routes[j];
        if (nextRoute.merged) continue;

        if (nextRoute.cells!.at(0) === thisRoute.cells!.at(-1)) {
          routesMerged++;
          thisRoute.cells = thisRoute.cells!.concat(nextRoute.cells!.slice(1));
          if (nextRoute.international) thisRoute.international = true;
          nextRoute.merged = true;
        }
      }
    }

    return routesMerged > 1 ? this.mergeRoutes(routes) : routes;
  }
  private createRoutesData(routes: Route[], seaRouteGenerationMode: SeaRouteGenerationMode) {
    // Land and water are separate networks. A road at a river port must not
    // cause the river voyage to be treated as already materialized, or vice
    // versa. Locked routes seed only their own network.
    const landConnections = new Map<string, boolean>();
    const waterConnections = new Map<string, boolean>();
    for (const route of routes) {
      if (isRiverLane(route)) continue;
      this.addConnections(
        route.points.map(point => point[2]),
        route.group === "searoutes" ? waterConnections : landConnections
      );
    }

    // Harbour-model maps (H5): land roads search a graph that keeps the river banks apart.
    this.bankGraph = harbourModelEnabled(this.worldContext)
      ? measureGenerationStep("bankRouteGraph", () => new BankRouteGraph(this.worldContext, mapSetting("distanceUnit")))
      : null;
    // Settlement-plan nodes and frontier outposts are population sites, not
    // route endpoints. Every generated network is based on actual burgs.
    const mainRoads = this.generateMainRoads(landConnections);
    const trails = this.generateTrails(landConnections);
    const autonomousSettlementTrails = this.generateAutonomousSettlementTrails(landConnections);
    const internationalTrails = this.generateInternationalTrails(landConnections);
    const peacefulNeighborTrails = this.generatePeacefulNeighborTrails(landConnections);
    const allAdjacentStateTrails = this.generateAllAdjacentStateTrails(landConnections);
    this.harbourLanes = this.prepareHarbourLanes();
    const seaRoutes = this.generateSeaRoutes(waterConnections, seaRouteGenerationMode);
    const autonomousSettlementSeaRoutes = this.generateAutonomousSettlementSeaRoutes(
      waterConnections,
      seaRouteGenerationMode
    );
    const peacefulNeighborSeaRoutes = this.generatePeacefulNeighborSeaRoutes(waterConnections, seaRouteGenerationMode);
    const allAdjacentStateSeaRoutes = this.generateAllAdjacentStateSeaRoutes(waterConnections, seaRouteGenerationMode);
    const riverRoutes = this.generateRiverRoutes();
    const pointsArray = this.preparePointsArray();

    const landGroups: [Route["group"], Route[], boolean][] = [
      ["roads", this.mergeRoutes(mainRoads), false],
      ["trails", this.mergeRoutes([...trails, ...autonomousSettlementTrails]), false],
      ["trails", this.mergeRoutes([...internationalTrails, ...peacefulNeighborTrails, ...allAdjacentStateTrails]), true]
    ];
    // Bank-graph roads (H5) keep a corner sharp where routes meet: at every route end and every node
    // two routes share. Their other corners are rounded.
    const sharp = new Set<number>();
    if (this.bankGraph) {
      const seen = new Set<number>();
      const paths: number[][] = [];
      for (const [, list] of landGroups)
        for (const { cells, merged } of list) {
          if (merged || !cells?.length) continue;
          paths.push(cells);
          sharp.add(cells[0]);
          sharp.add(cells.at(-1)!);
          for (const node of new Set(cells)) {
            if (seen.has(node)) sharp.add(node);
            seen.add(node);
          }
        }
      // A junction's point sits where the roads through it meet best, not at its cell's centre.
      this.bankGraph.placeJunctions(paths, sharp);
    }
    for (const [group, list, international] of landGroups)
      for (const { feature, cells, merged } of list) {
        if (merged) continue;
        const route: Route = this.bankGraph
          ? {
              i: routes.length,
              group,
              feature,
              points: this.bankGraph.routePoints(cells!, sharp),
              cells: cells!.map(node => this.bankGraph!.cellOf(node)).filter((cell, k, all) => cell !== all[k - 1]),
              geometry: "bankGraph"
            }
          : { i: routes.length, group, feature, points: this.getPoints(group, cells!, pointsArray), cells: cells! };
        if (international) route.international = true;
        routes.push(route);
      }
    if (this.bankGraph) this.worldContext.pack.bankRoutes = this.bankGraph.record;

    const mergedSeaRoutes = this.mergeRoutes([
      ...seaRoutes,
      ...autonomousSettlementSeaRoutes,
      ...peacefulNeighborSeaRoutes,
      ...allAdjacentStateSeaRoutes
    ]).filter(route => !route.merged);
    // Where a lane ends on another lane (open water, not a port): that point is never dropped.
    const junctions = this.seaLaneJunctions([...mergedSeaRoutes, ...routes.filter(isSeaLane)]);
    for (const { feature, cells, international } of mergedSeaRoutes) {
      const points = this.seaLanePoints(cells!, pointsArray, junctions);
      if (!points) continue;
      const route: Route = { i: routes.length, group: "searoutes", feature, points, cells: cells!, vessel: "sea" };
      if (this.harbourLanes) route.geometry = "waterMesh";
      if (international) route.international = true;
      routes.push(route);
    }

    for (const riverRoute of riverRoutes) {
      riverRoute.i = routes.length;
      routes.push(riverRoute);
    }

    this.snapJunctionEnds(routes);
    this.recordHarbourLanes();
    this.harbourLanes = null;
    this.bankGraph = null;
    return routes;
  }

  /**
   * A route that ends by joining another route stops at the raw cell centre, while the joined
   * route may have had its point in that cell eased by the sharp-angle pass in getPoints. Move such
   * a non-settlement end onto the joined route's point so the two meet instead of stopping short.
   */
  private snapJunctionEnds(routes: Route[], targets: Route[] = routes): void {
    const { pack } = this.worldContext;
    const land = routes.filter(route => route.group !== "searoutes" && route.points?.length > 1);
    const interior = new Map<number, [number, number][]>();
    for (const route of land)
      for (let i = 1; i < route.points.length - 1; i++) {
        const [x, y, cell] = route.points[i];
        if (!interior.has(cell)) interior.set(cell, []);
        interior.get(cell)!.push([x, y]);
      }
    const landSet = new Set(land);
    for (const route of targets.filter(route => landSet.has(route)))
      for (const index of [0, route.points.length - 1]) {
        const [x, y, cell] = route.points[index];
        if (pack.cells.burg[cell]) continue;
        let best: [number, number] | undefined;
        let bestDistance = Infinity;
        for (const point of interior.get(cell) ?? []) {
          const distance = Math.hypot(point[0] - x, point[1] - y);
          if (distance < bestDistance) [best, bestDistance] = [point, distance];
        }
        if (best && bestDistance > 1e-7) route.points[index] = [best[0], best[1], cell];
      }
  }

  generate(
    worldContext: WorldContext,
    viewContext: Readonly<ViewContext> | undefined,
    appServices: AppServices,
    state: WorldState,
    lockedRoutes: Route[] = [],
    seaRouteGenerationMode?: SeaRouteGenerationMode,
    landRouteGenerationMode?: LandRouteGenerationMode
  ) {
    this.worldContext = worldContext;
    this.viewContext = viewContext;
    this.appServices = appServices;
    // Freshly generated routes are what the load-time route repair would produce.
    markLoadRepairCurrent(worldContext.options, "routes");
    const { pack } = state;
    const resolvedSeaRouteGenerationMode =
      seaRouteGenerationMode ?? worldContext.options.seaRouteGenerationMode ?? "augmented";
    const resolvedLandRouteGenerationMode =
      landRouteGenerationMode ?? worldContext.options.landRouteGenerationMode ?? "elevationAware";
    const resolvedLandRouteElevationAversion = clampLandRouteElevationAversion(
      worldContext.options.landRouteElevationAversion
    );
    // Both land and water pathfinders need current river adjacency: water uses
    // it to sail navigable channels, while land uses it to avoid following one.
    measureGenerationStep("sync", () => this.sync());
    worldContext.options.seaRouteGenerationMode = resolvedSeaRouteGenerationMode;
    worldContext.options.landRouteGenerationMode = resolvedLandRouteGenerationMode;
    worldContext.options.landRouteElevationAversion = resolvedLandRouteElevationAversion;
    pack.routes = measureGenerationStep("createRoutesData", () =>
      this.createRoutesData(lockedRoutes, resolvedSeaRouteGenerationMode)
    );
    // River-road convergence (shared bridge sites for CE) never decides which routes
    // survive pruning (0 of 10 seeds, 2026-10-09) and moves FMG roads by < 0.3 px at
    // zoom 1; it runs on demand when CE needs a burg site (getBurgSiteDescriptor).
    pack.cells.routes = measureGenerationStep("buildLinks", () => this.buildLinks(pack.routes));
    measureGenerationStep("resolveRiverRouteCrossings", () =>
      resolveRiverRouteCrossings(worldContext, NO_RIVER_ROAD_CONVERGENCE)
    );
    const { finalRiverGraph, finalSeaShipRiverGraph } = measureGenerationStep("river-navigation-graphs", () => ({
      finalRiverGraph: buildRiverNavigationGraph(pack, { vessel: RIVER_CARGO_VESSEL }),
      finalSeaShipRiverGraph: buildRiverNavigationGraph(pack, { vessel: SEA_SAILING_VESSEL })
    }));
    const preservesSeaShipPassage = (route: Route): boolean => {
      if (!isSeaLane(route)) return true;
      const cells = route.cells ?? route.points.map(p => p[2]);
      return cells.slice(1).every((next, index) => {
        const current = cells[index];
        // A coastal port's sea haven is separate from its local river frontage.
        if (
          !pack.cells.r[current] ||
          pack.cells.r[current] !== pack.cells.r[next] ||
          !this.riverAdjacency.has(`${current}-${next}`)
        )
          return true;
        return (
          finalSeaShipRiverGraph.getOutgoing(current).some(edge => edge.toCellId === next) ||
          finalSeaShipRiverGraph.getOutgoing(next).some(edge => edge.toCellId === current)
        );
      });
    };
    const getPruneReason = (route: Route): PrunedRoute["reason"] | undefined => {
      if (route.lock) return;
      if ((route.riverCrossings ?? []).some(c => c.plan.kind === "none")) return "impassableRiverCrossing";
      if (!preservesSeaShipPassage(route)) return "seaShipPassage";
      if (
        isRiverLane(route) &&
        !(route.cells ?? [])
          .slice(1)
          .every((cell, index) => finalRiverGraph.getOutgoing(route.cells![index]).some(edge => edge.toCellId === cell))
      )
        return "riverNavigation";
    };
    const prunedRoutes: PrunedRoute[] = [];
    pack.routes = measureGenerationStep("prune-impassable-routes", () =>
      pack.routes.filter(route => {
        const reason = getPruneReason(route);
        if (reason) prunedRoutes.push({ route, reason });
        return !reason;
      })
    );
    pack.prunedRoutes = prunedRoutes;
    pack.cells.routes = measureGenerationStep("buildLinks", () => this.buildLinks(pack.routes));
    // Physical land connections replace every generated land route, so their gaps need no detour.
    // Bank-graph roads (H5) cross rivers only where a crossing can be built: a pruned one is a
    // planning mismatch to measure, not a gap to patch with cell-centre roads.
    if (!worldContext.options.landConnectionGeneration && !harbourModelEnabled(worldContext))
      measureGenerationStep("repair-pruned-route-gaps", () => this.repairPrunedRouteGaps(prunedRoutes));
    if (worldContext.options.landConnectionGeneration) {
      const physical = measureGenerationStep("generateWorldLandConnections", () =>
        generateWorldLandConnections(worldContext, mapSetting("distanceUnit"))
      );
      if ("routes" in physical) {
        pack.routes = [...pack.routes.filter(route => route.group === "searoutes" || route.lock), ...physical.routes];
        pack.cells.routes = this.buildLinks(pack.routes);
      } else {
        delete worldContext.options.registeredLandConnections;
        console.warn("Physical land connections unresolved", physical.reason);
      }
    }
  }

  /**
   * Removing a land route at an impassable river crossing strands the burgs on it and the
   * routes that joined it. For each such route, label the surviving land network near the
   * route only (see DETOUR_REGION_MIN_MARGIN_SPACINGS) and join each separated component to
   * another one by a detour of the same group, inside the same region. A detour that again
   * meets an impassable crossing blocks that river cell and is searched once more.
   */
  private repairPrunedRouteGaps(prunedRoutes: PrunedRoute[]): void {
    const { pack } = this.worldContext;
    const gaps = prunedRoutes.filter(
      record =>
        record.reason === "impassableRiverCrossing" && record.route.group !== "searoutes" && !isRiverLane(record.route)
    );
    if (!gaps.length) return;

    const routeCells = (route: Route) => route.cells ?? route.points.map(point => point[2]);
    const isLandRoute = (route: Route) => route.group !== "searoutes" && !isRiverLane(route);
    const landConnections = new Map<string, boolean>();
    const landLinks = new Map<number, number[]>();
    const addLandRoute = (route: Route) => {
      const cells = routeCells(route);
      this.addConnections(cells, landConnections);
      for (let i = 1; i < cells.length; i++) {
        if (cells[i - 1] === cells[i]) continue;
        for (const [from, to] of [
          [cells[i - 1], cells[i]],
          [cells[i], cells[i - 1]]
        ]) {
          if (!landLinks.has(from)) landLinks.set(from, []);
          landLinks.get(from)!.push(to);
        }
      }
    };
    for (const route of pack.routes) if (isLandRoute(route)) addLandRoute(route);

    const pointsArray = this.preparePointsArray();
    let nextId = Math.max(-1, ...pack.routes.map(route => route.i), ...prunedRoutes.map(({ route }) => route.i)) + 1;
    let added = false;

    for (const record of gaps) {
      const removedCells = routeCells(record.route);
      const inRegion = this.getGapRegion(removedCells);

      // Local components of the surviving network that touch the removed route.
      const component = new Map<number, number>();
      const anchors: number[][] = [];
      for (const anchor of removedCells) {
        if (component.has(anchor) || (!pack.cells.burg[anchor] && !landLinks.has(anchor))) continue;
        const id = anchors.length;
        anchors.push([anchor]);
        component.set(anchor, id);
        const queue = [anchor];
        while (queue.length) {
          const cell = queue.pop()!;
          for (const next of landLinks.get(cell) ?? []) {
            if (component.has(next) || !inRegion(next)) continue;
            component.set(next, id);
            queue.push(next);
          }
        }
      }
      for (const anchor of removedCells) {
        const id = component.get(anchor);
        if (id !== undefined && !anchors[id].includes(anchor)) anchors[id].push(anchor);
      }
      if (anchors.length < 2) {
        record.repair = "connected";
        continue;
      }

      const parent = anchors.map((_, id) => id);
      const find = (id: number): number => {
        while (parent[id] !== id) id = parent[id];
        return id;
      };
      const blocked = { cells: new Set<number>(), edges: new Set<string>() };
      this.blockImpassableCrossings(record.route, blocked);
      const allowedStates = new Set(removedCells.map(cell => pack.cells.state[cell]).filter(Boolean));
      const baseCost = this.createCostEvaluator({
        isWater: false,
        connections: landConnections,
        landMode: record.route.group === "roads" ? "roads" : "trails"
      });
      const getCost = (from: number, to: number) => {
        if (blocked.cells.has(to) || blocked.edges.has(`${from}-${to}`) || !inRegion(to)) return Infinity;
        if (pack.cells.state[to] && !allowedStates.has(pack.cells.state[to])) return Infinity;
        return baseCost(from, to);
      };
      const detourRouteIds: number[] = [];
      let joined = 0;

      for (let id = 0; id < anchors.length; id++) {
        if (new Set(anchors.map((_, other) => find(other))).size === 1) break;
        for (let attempt = 0; attempt < MAX_DETOUR_ATTEMPTS; attempt++) {
          const own = find(id);
          const pathCells = findPath(
            anchors[id][0],
            cell => component.has(cell) && find(component.get(cell)!) !== own,
            getCost,
            pack
          );
          if (!pathCells) break;
          const candidates = this.getRouteSegments(pathCells, landConnections).map(cells => {
            const route: Route = {
              i: -1,
              group: record.route.group,
              feature: record.route.feature,
              points: this.getPoints(record.route.group, cells, pointsArray),
              cells
            };
            if (record.route.international) route.international = true;
            return route;
          });
          this.snapJunctionEnds([...pack.routes.filter(isLandRoute), ...candidates], candidates);
          resolveRiverCrossingsForRoutes(this.worldContext, candidates);
          const blockedBefore = blocked.cells.size + blocked.edges.size;
          for (const candidate of candidates) this.blockImpassableCrossings(candidate, blocked);
          if (blocked.cells.size + blocked.edges.size > blockedBefore) continue;
          if (candidates.some(route => route.riverCrossings!.some(c => c.plan.kind === "none"))) break;

          for (const route of candidates) {
            route.i = nextId++;
            pack.routes.push(route);
            addLandRoute(route);
            detourRouteIds.push(route.i);
          }
          parent[own] = find(component.get(pathCells.at(-1)!)!);
          joined++;
          added = true;
          break;
        }
      }

      if (detourRouteIds.length) record.detourRouteIds = detourRouteIds;
      const remaining = new Set(anchors.map((_, id) => find(id))).size;
      record.repair = remaining === 1 ? "detoured" : joined ? "partial" : "failed";
    }

    if (added) pack.cells.routes = this.buildLinks(pack.routes);
  }

  /** Bounding box of the cells grown by half its larger side (at least a few grid spacings). */
  private getGapRegion(cells: number[]): (cellId: number) => boolean {
    const { pack, grid } = this.worldContext;
    const xs = cells.map(cell => pack.cells.p[cell][0]);
    const ys = cells.map(cell => pack.cells.p[cell][1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const margin = Math.max(
      Math.max(maxX - minX, maxY - minY) / 2,
      DETOUR_REGION_MIN_MARGIN_SPACINGS * (grid?.spacing ?? 0)
    );
    return cellId => {
      const [x, y] = pack.cells.p[cellId];
      return x >= minX - margin && x <= maxX + margin && y >= minY - margin && y <= maxY + margin;
    };
  }

  /**
   * Blocks the route's step over each river it cannot cross, and the river cells beside that
   * step (burg cells stay reachable).
   */
  private blockImpassableCrossings(route: Route, blocked: { cells: Set<number>; edges: Set<string> }): void {
    const { pack } = this.worldContext;
    for (const crossing of route.riverCrossings ?? []) {
      if (crossing.plan.kind !== "none") continue;
      if (!pack.cells.burg[crossing.cellId]) blocked.cells.add(crossing.cellId);
      let nearest = 1;
      let nearestDistance = Infinity;
      for (let j = 1; j < route.points.length; j++) {
        const [ax, ay] = route.points[j - 1];
        const [bx, by] = route.points[j];
        const distance =
          Math.hypot(crossing.point[0] - ax, crossing.point[1] - ay) +
          Math.hypot(crossing.point[0] - bx, crossing.point[1] - by) -
          Math.hypot(bx - ax, by - ay);
        if (distance < nearestDistance) [nearest, nearestDistance] = [j, distance];
      }
      const step = [route.points[nearest - 1]?.[2], route.points[nearest]?.[2]];
      if (step[0] !== undefined && step[1] !== undefined && step[0] !== step[1])
        blocked.edges.add(`${step[0]}-${step[1]}`).add(`${step[1]}-${step[0]}`);
      for (const cell of step)
        if (cell !== undefined && pack.cells.r[cell] === crossing.riverId && !pack.cells.burg[cell])
          blocked.cells.add(cell);
    }
  }

  // utility functions
  isConnected(cellId: number): boolean {
    const { pack } = this.worldContext;
    const routes = pack.cells.routes;
    return routes[cellId] && Object.keys(routes[cellId]).length > 0;
  }

  getNextId() {
    const { pack } = this.worldContext;
    return pack.routes.length ? Math.max(...pack.routes.map(r => r.i)) + 1 : 0;
  }

  // connect cell with routes system by land
  connect(cellId: number): Route | undefined {
    return this.connectToNetwork(
      cellId,
      () => true,
      c =>
        c !== cellId &&
        isLand(c, this.worldContext.pack) &&
        (this.isConnected(c) || !!this.worldContext.pack.cells.burg[c])
    );
  }

  /**
   * Extends one State's movement network into unclaimed land without using a
   * foreign State as a shortcut. Frontier Expansion owns the political choice;
   * this generator only materializes the approved supply trail.
   */
  connectFrontier(cellId: number, stateId: number): Route | undefined {
    const { pack } = this.worldContext;
    return this.connectToNetwork(
      cellId,
      c => !pack.cells.state[c] || pack.cells.state[c] === stateId,
      c =>
        c !== cellId &&
        isLand(c, pack) &&
        pack.cells.state[c] === stateId &&
        (this.isConnected(c) || pack.burgs[pack.cells.burg[c]]?.state === stateId)
    );
  }

  /**
   * Joins a port over its navigable river or sea feature. Standard maps permit
   * international sea access; Frontier maps retain same-State access. This is
   * intentionally separate from `connectFrontier`: a supply trail stays on land.
   */
  connectPort(cellId: number, stateId: number): Route | undefined {
    this.harbourLanes = this.prepareHarbourLanes();
    try {
      return this.connectPortOverWater(cellId, stateId);
    } finally {
      this.harbourLanes = null;
    }
  }

  private connectPortOverWater(cellId: number, stateId: number): Route | undefined {
    const { pack } = this.worldContext;
    const source = pack.burgs[pack.cells.burg[cellId]];
    const sourcePort = source?.port;
    if (!this.allowsGeneratedSeaLanes() || !this.opensSeaLane(source) || source.state !== stateId || !sourcePort) {
      return;
    }
    const international = this.allowsInternationalSeaRoutes();

    const targetCells = new Set(
      pack.burgs
        .filter(
          burg =>
            burg.i !== source.i &&
            (international || burg.state === stateId) &&
            burg.port === source.port &&
            this.opensSeaLane(burg)
        )
        .map(burg => burg.cell)
    );
    if (!targetCells.size) return;

    this.syncRivers();
    const baseCost = this.createCostEvaluator({
      isWater: true,
      connections: new Map(),
      seaRouteGenerationMode: this.worldContext.options.seaRouteGenerationMode ?? "augmented"
    });
    const getCost = (from: number, to: number) =>
      !international && pack.cells.state[to] !== 0 && pack.cells.state[to] !== stateId ? Infinity : baseCost(from, to);
    const pathCells = findPath(cellId, cell => cell !== cellId && targetCells.has(cell), getCost, pack);
    if (!pathCells) return;

    const newSegments = this.getRouteSegments(pathCells, this.getGroupConnections("searoutes"));
    // A port founded directly on an existing sea lane is already connected;
    // do not add a duplicate land trail or a second copy of that lane.
    const sourceSegment = newSegments.find(segment => segment[0] === cellId);
    if (!sourceSegment) return;

    const points = this.seaLanePoints(
      sourceSegment,
      this.preparePointsArray(),
      new Set([...this.seaLaneJunctions(pack.routes.filter(isSeaLane)), sourceSegment.at(-1)!])
    );
    if (!points) return;
    return this.appendRoute("searoutes", sourcePort, sourceSegment, points);
  }

  /**
   * Lays railway track directly between two named burg cells (e.g. two State
   * market towns once `railwayOperations` reaches `demonstrated` — see
   * docs/plan/steam-industrial-implementation.md §7). Unlike `connectFrontier`/
   * `connectToNetwork`, which walk to the *nearest* existing network node, this
   * connects two specific endpoints. Running alongside an existing road or
   * trail right-of-way is cheaper than surveying an independent line from
   * scratch, so track tends to follow roads without being a copy of them —
   * the two are still drawn as separate overlapping routes, never merged
   * into one type (§2 "道路との重複" of the design discussion).
   *
   * Returns false when no new track was materialized: the two cells are
   * already fully connected by rail, or no land path exists between them
   * without leaving `stateId`'s territory.
   */
  connectRailway(fromCellId: number, toCellId: number, stateId?: number): boolean {
    if (fromCellId === toCellId) return false;
    const { pack } = this.worldContext;
    this.syncRivers();

    const railwayConnections = this.getGroupConnections("railways");
    const roadConnections = this.getGroupConnections("roads");
    const trailConnections = this.getGroupConnections("trails");
    const baseCost = this.createCostEvaluator({
      isWater: false,
      connections: railwayConnections,
      landMode: "roads"
    });
    const getCost = (from: number, to: number) => {
      if (stateId && pack.cells.state[to] !== 0 && pack.cells.state[to] !== stateId) return Infinity;
      const cost = baseCost(from, to);
      if (cost === Infinity) return Infinity;

      const key = `${from}-${to}`;
      const reverseKey = `${to}-${from}`;
      const alongsideExisting =
        roadConnections.has(key) ||
        roadConnections.has(reverseKey) ||
        trailConnections.has(key) ||
        trailConnections.has(reverseKey);
      return alongsideExisting ? cost * 0.5 : cost;
    };

    const pathCells = findPath(fromCellId, cell => cell === toCellId, getCost, pack);
    if (!pathCells || pathCells.length < 2) return false;

    const segments = this.getRouteSegments(pathCells, railwayConnections);
    if (!segments.length) return false;

    let laid = false;
    for (const segment of segments) {
      if (segment.length < 2) continue;
      this.appendRoute("railways", pack.cells.f[segment[0]], segment);
      laid = true;
    }
    return laid;
  }

  /**
   * Lays a trail directly between two cells over the land, as `connectRailway` lays track: a mining town's
   * pack trains take the short way to the town that buys its ore where the road network would send them
   * round the hills (docs/plan/mineral-earth-composition.md §4.5, Decision 11A). The path keeps to land of
   * the two ends' States and unclaimed land; legs on an existing trail are not laid twice. Returns false when
   * nothing new was laid.
   */
  connectTrail(fromCellId: number, toCellId: number): boolean {
    if (fromCellId === toCellId) return false;
    const { pack } = this.worldContext;
    this.syncRivers();
    const states = new Set([pack.cells.state[fromCellId] ?? 0, pack.cells.state[toCellId] ?? 0, 0]);
    const trailConnections = this.getGroupConnections("trails");
    // No discount for the existing trails, or the path would ride the very detour it is meant to cut.
    const baseCost = this.createCostEvaluator({ isWater: false, connections: new Map(), landMode: "trails" });
    const getCost = (from: number, to: number) =>
      states.has(pack.cells.state[to] ?? 0) ? baseCost(from, to) : Number.POSITIVE_INFINITY;
    const pathCells = findPath(fromCellId, cell => cell === toCellId, getCost, pack);
    if (!pathCells || pathCells.length < 2) return false;

    let laid = false;
    for (const segment of this.getRouteSegments(pathCells, trailConnections)) {
      if (segment.length < 2) continue;
      this.appendRoute("trails", pack.cells.f[segment[0]], segment);
      laid = true;
    }
    return laid;
  }

  hasSeaRoute(cellId: number): boolean {
    const { pack } = this.worldContext;
    return Object.values(pack.cells.routes[cellId] ?? {}).some(routeId =>
      pack.routes.some(route => route.i === routeId && route.group === "searoutes")
    );
  }

  private connectToNetwork(
    cellId: number,
    canTraverse: (cellId: number) => boolean,
    isExit: (cellId: number) => boolean
  ): Route | undefined {
    const { pack } = this.worldContext;
    const baseCost = this.createCostEvaluator({
      isWater: false,
      connections: new Map(),
      landMode: "trails"
    });
    const getCost = (from: number, to: number) => (canTraverse(to) ? baseCost(from, to) : Infinity);
    const pathCells = findPath(cellId, isExit, getCost, pack);
    if (!pathCells) return;

    return this.appendRoute("trails", pack.cells.f[cellId], pathCells);
  }

  private appendRoute(
    group: "trails" | "searoutes" | "railways",
    feature: number,
    pathCells: number[],
    lanePoints?: [number, number, number][]
  ): Route {
    const { pack } = this.worldContext;
    const points = lanePoints ?? this.getPoints(group, pathCells, this.preparePointsArray());
    const routeId = this.getNextId();
    // Keep the source cells for focused SVG and WebGL rendering. Generated
    // routes used to have only points, so a focus scope omitted valid geometry.
    const newRoute: Route = {
      i: routeId,
      group,
      feature,
      points,
      cells: pathCells,
      ...(group === "searoutes" ? { vessel: "sea" as const } : {}),
      ...(group === "searoutes" && this.harbourLanes ? { geometry: "waterMesh" as const } : {})
    };
    pack.routes.push(newRoute);

    const addConnection = (from: number, to: number, routeId: number) => {
      const routes = pack.cells.routes;

      if (!routes[from]) routes[from] = {};
      routes[from][to] = routeId;

      if (!routes[to]) routes[to] = {};
      routes[to][from] = routeId;
    };

    for (let i = 0; i < pathCells.length; i++) {
      const currentCell = pathCells[i];
      const nextCellId = pathCells[i + 1];
      if (nextCellId !== undefined) addConnection(currentCell, nextCellId, routeId);
    }

    return newRoute as Route;
  }

  areConnected(from: number, to: number): boolean {
    const { pack } = this.worldContext;
    const routeId = pack.cells.routes[from]?.[to];
    return routeId !== undefined;
  }

  getRoute(from: number, to: number) {
    const { pack } = this.worldContext;
    const routeId = pack.cells.routes[from]?.[to];
    if (routeId === undefined) return null;

    const route = pack.routes.find(route => route.i === routeId);
    if (!route) return null;

    return route;
  }

  hasRoad(cellId: number): boolean {
    const { pack } = this.worldContext;
    const connections = pack.cells.routes[cellId];
    if (!connections) return false;

    return Object.values(connections).some(routeId => {
      const route = pack.routes.find(route => route.i === routeId);
      if (!route) return false;
      return route.group === "roads";
    });
  }

  isCrossroad(cellId: number): boolean {
    const { pack } = this.worldContext;
    const connections = pack.cells.routes[cellId];
    if (!connections) return false;
    if (Object.keys(connections).length > 3) return true;
    const roadConnections = Object.values(connections).filter(routeId => {
      const route = pack.routes.find(route => route.i === routeId);
      return route?.group === "roads";
    });
    return roadConnections.length > 2;
  }

  remove(route: Route) {
    const { pack } = this.worldContext;
    const routes = pack.cells.routes;

    for (const point of route.points) {
      const from = point[2];
      if (!routes[from]) continue;

      for (const [to, routeId] of Object.entries(routes[from])) {
        if (routeId === route.i) {
          delete routes[from][parseInt(to, 10)];
          delete routes[parseInt(to, 10)][from];
        }
      }
    }

    pack.routes = pack.routes.filter(r => r.i !== route.i);
  }

  getConnectivityRate(cellId: number): number {
    const { pack } = this.worldContext;
    const connections = pack.cells.routes[cellId];
    if (!connections) return 0;

    const connectivityRateMap: Record<string, number> = {
      roads: 0.2,
      trails: 0.1,
      searoutes: 0.2,
      default: 0.1
    };

    const connectivity = Object.values(connections).reduce((acc, routeId) => {
      const route = pack.routes.find(route => route.i === routeId);
      if (!route) return acc;
      const rate = connectivityRateMap[route.group] ?? connectivityRateMap.default;
      return acc + rate;
    }, 0.8);

    return connectivity;
  }

  generateName({ group, points }: { group: string; points: number[][] }): string {
    const { pack } = this.worldContext;
    if (points.length < 4) return "Unnamed route segment";

    function getBurgName() {
      const priority = [points.at(-1), points.at(0), points.slice(1, -1).reverse()];
      for (const [_x, _y, cellId] of priority as [number, number, number][]) {
        const burgId = pack.cells.burg[cellId as number];
        if (burgId) return getAdjective(pack.burgs[burgId].name!);
      }
      return null;
    }

    const model = rw(models[group]);
    const suffix = rw(suffixes[group]);

    const burgName = getBurgName();
    if (model === "burg_suffix" && burgName) return `${burgName} ${suffix}`;
    if (model === "prefix_suffix") return `${ra(prefixes)} ${suffix}`;
    if (model === "the_descriptor_prefix_suffix") return `The ${ra(descriptors)} ${ra(prefixes)} ${suffix}`;
    if (model === "the_descriptor_burg_suffix" && burgName) return `The ${ra(descriptors)} ${burgName} ${suffix}`;
    return "Unnamed route";
  }

  densifyLandRoutePoints(points: number[][], pack: PackedGraph = this.worldContext.pack): number[][] {
    return densifyLandRoutePoints(points, pack);
  }

  /**
   * Control points used for SVG/WebGL rendering. Land routes snap each cell to a
   * shared anchor and optionally densify peak-clipping hops; searoutes pass through.
   *
   * Renderers must pass the `pack` they were handed rather than letting this fall back to
   * the module singleton's world — the WebGL route adapter is given a `Readonly<WorldContext>`
   * and has to read cell geometry out of that one.
   */
  getRenderPoints(
    route: {
      group: string;
      points: number[][];
      riverRoadConvergence?: Route["riverRoadConvergence"];
      fixedSettlementApproach?: boolean;
      geometry?: Route["geometry"];
    },
    pack?: PackedGraph
  ): number[][] {
    const world = pack && pack !== this.worldContext.pack ? { ...this.worldContext, pack } : this.worldContext;
    return routeRenderPoints(world, route, mapSetting("distanceUnit"));
  }

  getPath(
    {
      group,
      points,
      registeredConnectionId,
      riverRoadConvergence,
      fixedSettlementApproach,
      geometry
    }: {
      group: string;
      points: number[][];
      registeredConnectionId?: number;
      riverRoadConvergence?: Route["riverRoadConvergence"];
      fixedSettlementApproach?: boolean;
      geometry?: Route["geometry"];
    },
    pack?: PackedGraph
  ): string {
    if (registeredConnectionId !== undefined) return "";
    // Water lanes laid on the drawn water (H4b) and bank-graph roads (H5) are drawn as stored: a
    // curve would leave the water, or cross a river off its bridge.
    if (riverRoadConvergence || fixedSettlementApproach || geometry === "waterMesh" || geometry === "bankGraph")
      return this.getRenderPoints({ group, points, riverRoadConvergence, fixedSettlementApproach, geometry }, pack)
        .map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`)
        .join("");
    const lineGen = line().curve(ROUTE_CURVES[group] ?? ROUTE_CURVES.default);
    const renderPoints = this.getRenderPoints({ group, points }, pack);
    const path = round(lineGen(renderPoints.map(p => [p[0], p[1]])) as string, 1);
    return path;
  }

  // An approximation that's a few percent too low
  getLength(routeId: number): number {
    const route = this.worldContext.pack.routes.find(r => r.i === routeId);
    if (!route?.points || route.points.length < 2) return 0;

    let length = 0;
    for (let i = 1; i < route.points.length; i++) {
      const [x1, y1] = route.points[i - 1];
      const [x2, y2] = route.points[i];
      length += Math.hypot(x2 - x1, y2 - y1);
    }
    return length;
  }
}

export const Routes = new RoutesModule();
