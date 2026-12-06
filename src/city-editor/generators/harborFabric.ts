import { harborCraneFoundationFootprint } from "@/buildings/medieval/harborCraneDimensions";
import type { HarborCargoPile, HarborCrane } from "@/city-editor/types/contracts/harborFabric";
import type { OpenSpace } from "@/city-editor/types/contracts/parcelTypes";
import type { CityDocument, HarborPreset, Id, Point } from "@/city-editor/types/document";
import { cellRelief } from "./cellRelief";
import { ferryLandingReserves } from "./ferryLanding";
import {
  nearestOnPolyline,
  pointInPolygon,
  polygonCentroid,
  segmentInteriorInPolygon,
  segmentSegmentHit
} from "./geom";
import { economyOnDocument } from "./guildFacilities";
import { type CargoQuay, cargoQuayReservation, HARBOR_CRANE_PROFILES, polygonsOverlap } from "./harborCargo";
import { harborRootIsDry } from "./harborLand";
import { type HarborWaterField, harborWaterField, seaBerthIsNavigable } from "./harborNavigation";
import { convexInfillParts } from "./lotGeometry";
import { facePoints } from "./mesh";
import { corridor, distance, intersectConvex, plotArea, subtractConvex } from "./parcelGeometry";
import type { ParcelFrontage } from "./parcelTypes";
import { riverPortShore, seaPortShore } from "./riverPortShore";
import { flatSeaDropMeters, waterPolygons } from "./waterGeometry";

export type { HarborCargoPile, HarborCrane } from "@/city-editor/types/contracts/harborFabric";

/**
 * Cargo the port's warehouses cannot hold lies stacked on the loading yards (§4.4, §6.2 of
 * port-freight-queue-and-warehouses.md): one pile of barrels, bales or crates two high on some
 * 4 × 3 m holds about 6 t, some 40 slots. The piles drawn stop at a dozen, the yards' share.
 */
const OVERFLOW_PILE_SLOTS = 40;
const MAX_OVERFLOW_PILES = 12;
/** A quay's cart path runs to a street this far away at most: a town set back from its shore (a straight coast,
 * docs/plan/ce-outskirts-workshop-sizes.md §8.17) still has its streets a little over 100 m from the water. */
const QUAY_STREET_REACH_METERS = 150;
const OVERFLOW_PILE_KINDS = ["bales", "barrels", "crates"] as const;
const OVERFLOW_PILE_STEP = 4.5;

export interface HarborPier {
  id: Id;
  landFaceId?: Id;
  waterFaceId: Id;
  /** Ribbon rivers have no water mesh face. */
  riverId?: Id;
  depth: number;
  polygon: Point[];
  start?: Point;
  end?: Point;
  width?: number;
  reach?: number;
}

export interface HarborPlan {
  spaces: OpenSpace[];
  frontages: ParcelFrontage[];
  piers: HarborPier[];
  cranes: HarborCrane[];
  cargoQuays?: CargoQuay[];
  cargoPiles: HarborCargoPile[];
  /** Distinct shared spaces; private warehouse yards are measured separately. */
  sharedArea: number;
}
export interface HarborShore {
  riverId?: Id;
  id: Id;
  landId: Id;
  waterId: Id;
  a: Point;
  b: Point;
  inward: Point;
  length: number;
  depth: number;
  water: Point[];
}

/**
 * The cell-free inputs of the harbour planner: the shores it berths on, the land each shore belongs to and the
 * site's tests. The mesh editor builds them from its cells (`planHarbor`); meshless from its polygons.
 */
export interface HarborSite {
  shores: HarborShore[];
  /** Quay strips laid before the berths (a river port's whole bank). */
  bankSpaces: { shore: HarborShore; polygon: Point[] }[];
  streets: ParcelFrontage[];
  throughStreets: ParcelFrontage[];
  /** Convex obstacles no harbour space may cover. */
  barriers: Point[][];
  /** Convex land a quay strip is cut round, not given up for (the streets that come down to the shore); a cart path
   * may still end on it. */
  keepOff?: Point[][];
  isFree: (polygon: Point[]) => boolean;
  /** The cart path from a quay to a street; `isFree` of its corridor when absent. */
  pathIsFree?: (from: Point, to: Point) => boolean;
  period: string;
  extentMeters: number;
  /** The land a shore belongs to; harbour spaces stay inside it. */
  landPolygon: (landId: Id) => Point[] | undefined;
  /** A berth root on its owning land and out of the water. */
  rootIsDry: (landId: Id, root: Point) => boolean;
  /** Land a cart path from the quay to a street may cross. */
  connectable: (p: Point) => boolean;
  preset: (landId: Id) => HarborPreset;
  /** Flat ground for crane cargo quays; asked only when a crane is planned. */
  flatSite: () => boolean;
  waterBelowQuay: number;
  /** The water of a shore takes sea-going cargo ships at a crane. */
  cargoWater: (shore: HarborShore) => boolean;
  waterField: () => HarborWaterField;
  warehouse?: { queuedSlots: number; capacitySlots: number };
  /** Quays that touch form one quayside, which serves as a street: one cart path, the shortest, links all of it,
   * and a quay with no path of its own is kept when its quayside has one. Each landId must belong to one shore. */
  sharedQuayAccess?: boolean;
}

/** Gap under which two quays' spaces count as one quayside. */
const QUAYSIDE_GAP_METERS = 1;

/** The smallest distance between two polygons' outlines, 0 when one holds a vertex of the other. */
function polygonGap(a: Point[], b: Point[]): number {
  if (a.some(p => pointInPolygon(p, b)) || b.some(p => pointInPolygon(p, a))) return 0;
  const ringOf = (r: Point[]) => [...r, r[0]];
  return Math.min(
    ...a.map(p => nearestOnPolyline(p, ringOf(b)).dist),
    ...b.map(p => nearestOnPolyline(p, ringOf(a)).dist)
  );
}

/** One plan supplies both cargo access and the visible piers. Inland river ports
 * require an explicit harbor element; a river alone is not navigation evidence. */
export function planHarbor(
  document: CityDocument,
  streets: ParcelFrontage[],
  barriers: Point[][],
  isFree: (polygon: Point[]) => boolean = () => true,
  throughStreets: ParcelFrontage[] = streets
): HarborPlan {
  // A port with a merchants' compound, a storehouse or docks has the wide quays of a warehouse port
  // unless the district chose otherwise (port-freight-queue-and-warehouses.md §6.2).
  const portLayout = economyOnDocument(document)?.portWarehouse?.layout;
  const defaultPreset: HarborPreset =
    portLayout === "compound" || portLayout === "stateStore" || portLayout === "dock" ? "warehouse" : "dense";
  const shores: HarborShore[] = [];
  barriers = [...barriers, ...waterPolygons(document).flatMap(convexInfillParts), ...ferryLandingReserves(document)];
  const land = Object.values(document.mesh.faces)
    .filter(
      f =>
        f.properties.water === "land" &&
        f.properties.buildable &&
        !["park", "farm", "cemetery", "empty", "castle"].includes(f.properties.ward ?? "empty")
    )
    .map(f => ({ id: f.id, polygon: facePoints(document.mesh, f) }));
  const reserved = new Set(
    document.elements.filter(e => e.kind !== "harbor" && e.kind !== "tree").flatMap(e => e.faceIds)
  );
  const walls = new Set(
    document.featureGroups
      .filter(g => g.kind === "wall")
      .flatMap(g => (g.kind !== "river" ? g.segments.map(s => s.edgeId) : []))
  );
  for (const edge of Object.values(document.mesh.edges)) {
    const left = document.mesh.faces[edge.leftFace ?? ""],
      right = document.mesh.faces[edge.rightFace ?? ""];
    if (!left || !right) continue;
    const harbor = left.properties.ward === "harbor" && left.properties.water === "land" ? left : right;
    const water = harbor === left ? right : left;
    if (
      harbor.properties.ward !== "harbor" ||
      harbor.properties.water !== "land" ||
      !harbor.properties.buildable ||
      water.properties.water !== "sea" ||
      walls.has(edge.id)
    )
      continue;
    const physical = riverPortShore(document, harbor.id);
    if (physical) {
      if (!shores.some(s => s.landId === harbor.id))
        shores.push({
          id: `bank:${harbor.id}`,
          landId: harbor.id,
          waterId: water.id,
          ...physical,
          depth: water.properties.depth ?? 3
        });
      continue;
    }
    const a = document.mesh.vertices[edge.a].point,
      b = document.mesh.vertices[edge.b].point;
    const length = distance(a, b);
    if (length < 10) continue;
    const center = polygonCentroid(facePoints(document.mesh, harbor));
    let inward: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    if ((center[0] - a[0]) * inward[0] + (center[1] - a[1]) * inward[1] < 0) inward = [-inward[0], -inward[1]];
    const root: Point = [(a[0] + b[0]) / 2 + inward[0] * 1.2, (a[1] + b[1]) / 2 + inward[1] * 1.2];
    if (!harborRootIsDry(document, harbor.id, root)) {
      // The mesh edge lies offshore of the imported coastline: berth on the real coast instead.
      const coast = seaPortShore(document, harbor.id);
      if (coast && !shores.some(s => s.landId === harbor.id))
        shores.push({
          id: `coast:${harbor.id}`,
          landId: harbor.id,
          waterId: water.id,
          ...coast,
          depth: water.properties.depth ?? 3
        });
      continue;
    }
    shores.push({
      id: edge.id,
      landId: harbor.id,
      waterId: water.id,
      a,
      b,
      inward,
      length,
      depth: water.properties.depth ?? 3,
      water: facePoints(document.mesh, water)
    });
  }
  // Partially wet cells need not share a mesh edge with a water cell.
  for (const face of Object.values(document.mesh.faces)) {
    if (shores.some(s => s.landId === face.id)) continue;
    const physical = riverPortShore(document, face.id);
    if (!physical || !face.properties.buildable) continue;
    shores.push({ ...physical, id: `bank:${face.id}`, landId: face.id, waterId: "", depth: 1 });
  }
  // Explicit river harbour: bank work strips and short piers. A river alone
  // does not establish a navigable port or a sea berth.
  for (const element of document.elements.filter(e => e.kind === "harbor")) {
    for (const faceId of element.faceIds) {
      const face = document.mesh.faces[faceId];
      if (
        face?.properties.ward !== "harbor" ||
        face.properties.water !== "land" ||
        !face.properties.buildable ||
        shores.some(s => s.landId === faceId)
      )
        continue;
      const polygon = facePoints(document.mesh, face);
      const center = polygonCentroid(polygon);
      for (const river of document.featureGroups.filter(g => g.kind === "river"))
        for (let i = 1; i < river.vertices.length; i++) {
          const a = document.mesh.vertices[river.vertices[i - 1]].point,
            b = document.mesh.vertices[river.vertices[i]].point;
          const len = distance(a, b);
          if (len < 10 || nearestOnPolyline(center, [a, b]).dist > Math.max(30, river.style.widthMeters + 15)) continue;
          let inward: Point = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
          if ((center[0] - a[0]) * inward[0] + (center[1] - a[1]) * inward[1] < 0) inward = [-inward[0], -inward[1]];
          const shift = river.style.widthMeters / 2;
          const start: Point = [a[0] + inward[0] * shift, a[1] + inward[1] * shift];
          const end: Point = [b[0] + inward[0] * shift, b[1] + inward[1] * shift];
          if (nearestOnPolyline(center, [start, end]).dist > 30) continue;
          shores.push({
            id: `${river.id}:${i}:${faceId}`,
            landId: faceId,
            waterId: "",
            riverId: river.id,
            a: start,
            b: end,
            inward,
            length: len,
            // The explicit river harbour supplies navigation evidence. Keep
            // the deck within one quarter of the channel, leaving a fairway.
            depth: 1,
            water: corridor(a, b, river.style.widthMeters)
          });
        }
    }
  }
  const bankSpaces: HarborSite["bankSpaces"] = [];
  // Reserve the whole physical bank inside each harbour cell, rather than
  // only the single segment selected for its berth.
  if (document.waterAccess?.port.river)
    for (const face of Object.values(document.mesh.faces)) {
      if (face.properties.ward !== "harbor" || face.properties.water !== "land" || !face.properties.buildable) continue;
      for (const area of document.waterAreas ?? []) {
        if (area.kind !== "river") continue;
        for (let i = 0; i < area.polygon.length; i++) {
          const a = area.polygon[i],
            b = area.polygon[(i + 1) % area.polygon.length];
          const length = distance(a, b);
          if (length < 1) continue;
          let inward: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
          const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          if (pointInPolygon([mid[0] + inward[0], mid[1] + inward[1]], area.polygon)) inward = [-inward[0], -inward[1]];
          const shift = (p: Point): Point => [p[0] + inward[0] * 6, p[1] + inward[1] * 6];
          bankSpaces.push({
            shore: {
              id: `bank:${face.id}:${i}`,
              landId: face.id,
              waterId: "",
              a,
              b,
              inward,
              length,
              depth: 1,
              water: area.polygon
            },
            polygon: corridor(shift(a), shift(b), 12)
          });
        }
      }
    }
  const params = (landId: Id) => document.fabric?.districts.find(d => d.faceIds.includes(landId))?.parameters;
  let field: HarborWaterField | undefined;
  const warehouse = economyOnDocument(document)?.portWarehouse;
  return planHarborOnShores({
    shores,
    bankSpaces,
    streets,
    throughStreets,
    barriers,
    isFree,
    period: document.historicalPeriod ?? "ageOfExploration",
    extentMeters: document.frame.extentMeters,
    landPolygon: id => (document.mesh.faces[id] ? facePoints(document.mesh, document.mesh.faces[id]) : undefined),
    rootIsDry: (id, root) => harborRootIsDry(document, id, root),
    connectable: p => land.some(f => !reserved.has(f.id) && pointInPolygon(p, f.polygon)),
    preset: id => params(id)?.harborPreset ?? defaultPreset,
    flatSite: () => !document.terrain && !cellRelief(document).relief,
    waterBelowQuay: flatSeaDropMeters(document),
    cargoWater: shore =>
      !document.waterAccess ||
      (!!document.waterAccess.port?.sea && !!document.coastalOceanFaceIds?.includes(shore.waterId)),
    waterField: () => (field ??= harborWaterField(document)),
    ...(warehouse ? { warehouse } : {})
  });
}

/** The harbour planner on cell-free inputs: quays, yards, cranes, cargo quays, cargo piles and piers. */
export function planHarborOnShores(site: HarborSite): HarborPlan {
  const { shores, streets, throughStreets, barriers, isFree } = site;
  const plan: HarborPlan = {
    spaces: [],
    frontages: [],
    piers: [],
    cranes: [],
    cargoQuays: [],
    cargoPiles: [],
    sharedArea: 0
  };
  const addSpace = (shore: HarborShore, poly: Point[], kind: OpenSpace["kind"]) => {
    const land = site.landPolygon(shore.landId),
      added: Point[][] = [];
    if (!land || poly.length < 3) return added;
    for (const part of convexInfillParts(land)) {
      let pieces = [intersectConvex(poly, part)].filter(p => p.length >= 3 && plotArea(p) >= 4);
      for (const obstacle of [
        ...barriers,
        ...(kind === "quay" ? (site.keepOff ?? []) : []),
        ...plan.spaces.map(s => s.polygon)
      ])
        pieces = pieces.flatMap(p => subtractConvex(p, obstacle, 4));
      for (const polygon of pieces) {
        if (!isFree(polygon)) continue;
        added.push(polygon);
        plan.spaces.push({
          id: `harbor:${shore.id}:${kind}:${plan.spaces.length}`,
          faceId: shore.landId,
          kind,
          polygon,
          access: "shared"
        });
      }
    }
    return added;
  };
  for (const { shore, polygon } of site.bankSpaces) addSpace(shore, polygon, "quay");
  const berthByWater = new Map<Id, HarborShore>();
  const berthCandidates = new Map<Id, HarborShore[]>();
  const usableShores: { shore: HarborShore; midpoint: Point; stripWidth: number; qA: Point; qB: Point }[] = [];
  // With a shared quay access: each usable shore's strip frontage and its own cart path, if it found one.
  const quaysides = new Map<Id, { strip: ParcelFrontage; path?: ParcelFrontage }>();
  const period = site.period;
  const isExplorationOrLater = [
    "ageOfExploration",
    "maritimeEra",
    "preIndustrialEra",
    "steamEra",
    "industrialChemistryEra",
    "petroleumEra",
    "rocketryEra"
  ].includes(period);
  const isAncient = period === "classicalAntiquity";

  for (const shore of shores) {
    const root: Point = [
      (shore.a[0] + shore.b[0]) / 2 + shore.inward[0] * 1.2,
      (shore.a[1] + shore.b[1]) / 2 + shore.inward[1] * 1.2
    ];
    if (!site.rootIsDry(shore.landId, root)) continue;
    if (
      (shore.waterId || shore.riverId) &&
      (shore.depth >= 3 || !!shore.riverId) &&
      shore.length > (berthByWater.get(shore.waterId || shore.id)?.length ?? 0)
    )
      berthByWater.set(shore.waterId || shore.id, shore);
    if ((shore.waterId || shore.riverId) && (shore.depth >= 3 || !!shore.riverId)) {
      const key = shore.waterId || shore.id;
      berthCandidates.set(key, [...(berthCandidates.get(key) ?? []), shore]);
    }

    const preset = site.preset(shore.landId);
    const stripWidth =
      preset === "small"
        ? 4
        : isExplorationOrLater
          ? preset === "warehouse"
            ? 14
            : 12
          : preset === "warehouse"
            ? 8
            : 6;
    const shift = (p: Point, d: number): Point => [p[0] + shore.inward[0] * d, p[1] + shore.inward[1] * d];
    let qA = shift(shore.a, stripWidth / 2),
      qB = shift(shore.b, stripWidth / 2);
    const strip = addSpace(shore, corridor(qA, qB, stripWidth), "quay");
    let midpoint: Point = [(qA[0] + qB[0]) / 2, (qA[1] + qB[1]) / 2];
    // A street coming down to the shore cuts the strip: the quay is the longest piece beside it, and its cart path
    // starts from that piece's middle. A river's bank quay can already hold the strip (the strip is then empty): its
    // pieces on this shore's land are the quay, cut by the street or by the land's own convex parts.
    const pieces = strip.length
      ? strip
      : plan.spaces.filter(s => s.kind === "quay" && s.faceId === shore.landId).map(s => s.polygon);
    if (pieces.length && !pieces.some(p => pointInPolygon(midpoint, p))) {
      const along = (p: Point) =>
          ((p[0] - qA[0]) * (qB[0] - qA[0]) + (p[1] - qA[1]) * (qB[1] - qA[1])) /
          Math.max(1e-9, (qB[0] - qA[0]) ** 2 + (qB[1] - qA[1]) ** 2),
        spans = pieces.map(p => {
          const t = p.map(along);
          return [Math.max(0, Math.min(...t)), Math.min(1, Math.max(...t))] as const;
        }),
        [t0, t1] = spans.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a)),
        at = (t: number): Point => [qA[0] + (qB[0] - qA[0]) * t, qA[1] + (qB[1] - qA[1]) * t];
      [qA, qB] = [at(t0), at(t1)];
      midpoint = at((t0 + t1) / 2);
    }
    const candidates = streets
      .map(s => ({ street: s, hit: nearestOnPolyline(midpoint, [s.a, s.b]) }))
      .filter(c => c.hit.dist < QUAY_STREET_REACH_METERS && c.hit.dist >= 1)
      .sort((a, b) => a.hit.dist - b.hit.dist);
    const connection = candidates.find(({ hit }) => {
      const path = corridor(midpoint, hit.point, 3, 0);
      if (!(site.pathIsFree ? site.pathIsFree(midpoint, hit.point) : isFree(path))) return false;
      if (barriers.some(b => plotArea(intersectConvex(path, b)) > 0.01)) return false;
      const steps = Math.max(2, Math.ceil(hit.dist / 1.5));
      const normal: Point = [-(hit.point[1] - midpoint[1]) / hit.dist, (hit.point[0] - midpoint[0]) / hit.dist];
      return Array.from({ length: steps + 1 }, (_, i) => i / steps).every(t => {
        const p: Point = [
          midpoint[0] + (hit.point[0] - midpoint[0]) * t,
          midpoint[1] + (hit.point[1] - midpoint[1]) * t
        ];
        return [-1.5, 0, 1.5].every(offset => {
          const edge: Point = [p[0] + normal[0] * offset, p[1] + normal[1] * offset];
          return site.connectable(edge);
        });
      });
    });
    if (!connection && !site.sharedQuayAccess) continue;
    const usableStrip =
      Math.hypot(qB[0] - qA[0], qB[1] - qA[1]) >= 4 &&
      plan.spaces.some(s => s.kind === "quay" && s.faceId === shore.landId && pointInPolygon(midpoint, s.polygon));
    if (!usableStrip) continue;
    const quay: ParcelFrontage = { a: qA, b: qB, widthMeters: stripWidth, cargo: true },
      path: ParcelFrontage | undefined = connection && {
        a: midpoint,
        b: connection.hit.point,
        widthMeters: 3,
        cargo: true
      };
    plan.frontages.push(quay);
    if (site.sharedQuayAccess) quaysides.set(shore.id, { strip: quay, ...(path ? { path } : {}) });
    else if (path) plan.frontages.push(path);
    // Larger hubs get local aprons; a small port still keeps its strip and path.
    const minYardLength = isExplorationOrLater ? 16 : 24;
    const yardWidth = isExplorationOrLater ? (preset === "warehouse" ? 18 : 14) : preset === "warehouse" ? 14 : 10;
    if (preset !== "small" && shore.length >= minYardLength) {
      const center = shift(midpoint, stripWidth / 2 + yardWidth / 2);
      const tangent: Point = [(shore.b[0] - shore.a[0]) / shore.length, (shore.b[1] - shore.a[1]) / shore.length];
      const half = Math.min(16, shore.length / (isExplorationOrLater ? 3 : 4));
      addSpace(
        shore,
        corridor(
          [center[0] - tangent[0] * half, center[1] - tangent[1] * half],
          [center[0] + tangent[0] * half, center[1] + tangent[1] * half],
          yardWidth
        ),
        "loading-yard"
      );
    }
    usableShores.push({ shore, midpoint, stripWidth, qA, qB });
  }

  if (site.sharedQuayAccess) linkQuaysides(plan, usableShores, quaysides);

  // Select primary berths for cranes (1 or 2 cranes max per harbor, prioritized by berth quality)
  // Cranes and dedicated loading yards are for trading/commercial ports, not small fishing landings.
  const candidateShores = usableShores
    .filter(u => {
      return site.preset(u.shore.landId) !== "small";
    })
    .map(u => {
      const isPrimaryBerth = Array.from(berthByWater.values()).some(b => b.id === u.shore.id);
      const score = (isPrimaryBerth ? 100 : 0) + u.shore.length * 2 + u.shore.depth * 5;
      return { ...u, score };
    })
    .sort((a, b) => b.score - a.score);

  // Fit a round footprint within the shore cell's reserved apron, leaving roads and the cross-quay
  // cart approach unobstructed.
  const apronFits = (faceId: Id, point: Point, radius: number): boolean => {
    const footprint: Point[] = Array.from({ length: 16 }, (_, i) => {
      const angle = (i * Math.PI) / 8;
      return [point[0] + Math.cos(angle) * radius, point[1] + Math.sin(angle) * radius];
    });
    const area = plotArea(footprint);
    const covered = plan.spaces
      .filter(s => s.faceId === faceId)
      .reduce((sum, s) => sum + plotArea(intersectConvex(footprint, s.polygon)), 0);
    return (
      covered >= area - 0.01 &&
      isFree(footprint) &&
      [...throughStreets, ...plan.frontages.filter(f => f.widthMeters === 3)].every(
        f => nearestOnPolyline(point, [f.a, f.b]).dist >= radius + f.widthMeters / 2 + 0.8
      ) &&
      plan.cranes.every(c => distance(point, c.point) >= radius + c.radiusMeters + 1)
    );
  };
  const clearOfPiles = (point: Point, radius: number): boolean =>
    plan.cranes.every(c => distance(point, c.point) > c.armLengthMeters + radius) &&
    plan.cargoPiles.every(
      other => distance(point, other.point) >= radius + Math.hypot(other.widthMeters, other.heightMeters) / 2 + 0.5
    );

  const maxCranes = candidateShores.length >= 4 ? 2 : candidateShores.length > 0 ? 1 : 0;
  const flatCargoSite = candidateShores.length > 0 && site.flatSite();
  const waterBelowQuay = site.waterBelowQuay;
  // Limit successful installations, not attempted shores: a constrained primary berth
  // must not prevent equipment on another safely accessible quay.
  for (const { shore, midpoint, stripWidth } of candidateShores) {
    if (plan.cranes.length >= maxCranes) break;
    if (site.preset(shore.landId) === "small") continue;

    const spaceCount = plan.spaces.length;
    const shift = (p: Point, d: number): Point => [p[0] + shore.inward[0] * d, p[1] + shore.inward[1] * d];
    // Ensure there is a dedicated loading yard behind the crane for staging cargo and unloading
    const hasYard = plan.spaces.some(s => s.kind === "loading-yard" && s.faceId === shore.landId);
    if (!hasYard) {
      const yardWidth = isExplorationOrLater ? 16 : 12;
      const center = shift(midpoint, stripWidth / 2 + yardWidth / 2);
      const tangent: Point = [(shore.b[0] - shore.a[0]) / shore.length, (shore.b[1] - shore.a[1]) / shore.length];
      const half = Math.min(16, Math.max(8, shore.length / 2.5));
      addSpace(
        shore,
        corridor(
          [center[0] - tangent[0] * half, center[1] - tangent[1] * half],
          [center[0] + tangent[0] * half, center[1] + tangent[1] * half],
          yardWidth
        ),
        "loading-yard"
      );
    }

    const craneKind: HarborCrane["kind"] = isExplorationOrLater
      ? "treadwheel"
      : isAncient
        ? "romanMagnaRota"
        : period === "lateMedieval" || period === "highMedieval"
          ? "treadwheel"
          : "derrick";
    const profile = craneKind === "romanMagnaRota" ? undefined : HARBOR_CRANE_PROFILES[craneKind];
    const armAngleRad = Math.atan2(-shore.inward[1], -shore.inward[0]);
    // Enclose the actual 6.2 x 4 m foundation (offset 0.6 m behind the mast).
    const radiusMeters = 4.2;
    const tangent: Point = [(shore.b[0] - shore.a[0]) / shore.length, (shore.b[1] - shore.a[1]) / shore.length];
    // Omit equipment if no safe fit exists.
    const fits = (point: Point, radius: number): boolean => apronFits(shore.landId, point, radius);
    // Local +X faces the water. The foundation spans X=[-3.7,2.5], Z=[-2,2].
    // A 0.4 m working margin preserves the real rectangle instead of requiring
    // a 9.2 m diameter circle across a narrow shore and its cart approach.
    const foundationFits = (p: Point): boolean => {
      const polygon = harborCraneFoundationFootprint(p, armAngleRad, 0.4);
      const covered = plan.spaces
        .filter(s => s.faceId === shore.landId)
        .reduce((sum, s) => sum + plotArea(intersectConvex(polygon, s.polygon)), 0);
      return (
        covered >= plotArea(polygon) - 0.01 &&
        isFree(polygon) &&
        [...throughStreets, ...plan.frontages.filter(f => f.widthMeters === 3)].every(
          f => plotArea(intersectConvex(polygon, corridor(f.a, f.b, f.widthMeters + 1.6))) <= 0.01
        ) &&
        plan.cranes.every(c => distance(p, c.point) >= 28)
      );
    };
    const candidates: Point[] = [];
    for (const depth of [3, 3.5, radiusMeters + 0.8, 6.5, 7.5, stripWidth / 2, stripWidth - 3])
      for (const along of [0, -5, 5, -7, 7, -10, 10, -14, 14]) {
        if (Math.abs(along) + 2.8 > shore.length / 2) continue;
        candidates.push([
          midpoint[0] + tangent[0] * along + shore.inward[0] * (depth - stripWidth / 2),
          midpoint[1] + tangent[1] * along + shore.inward[1] * (depth - stripWidth / 2)
        ]);
      }
    const cranePt = candidates.find(p => {
      if (!foundationFits(p)) return false;
      const reach = profile?.reach ?? 4.35;
      const hook: Point = [p[0] - shore.inward[0] * reach, p[1] - shore.inward[1] * reach];
      return pointInPolygon(hook, shore.water) && nearestOnPolyline(hook, [shore.a, shore.b]).dist >= 0.3;
    });
    if (!cranePt) {
      plan.spaces.length = spaceCount;
      continue;
    }
    // Fixed construction profiles must not grow to chase an already placed ship.
    const crane: HarborCrane = {
      id: `crane:${shore.id}:0`,
      kind: craneKind,
      point: cranePt,
      armAngleRad,
      radiusMeters,
      armLengthMeters: profile?.reach ?? 4.35,
      pulleyHeightMeters: profile?.pulleyHeight ?? 4.45,
      hookHeightMeters: profile?.hookHeight ?? 1.1
    };
    // First deployment: straight sea quays on the flat CE datum. River and terrain-field
    // berths retain waiting/manual handling until their water/foundation levels are shared.
    if (
      profile &&
      !shore.riverId &&
      !shore.id.startsWith("bank:") &&
      flatCargoSite &&
      waterBelowQuay >= 0.3 &&
      waterBelowQuay <= 3 &&
      site.cargoWater(shore) &&
      shore.length >= 26
    ) {
      const outward: Point = [-shore.inward[0], -shore.inward[1]];
      const projection = nearestOnPolyline(cranePt, [shore.a, shore.b]).point;
      const half = Math.min(22, shore.length / 2 - 1);
      const a: Point = [projection[0] - tangent[0] * half, projection[1] - tangent[1] * half];
      const b: Point = [projection[0] + tangent[0] * half, projection[1] + tangent[1] * half];
      const withinShore = [a, b].every(p => nearestOnPolyline(p, [shore.a, shore.b]).dist < 0.01);
      const landDrop: Point = [
        cranePt[0] + shore.inward[0] * profile.reach,
        cranePt[1] + shore.inward[1] * profile.reach
      ];
      // Reserve the land-side swept load path in existing public apron/yard space.
      const swingDirections = [-1, 1].filter(sign =>
        Array.from({ length: 33 }, (_, i) => {
          const angle = armAngleRad + (sign * Math.PI * i) / 32;
          const p: Point = [cranePt[0] + Math.cos(angle) * profile.reach, cranePt[1] + Math.sin(angle) * profile.reach];
          return Array.from({ length: 9 }, (_, j) => {
            const q: Point =
              j === 8 ? p : [p[0] + Math.cos((j * Math.PI) / 4) * 0.8, p[1] + Math.sin((j * Math.PI) / 4) * 0.8];
            return pointInPolygon(q, shore.water) || fits(q, 0.05);
          }).every(Boolean);
        }).every(Boolean)
      );
      if (
        withinShore &&
        profile.reach - nearestOnPolyline(cranePt, [shore.a, shore.b]).dist >= 3.6 &&
        fits(landDrop, 1.2) &&
        swingDirections.length
      ) {
        crane.berthId = `cargo-quay:${shore.id}`;
        plan.cargoQuays!.push({
          id: crane.berthId,
          craneId: crane.id,
          landFaceId: shore.landId,
          waterFaceId: shore.waterId,
          a,
          b,
          outward,
          water: shore.water,
          depth: shore.depth,
          axis: cranePt,
          reach: profile.reach,
          pulleyHeight: profile.pulleyHeight,
          transferHeight: profile.hookHeight,
          waterBelowQuay,
          landDrop,
          swingDirections,
          reservedWater: cargoQuayReservation(a, b, outward)
        });
      }
    }
    plan.cranes.push(crane);

    if (isExplorationOrLater) {
      const tangent: Point = [(shore.b[0] - shore.a[0]) / shore.length, (shore.b[1] - shore.a[1]) / shore.length];
      const p1 = shift([midpoint[0] + tangent[0] * 6.5, midpoint[1] + tangent[1] * 6.5], stripWidth * 0.55);
      const p2 = shift([midpoint[0] - tangent[0] * 7.5, midpoint[1] - tangent[1] * 7.5], stripWidth * 0.55);
      const piles: HarborCargoPile[] = [
        {
          id: `cargo:${shore.id}:barrels`,
          kind: "barrels",
          point: p1,
          widthMeters: 3.5,
          heightMeters: 2.2,
          rotation: Math.atan2(tangent[1], tangent[0])
        },
        {
          id: `cargo:${shore.id}:crates`,
          kind: "crates",
          point: p2,
          widthMeters: 4.2,
          heightMeters: 2.8,
          rotation: Math.atan2(tangent[1], tangent[0]) + 0.15
        }
      ];
      for (const pile of piles) {
        const radius = Math.hypot(pile.widthMeters, pile.heightMeters) / 2 + 0.4;
        const positions = [
          pile.point,
          ...plan.spaces
            .filter(s => s.faceId === shore.landId && s.kind === "loading-yard")
            .flatMap(s => {
              const c = polygonCentroid(s.polygon);
              return [c, ...s.polygon.map(p => [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2] as Point)];
            })
        ];
        const point = positions.find(
          p =>
            fits(p, radius) &&
            clearOfPiles(p, radius) &&
            plan.cranes.every(c => distance(p, c.point) > c.armLengthMeters + radius)
        );
        if (point) plan.cargoPiles.push({ ...pile, point });
      }
    }
  }
  addOverflowPiles();
  const waterField = site.waterField;
  // The longest shore of each water body is preferred; when its pier head
  // would be boxed in (a cove, a narrow inlet), the next shore is tried.
  for (const candidates of berthCandidates.values())
    for (const shore of candidates.sort((a, b) => b.length - a.length)) {
      const before = plan.piers.length;
      addPiers(shore);
      if (plan.piers.length > before) break;
    }
  plan.sharedArea = plan.spaces.reduce((a, s) => a + plotArea(s.polygon), 0);
  return plan;

  /** Piles of the cargo waiting for a ship beyond what the warehouses hold, yard by yard. */
  function addOverflowPiles(): void {
    const warehouse = site.warehouse;
    const overflow = warehouse ? warehouse.queuedSlots - warehouse.capacitySlots : 0;
    let wanted = Math.min(MAX_OVERFLOW_PILES, Math.ceil(Math.max(0, overflow) / OVERFLOW_PILE_SLOTS));
    if (!(wanted > 0)) return;
    const yards = plan.spaces.filter(s => s.kind === "loading-yard");
    for (let pass = 0; wanted > 0 && pass < 4; pass++) {
      let placedThisPass = 0;
      // One pile a yard a pass, so the stacks spread over the port's yards.
      for (const yard of yards) {
        if (wanted <= 0) break;
        const shore = usableShores.find(u => u.shore.landId === yard.faceId)?.shore;
        const tangent: Point = shore
          ? [(shore.b[0] - shore.a[0]) / shore.length, (shore.b[1] - shore.a[1]) / shore.length]
          : [1, 0];
        const index = plan.cargoPiles.length;
        const kind = OVERFLOW_PILE_KINDS[index % OVERFLOW_PILE_KINDS.length];
        const pile: HarborCargoPile = {
          id: `cargo:${yard.id}:queued:${index}`,
          kind,
          point: [0, 0],
          widthMeters: kind === "crates" ? 4.2 : 4,
          heightMeters: kind === "crates" ? 2.8 : 3,
          rotation: Math.atan2(tangent[1], tangent[0])
        };
        const radius = Math.hypot(pile.widthMeters, pile.heightMeters) / 2 + 0.4;
        const point = yardGrid(yard.polygon).find(p => apronFits(yard.faceId, p, radius) && clearOfPiles(p, radius));
        if (!point) continue;
        plan.cargoPiles.push({ ...pile, point });
        wanted -= 1;
        placedThisPass += 1;
      }
      if (!placedThisPass) break;
    }
  }

  function addPiers(shore: HarborShore): void {
    const count = shore.length >= 50 ? 2 : 1;
    const width = Math.min(
      isExplorationOrLater ? 6.2 : 5.2,
      Math.max(isExplorationOrLater ? 4.8 : 4.0, shore.length * 0.16)
    );
    const fractions = count === 2 ? [0.28, 0.72] : [0.5];
    for (let i = 0; i < count; i++) {
      const t = fractions[i];
      const bank: Point = [shore.a[0] + (shore.b[0] - shore.a[0]) * t, shore.a[1] + (shore.b[1] - shore.a[1]) * t];
      if (!site.rootIsDry(shore.landId, [bank[0] + shore.inward[0] * 1.2, bank[1] + shore.inward[1] * 1.2])) continue;
      const start: Point = [bank[0] + shore.inward[0] * 1.2, bank[1] + shore.inward[1] * 1.2];
      if (!pointInPolygon(start, site.landPolygon(shore.landId) ?? []) || pointInPolygon(start, shore.water)) continue;
      const end = (d: number): Point => [bank[0] - shore.inward[0] * d, bank[1] - shore.inward[1] * d];
      let reach = 0;
      const rayEnd = end(site.extentMeters * 2);
      const exits = shore.water.flatMap((p, j) => {
        const hit = segmentSegmentHit(bank, rayEnd, p, shore.water[(j + 1) % shore.water.length]);
        return hit && distance(bank, hit.point) > 1 ? [distance(bank, hit.point)] : [];
      });
      const maxReachLimit = shore.riverId ? Math.min(...exits) / 4 : isExplorationOrLater ? 42 : 28;
      const reachCap = Math.min(
        maxReachLimit,
        Math.max(isExplorationOrLater ? 32 : 22, shore.length * (isExplorationOrLater ? 0.75 : 0.5))
      );
      for (let d = 0.5; d <= reachCap; d += 0.5) {
        const deck = corridor(start, end(d), width);
        if (!deck.slice(1, 3).every(p => pointInPolygon(p, shore.water))) {
          // A curved bank can leave the first half-metre of the deck on land.
          // Find the wet end before stopping at the opposite bank.
          if (reach > 0) break;
          continue;
        }
        reach = d;
      }
      if (reach < 3) continue;
      if (plan.cargoQuays?.some(q => polygonsOverlap(q.reservedWater, corridor(start, end(reach), width)))) continue;
      // River berths (ribbon or physical `bank:`) keep their own fairway rule;
      // sea berths need a basin to swing in and a channel out to open water.
      const riverBerth = !!shore.riverId || shore.id.startsWith("bank:");
      if (!riverBerth && !seaBerthIsNavigable(waterField(), end(reach))) continue;
      plan.piers.push({
        id: `pier:${shore.id}:${i}`,
        landFaceId: shore.landId,
        waterFaceId: shore.waterId,
        ...(shore.riverId ? { riverId: shore.riverId } : {}),
        depth: shore.depth,
        polygon: corridor(start, end(reach), width),
        start,
        end: end(reach),
        width,
        reach
      });
    }
  }
}

/**
 * Quays whose spaces touch form one quayside, which is a street of its own: it keeps only its shortest cart path to
 * a town street. A quayside with no path at all is given up, spaces and all. Mutates `plan` and `usable`.
 */
function linkQuaysides(
  plan: HarborPlan,
  usable: { shore: HarborShore }[],
  quaysides: Map<Id, { strip: ParcelFrontage; path?: ParcelFrontage }>
) {
  const spacesOf = (shore: HarborShore) => plan.spaces.filter(s => s.faceId === shore.landId).map(s => s.polygon),
    spaces = usable.map(u => spacesOf(u.shore)),
    parent = usable.map((_, i) => i),
    root = (i: number): number => {
      while (parent[i] !== i) i = parent[i];
      return i;
    };
  for (let i = 0; i < usable.length; i++)
    for (let j = i + 1; j < usable.length; j++)
      if (spaces[i].some(a => spaces[j].some(b => polygonGap(a, b) <= QUAYSIDE_GAP_METERS))) parent[root(j)] = root(i);
  const length = (f: ParcelFrontage) => distance(f.a, f.b),
    dropped = new Set<Id>();
  for (const group of new Set(usable.map((_, i) => root(i)))) {
    const members = usable.filter((_, i) => root(i) === group).map(u => u.shore),
      best = members.flatMap(s => quaysides.get(s.id)?.path ?? []).sort((a, b) => length(a) - length(b))[0];
    if (best) plan.frontages.push(best);
    else for (const s of members) dropped.add(s.id);
  }
  if (!dropped.size) return;
  const lands = new Set(usable.filter(u => dropped.has(u.shore.id)).map(u => u.shore.landId)),
    strips = new Set([...dropped].map(id => quaysides.get(id)?.strip));
  plan.spaces = plan.spaces.filter(s => !lands.has(s.faceId));
  plan.frontages = plan.frontages.filter(f => !strips.has(f));
  usable.splice(0, usable.length, ...usable.filter(u => !dropped.has(u.shore.id)));
}

/** Points inside a yard on a grid, the nearest its middle first. */
function yardGrid(polygon: Point[]): Point[] {
  const centre = polygonCentroid(polygon);
  const xs = polygon.map(p => p[0]),
    ys = polygon.map(p => p[1]);
  const points: Point[] = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += OVERFLOW_PILE_STEP)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += OVERFLOW_PILE_STEP)
      if (pointInPolygon([x, y], polygon)) points.push([x, y]);
  return points.sort((a, b) => distance(a, centre) - distance(b, centre));
}

/** Split at every apron boundary, including an off-centre crossing whose
 * original segment midpoint lies outside the yard. */
export function harborLaneRuns(points: Point[], spaces: OpenSpace[]): Point[][] {
  const runs: Point[][] = [];
  let current: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const cuts = [
      { point: a, t: 0 },
      { point: b, t: 1 }
    ];
    for (const space of spaces)
      for (let j = 0; j < space.polygon.length; j++) {
        const hit = segmentSegmentHit(a, b, space.polygon[j], space.polygon[(j + 1) % space.polygon.length]);
        if (hit && !cuts.some(c => Math.abs(c.t - hit.t) < 1e-8)) cuts.push(hit);
      }
    cuts.sort((p, q) => p.t - q.t);
    for (let j = 1; j < cuts.length; j++) {
      const start = cuts[j - 1].point,
        end = cuts[j].point;
      if (spaces.some(s => segmentInteriorInPolygon(start, end, s.polygon))) {
        if (current.length > 1) runs.push(current);
        current = [];
      } else {
        if (!current.length) current.push(start);
        current.push(end);
      }
    }
  }
  if (current.length > 1) runs.push(current);
  return runs;
}

/** Prescribed roads stay open; generated subdivision lanes may end at the public apron. */
export function harborThroughStreets(document: CityDocument): ParcelFrontage[] {
  const result: ParcelFrontage[] = [];
  const add = (points: readonly (readonly number[])[], widthMeters: number) => {
    for (let i = 1; i < points.length; i++) {
      const a: Point = [points[i - 1][0], points[i - 1][1]],
        b: Point = [points[i][0], points[i][1]];
      if (distance(a, b) > 1e-6) result.push({ a, b, widthMeters });
    }
  };
  for (const group of document.featureGroups)
    if (group.kind === "road" || group.kind === "plank")
      for (const ref of group.segments) {
        const edge = document.mesh.edges[ref.edgeId];
        if (edge)
          add([document.mesh.vertices[edge.a].point, document.mesh.vertices[edge.b].point], group.style.widthMeters);
      }
  const width = document.importedFixedCrossings?.roadWidthMeters ?? 6;
  for (const road of document.frameRoads ?? []) for (const piece of road.pieces) add(piece.points, width);
  for (const crossing of document.importedFixedCrossings?.crossings ?? [])
    add([crossing.approachA, crossing.deckA, crossing.deckB, crossing.approachB], width);
  for (const connection of document.riverConnections ?? []) {
    add(connection.townRoad, width);
    add(connection.farRoad, width);
  }
  return result;
}
