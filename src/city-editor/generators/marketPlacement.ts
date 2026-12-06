import { planAxes, planBox, planBoxCorners, rotationFromFacing } from "@/buildings/placementContract";
import { placementFootprint, placementPalette } from "@/buildings/placementModels";
import type { MarketSite } from "@/city-editor/types/contracts/market";
import type { CityDocument, CityElement, Point } from "@/city-editor/types/document";
import { aerialLandmarkFootprints } from "./aerialFootprints";
import { buildBlockFabric } from "./blockInfill";
import { buildCityBuildings } from "./buildingLots";
import { assignBuildingMassing } from "./buildingMassing";
import { orientedRectCorners, templeRectForElement } from "./civicPlacement";
import { FixedRoadReservation } from "./fixedRoadReservation";
import { polygonOverlaps } from "./fortifications";
import { commitPlacement } from "./freeform/commitPlacement";
import { nearestOnPolyline, pointInPolygon, polygonCentroid, segmentSegmentHit } from "./geom";
import { landmarkReservationHits } from "./landmarks";
import { longestFrame } from "./lotGeometry";
import { marketHarborReservations } from "./marketHarborReservations";
import { MoatReservation } from "./moats";
import { bounds, boundsOverlap, corridor, PlotIndex } from "./parcelGeometry";
import { townExtentMeters } from "./settlementExtent";
import { cityTerrain } from "./terrainElevation";
import { classifyTownWater } from "./townWater";
import { documentWaterTest } from "./waterGeometry";

const PRODUCE = "market-produce-stall";
const CLOTH = "market-goods-booth";
const PLAZA_GOODS = [PRODUCE, "market-bread-stall", "market-grain-table", PRODUCE, CLOTH, "market-bread-stall"];
const PORT_GOODS = ["market-fish-table", "market-fish-booth", "market-fish-table", "market-fish-table", PRODUCE, CLOTH];
const STALL_LIMIT = 6;
const AISLE_WIDTH = 4;
const PLOT_MARGIN = 1.2;
const EDGE_WALK = 2;

export type MarketPlacementReason =
  | "plaza"
  | "harbor"
  | "field"
  | "existing"
  | "space"
  | "freeform"
  | "locked"
  | "area"
  | "street"
  | "hall";
export interface MarketPlacementResult {
  document: CityDocument;
  placed: number;
  reason?: MarketPlacementReason;
}

export interface MarketArea {
  anchor: CityElement;
  boundary: Point[];
  setting: MarketSite["setting"];
  streetAccess?: Point[];
  harborFaceId?: string;
}

/** Shared BV placement and reservations for a confirmed market area. */
export function placeMarketInArea(
  document: CityDocument,
  area: MarketArea,
  fabric = buildBlockFabric(document)
): MarketPlacementResult {
  const fail = (reason: MarketPlacementReason): MarketPlacementResult => ({ document, placed: 0, reason });
  if (!document.terrain?.field) return fail("field");
  const { anchor: plaza, boundary } = area;
  const isPort = area.setting === "river-port" || area.setting === "sea-port";
  const accessPaths: Point[][] = [];
  const accessTargets: Point[] = [...(area.streetAccess ?? [])];
  const reservations: Point[][] = [];
  const solids: Point[][] = [];
  const reservationKeys = new Set<string>();
  const solidKeys = new Set<string>();
  const solidIndex = new PlotIndex<Point[]>();
  const index = new PlotIndex<Point[]>();
  const localBounds = bounds(boundary).map((value, i) => value + (i < 2 ? -12 : 12)) as ReturnType<typeof bounds>;
  const reserve = (polygon: Point[], solid = false) => {
    if (polygon.length < 3 || !boundsOverlap(localBounds, bounds(polygon))) return;
    const key = JSON.stringify(polygon);
    if (!reservationKeys.has(key)) {
      reservationKeys.add(key);
      reservations.push(polygon);
      index.add(polygon, bounds(polygon));
    }
    if (solid && !solidKeys.has(key)) {
      solidKeys.add(key);
      solids.push(polygon);
      solidIndex.add(polygon, bounds(polygon));
    }
  };
  const reserveLine = (line: Point[], width: number, solid = false) => {
    for (let i = 1; i < line.length; i++) reserve(corridor(line[i - 1], line[i], width, width / 2), solid);
  };
  const cargo = marketHarborReservations(document, fabric);
  for (const polygon of cargo.areas) reserve(polygon, true);
  const closedBoundary = [...boundary, boundary[0]];
  const access = (point: Point) => {
    if (area.streetAccess) return;
    if (nearestOnPolyline(point, closedBoundary).dist > 8 && !pointInPolygon(point, boundary)) return;
    if (!accessTargets.some(other => Math.hypot(other[0] - point[0], other[1] - point[1]) < 0.5))
      accessTargets.push(point);
  };
  for (const lot of assignBuildingMassing(document, [...fabric.buildings, ...buildCityBuildings(document)]))
    reserve(lot.polygon, true);
  for (const lane of fabric.lanes) {
    reserveLine(lane.points, lane.widthMeters + 1);
    for (let segment = 1; segment < lane.points.length; segment++) {
      const a = lane.points[segment - 1],
        b = lane.points[segment];
      for (let i = 0; i < boundary.length; i++) {
        const hit = segmentSegmentHit(a, b, boundary[i], boundary[(i + 1) % boundary.length]);
        if (hit) access([a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t]);
      }
    }
  }
  for (const faceId of plaza.faceIds) for (const point of fabric.entrances.get(faceId) ?? []) access(point);
  for (const group of document.featureGroups) {
    if (group.kind === "river") continue;
    for (const ref of group.segments) {
      const edge = document.mesh.edges[ref.edgeId];
      if (!edge) continue;
      const a = document.mesh.vertices[edge.a].point;
      const b = document.mesh.vertices[edge.b].point;
      reserveLine([a, b], group.style.widthMeters + 1, group.kind === "wall");
      if (group.kind !== "road") continue;
      for (let i = 0; i < boundary.length; i++) {
        const hit = segmentSegmentHit(a, b, boundary[i], boundary[(i + 1) % boundary.length]);
        if (hit) access([a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t]);
      }
    }
  }
  for (const way of document.terrain.ways ?? []) reserveLine(way.centerline, way.widthMeters + 1);
  for (const road of document.frameRoads ?? [])
    for (const piece of road.pieces) reserveLine(piece.points, AISLE_WIDTH + 2);
  // The plain legacy view has no aerial plan and draws a basin at each plaza anchor.
  const detailedView =
    document.populationPlan ||
    document.urbanMorphology ||
    document.buildingPattern === "medieval" ||
    document.fabric?.version === 5 ||
    document.gridKind === "evolution" ||
    ["circulade", "bram", "classic"].includes(document.layout ?? "") ||
    Object.values(document.mesh.faces).some(
      face => face.properties.water === "land" && face.properties.ward === "harbor"
    );
  const aerial = detailedView ? fabric.aerialLandmarks : undefined;
  if (aerial) {
    for (const polygon of aerialLandmarkFootprints(aerial)) reserve(polygon, true);
    for (const water of aerial.domesticWater) {
      reserve(water.footprint, true);
      reserveLine(water.access, AISLE_WIDTH);
      if (water.access.length) access(water.access.at(-1)!);
    }
  } else if (area.setting === "plaza" && plaza.point) {
    // Older layouts render a public basin at the plaza anchor.
    reserve(square(plaza.point, 4), true);
  }
  for (const item of document.elements) {
    if (!item.point || (item.id === plaza.id && item.kind !== "object")) continue;
    if (item.kind === "object" && item.objectType) {
      const footprint = placementFootprint(item.objectType, item.objectQuality);
      if (footprint) {
        const scale = item.objectScale ?? 1;
        reserve(
          planBoxCorners(
            planBox(
              item.point,
              { halfX: footprint.halfX * scale + 1, halfZ: footprint.halfZ * scale + 1 },
              item.rotation ?? 0
            )
          ),
          true
        );
        if (area.setting === "hall-front" && item.id === plaza.id) {
          const axes = planAxes(item.rotation ?? 0);
          const front: Point = [
            item.point[0] + axes.axisZ[0] * (footprint.halfZ + 4),
            item.point[1] + axes.axisZ[1] * (footprint.halfZ + 4)
          ];
          const frontage = [-1, 1].map(
            (side): Point => [
              front[0] + side * axes.axisX[0] * footprint.halfX,
              front[1] + side * axes.axisX[1] * footprint.halfX
            ]
          );
          reserveLine(frontage, 4);
        }
      }
    } else if (item.kind === "temple") {
      reserve(
        orientedRectCorners(
          templeRectForElement(
            item.point,
            item.sizeMeters,
            item.rotation,
            townExtentMeters(document.frame),
            item.templeType
          )
        ),
        true
      );
      const rect = templeRectForElement(
        item.point,
        item.sizeMeters,
        item.rotation,
        townExtentMeters(document.frame),
        item.templeType
      );
      access([
        item.point[0] - Math.cos(rect.rotation) * (rect.length / 2 + 3),
        item.point[1] - Math.sin(rect.rotation) * (rect.length / 2 + 3)
      ]);
    } else if (item.kind !== "plaza") {
      reserve(square(item.point, Math.max(4, (item.sizeMeters ?? 8) / 2)), true);
    }
  }
  for (const landmark of document.landmarks ?? []) {
    for (const part of landmark.site) reserve(part.outer, true);
    for (const path of landmark.accesses) reserveLine(path.points, Math.max(AISLE_WIDTH, path.widthMeters));
  }
  for (const cemetery of document.cemeteries ?? []) reserve(cemetery.boundary, true);
  for (const zone of document.freeform?.zones ?? []) reserve(zone.polygon, true);
  for (const market of document.markets ?? []) {
    reserve(market.boundary);
    for (const path of market.accessPaths) reserveLine(path, AISLE_WIDTH);
  }
  for (const part of classifyTownWater(document).parts) reserve(part.polygon, true);
  for (const feature of document.terrain.features) {
    if (feature.kind !== "riverCorridor") continue;
    for (let i = 1; i < feature.centerline.length; i++) {
      const width = Math.max(feature.widthsMeters[i - 1] ?? 0, feature.widthsMeters[i] ?? 0);
      reserveLine([feature.centerline[i - 1], feature.centerline[i]], width, true);
    }
  }
  const moats = new MoatReservation(document, 1);
  const terrain = cityTerrain(document);
  const isWet = documentWaterTest(document);
  const clearAccess = (line: Point[]) => {
    for (let i = 1; i < line.length; i++) {
      const strip = corridor(line[i - 1], line[i], AISLE_WIDTH);
      if (
        solidIndex.query(bounds(strip)).some(solid => polygonOverlaps(strip, solid)) ||
        moats.hitsPolygon(strip) ||
        isWet(strip)
      )
        return false;
      const a = line[i - 1],
        b = line[i];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const steps = Math.max(1, Math.ceil(length));
      let previous = terrain.heightAt(a);
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const height = terrain.heightAt([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        if (Math.abs(height - previous) > (length / steps) * 0.1 + 1e-5) return false;
        previous = height;
      }
    }
    return true;
  };
  const fixedRoads = new FixedRoadReservation(document);
  let current = document;
  const stallElementIds: string[] = [];
  const marketId = `${isPort ? "harbor" : area.setting === "plaza" ? "plaza" : "area"}-market:${plaza.id}`;
  const layout = layoutMarketStalls({
    boundary,
    port: isPort,
    accessTargets,
    solids,
    clearAccess,
    wet: isWet,
    reserved: plot => index.query(bounds(plot)).some(polygon => polygonOverlaps(plot, polygon)),
    reserveAccess: route => reserveLine(route, AISLE_WIDTH),
    plotFree: plot =>
      !fixedRoads.hitsPolygon(plot) && !moats.hitsPolygon(plot) && !landmarkReservationHits(document, plot),
    accept: stall => {
      const id = `${marketId}:stall-${stallElementIds.length + 1}`;
      if (document.elements.some(item => item.id === id)) return false;
      const result = commitPlacement(current, {
        id,
        modelId: stall.modelId,
        quality: "high",
        palette: placementPalette(stall.modelId, stall.palette),
        position: stall.position,
        facingDegrees: stall.facingDegrees,
        footprint: stall.footprint,
        marginMeters: PLOT_MARGIN
      });
      // A temporary market must not introduce a retaining wall or steep earthwork.
      if (!result.preview.ok || result.preview.edge.kind !== "slope" || result.preview.edge.runMeters > 0.5)
        return false;
      current = area.harborFaceId
        ? {
            ...result.document,
            elements: result.document.elements.map(item =>
              item.id === id ? { ...item, harborFaceId: area.harborFaceId } : item
            )
          }
        : result.document;
      stallElementIds.push(id);
      return true;
    }
  });
  if (!layout) return fail("space");
  accessPaths.push(...layout.accessPaths);
  if (!stallElementIds.length) return fail("space");
  const market: MarketSite = {
    version: 1,
    id: marketId,
    setting: area.setting,
    ...(["plaza", "river-port", "sea-port", "hall-front"].includes(area.setting) ? { anchorElementId: plaza.id } : {}),
    boundary,
    accessPaths,
    reservedAreas: reservations,
    stallElementIds,
    ...(cargo.cargoAccessPaths.length
      ? { cargoAccessPaths: cargo.cargoAccessPaths.filter(path => boundsOverlap(localBounds, bounds(path))) }
      : {})
  };
  return { document: { ...current, markets: [...(document.markets ?? []), market] }, placed: stallElementIds.length };
}

function square(point: Point, half: number): Point[] {
  return [
    [point[0] - half, point[1] - half],
    [point[0] + half, point[1] - half],
    [point[0] + half, point[1] + half],
    [point[0] - half, point[1] + half]
  ];
}

export interface MarketStall {
  modelId: string;
  position: Point;
  facingDegrees: number;
  palette: "woad" | "madder" | "ochre";
  footprint: NonNullable<ReturnType<typeof placementFootprint>>;
  /** The stall's plot: its footprint with the plot margin. */
  plot: Point[];
}

/**
 * The mesh editor's market layout in a convex area with no town mesh (shared with meshless markets, P6b): a hub
 * near the middle, aisles from every street entrance and from the long and short axes' edges to it, and up to six
 * stalls in two rows along the long sides, the nearest the middle first. `accept` takes or refuses each stall.
 */
export function layoutMarketStalls(input: {
  boundary: Point[];
  port: boolean;
  accessTargets: Point[];
  /** Solid obstacles the aisles walk round. */
  solids: Point[][];
  clearAccess: (line: Point[]) => boolean;
  wet: (polygon: Point[]) => boolean;
  /** A plot overlapping reserved ground (aisles included as they are laid). */
  reserved: (plot: Point[]) => boolean;
  reserveAccess: (route: Point[]) => void;
  plotFree?: (plot: Point[]) => boolean;
  accept: (stall: MarketStall) => boolean;
  /** Hears why no layout was made: no free hub, an aisle with no way, or no stall. */
  why?: (reason: string) => void;
}): { hub: Point; accessPaths: Point[][]; stalls: MarketStall[] } | null {
  const { boundary } = input;
  const center = polygonCentroid(boundary);
  const u = longestFrame(boundary).axis;
  const v: Point = [-u[1], u[0]];
  const project = (point: Point, axis: Point) => (point[0] - center[0]) * axis[0] + (point[1] - center[1]) * axis[1];
  const range = (axis: Point) => {
    const values = boundary.map(point => project(point, axis));
    return [Math.min(...values), Math.max(...values)];
  };
  const [u0, u1] = range(u);
  const [v0, v1] = range(v);
  const at = (x: number, y: number): Point => [center[0] + u[0] * x + v[0] * y, center[1] + u[1] * x + v[1] * y];
  const overlapsSolid = (polygon: Point[]) => input.solids.some(solid => polygonOverlaps(polygon, solid));
  const hub = [0, 4, -4, 8, -8]
    .flatMap(x => [0, 4, -4, 8, -8].map(y => at(x, y)))
    .sort((a, b) => Math.hypot(a[0] - center[0], a[1] - center[1]) - Math.hypot(b[0] - center[0], b[1] - center[1]))
    .find(
      point =>
        square(point, 2.1).every(p => pointInPolygon(p, boundary)) &&
        !overlapsSolid(square(point, 2.1)) &&
        !input.wet(square(point, 2.1))
    );
  if (!hub || input.accessTargets.length > 128) {
    input.why?.(hub ? "too-many-entrances" : "no-hub");
    return null;
  }
  const footprint = placementFootprint(PRODUCE, "high")!;
  const halfU = footprint.halfX + PLOT_MARGIN;
  const halfV = footprint.halfZ + PLOT_MARGIN;
  // A small square (the smallest plaza tier, 18 m across) has no room for a row of stalls on each side of an aisle
  // across its middle: it keeps the aisles of its streets alone and takes the few stalls that fit between them, their
  // backs to its edge (the user's decision 2026-12-05).
  const small = v1 - v0 < 2 * (EDGE_WALK + 2 * halfV + AISLE_WIDTH / 2);
  // Its stalls stand back to its edge, the walk in front of them.
  const edgeWalk = small ? 0.1 : EDGE_WALK;
  const edgeTargets: Point[] = [];
  for (const [a, b] of small
    ? []
    : [
        [at(u0 - 1, 0), at(u1 + 1, 0)],
        [at(0, v0 - 1), at(0, v1 + 1)]
      ]) {
    for (let i = 0; i < boundary.length; i++) {
      const hit = segmentSegmentHit(a, b, boundary[i], boundary[(i + 1) % boundary.length]);
      if (hit) edgeTargets.push([a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t]);
    }
  }
  const accessPaths: Point[][] = [];
  for (const target of [...edgeTargets, ...input.accessTargets]) {
    if (Math.hypot(target[0] - hub[0], target[1] - hub[1]) < 0.1) continue;
    const route = accessRoute(target, hub, boundary, input.solids, input.clearAccess);
    if (!route) {
      input.why?.("aisle-blocked");
      return null;
    }
    accessPaths.push(route);
    input.reserveAccess(route);
  }
  const step = halfU * 2 + 0.2;
  const columns = Math.min(32, Math.ceil((u1 - u0) / step));
  // A small square's stalls slide along its sides to the gaps its street aisles leave, half a metre at a time. One
  // with no room for an aisle before a stall holds none.
  const offsets = small
    ? v1 - v0 < 2 * halfV + AISLE_WIDTH
      ? []
      : Array.from({ length: Math.max(0, Math.floor((u1 - u0 - 2 * halfU) / 0.5)) + 1 }, (_, i) => u0 + halfU + i * 0.5)
          .filter(x => x <= u1 - halfU)
          .sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
    : Array.from({ length: columns * 2 + 1 }, (_, i) => (i - columns) * step).sort(
        (a, b) => Math.abs(a) - Math.abs(b) || a - b
      );
  // A small square too narrow for an aisle between two rows takes a row on one side.
  const sides = small && v1 - v0 < 4 * halfV + AISLE_WIDTH ? [-1] : [-1, 1];
  const stalls: MarketStall[] = [];
  for (const x of offsets) {
    for (const side of sides) {
      if (stalls.length >= STALL_LIMIT) break;
      const y = side < 0 ? v0 + halfV + edgeWalk : v1 - halfV - edgeWalk;
      const facing = (Math.atan2(-side * v[0], -side * v[1]) * 180) / Math.PI;
      const position = at(x, y);
      const modelId = (input.port ? PORT_GOODS : PLAZA_GOODS)[stalls.length];
      const modelFootprint = placementFootprint(modelId, "high")!;
      const plot = planBoxCorners(
        planBox(
          position,
          { halfX: modelFootprint.halfX + PLOT_MARGIN, halfZ: modelFootprint.halfZ + PLOT_MARGIN },
          rotationFromFacing("+z", facing)
        )
      );
      if (!plot.every(point => pointInPolygon(point, boundary))) continue;
      if (small && stalls.some(other => polygonOverlaps(plot, other.plot))) continue;
      if (input.reserved(plot)) continue;
      if (input.plotFree && !input.plotFree(plot)) continue;
      const stall: MarketStall = {
        modelId,
        position,
        facingDegrees: (facing + 360) % 360,
        palette: input.port ? "woad" : stalls.length % 2 ? "madder" : "ochre",
        footprint: modelFootprint,
        plot
      };
      if (input.accept(stall)) stalls.push(stall);
    }
    if (stalls.length >= STALL_LIMIT) break;
  }
  if (!stalls.length) input.why?.("no-stall");
  return stalls.length ? { hub, accessPaths, stalls } : null;
}

/** Shortest visibility route around conservative obstacle boxes. Never cuts through a well. */
function accessRoute(
  start: Point,
  end: Point,
  boundary: Point[],
  solids: Point[][],
  clear: (line: Point[]) => boolean
): Point[] | null {
  if (clear([start, end])) return [start, end];
  const nodes: Point[] = [start, end];
  for (const solid of solids) {
    const [x0, y0, x1, y1] = bounds(solid);
    for (const point of [
      [x0 - 2.2, y0 - 2.2],
      [x0 - 2.2, y1 + 2.2],
      [x1 + 2.2, y0 - 2.2],
      [x1 + 2.2, y1 + 2.2]
    ] as Point[]) {
      if (pointInPolygon(point, boundary)) nodes.push(point);
    }
  }
  if (nodes.length > 256) return null;
  const costs = nodes.map(() => Infinity);
  const previous = nodes.map(() => -1);
  const done = new Set<number>();
  costs[0] = 0;
  while (true) {
    let best = -1;
    for (let i = 0; i < nodes.length; i++) if (!done.has(i) && (best < 0 || costs[i] < costs[best])) best = i;
    if (best < 0 || !Number.isFinite(costs[best])) return null;
    if (best === 1) {
      const route = [nodes[1]];
      for (let i = previous[1]; i >= 0; i = previous[i]) route.push(nodes[i]);
      return route.reverse();
    }
    done.add(best);
    for (let i = 0; i < nodes.length; i++) {
      if (done.has(i)) continue;
      const cost = costs[best] + Math.hypot(nodes[i][0] - nodes[best][0], nodes[i][1] - nodes[best][1]);
      if (cost >= costs[i] || !clear([nodes[best], nodes[i]])) continue;
      costs[i] = cost;
      previous[i] = best;
    }
  }
}
