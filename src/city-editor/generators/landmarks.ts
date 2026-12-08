import type {
  CityDocument,
  Id,
  LandmarkAsset,
  LandmarkInstance,
  LandmarkPolygon,
  Point
} from "@/city-editor/types/document";
import { templeRectForElement } from "./civicPlacement";
import { nearestOnPolyline, pointInPolygon, segmentSegmentHit } from "./geom";
import { facePoints } from "./mesh";
import { bounds, PlotIndex } from "./parcelGeometry";

const finitePoint = (point: Point): boolean => point.length === 2 && point.every(Number.isFinite);

export interface LandmarkFrontage {
  kind: "road" | "lane";
  id: Id;
  points: [Point, Point];
}

/** Automatic facilities connect directly to their selected facade frontage. */
export interface LandmarkAccessPolicy {
  frontage: LandmarkFrontage;
  maxLengthMeters: number;
}

export function transformLandmarkPoint(
  point: Point,
  instance: Pick<LandmarkInstance, "position" | "rotation" | "scale">
): Point {
  const c = Math.cos(instance.rotation) * instance.scale;
  const s = Math.sin(instance.rotation) * instance.scale;
  return [instance.position[0] + point[0] * c - point[1] * s, instance.position[1] + point[0] * s + point[1] * c];
}

export function transformLandmarkPolygons(
  polygons: LandmarkPolygon[],
  instance: Pick<LandmarkInstance, "position" | "rotation" | "scale">
): LandmarkPolygon[] {
  return polygons.map(polygon => ({
    outer: polygon.outer.map(point => transformLandmarkPoint(point, instance)),
    holes: polygon.holes.map(hole => hole.map(point => transformLandmarkPoint(point, instance)))
  }));
}

function ringEdges(ring: Point[]): Array<[Point, Point]> {
  return ring.map((point, i) => [point, ring[(i + 1) % ring.length]]);
}

function inFilledPolygon(point: Point, polygon: LandmarkPolygon): boolean {
  return pointInPolygon(point, polygon.outer) && !polygon.holes.some(hole => pointInPolygon(point, hole));
}

function segmentHitsPolygon(a: Point, b: Point, polygon: Point[]): boolean {
  if (pointInPolygon(a, polygon) || pointInPolygon(b, polygon)) return true;
  return ringEdges(polygon).some(([c, d]) => segmentSegmentHit(a, b, c, d) !== null);
}

/** Positive-area intersection, respecting courtyard holes and concave boundaries. */
export function polygonIntersectsLandmark(polygon: Point[], site: LandmarkPolygon[]): boolean {
  const box = bounds(polygon);
  return site.some(part => {
    const other = bounds(part.outer);
    // Leave ample room for the precise segment test's endpoint tolerance.
    const padding = Math.max(1, box[2] - box[0], box[3] - box[1], other[2] - other[0], other[3] - other[1]) * 1e-6;
    if (
      box[0] > other[2] + padding ||
      box[2] < other[0] - padding ||
      box[1] > other[3] + padding ||
      box[3] < other[1] - padding
    )
      return false;

    const rings = [part.outer, ...part.holes];
    if (polygon.some(point => inFilledPolygon(point, part))) return true;
    if (
      part.outer.some(point => pointInPolygon(point, polygon)) &&
      !part.outer.every(point => part.holes.some(hole => pointInPolygon(point, hole)))
    )
      return true;
    for (const [a, b] of ringEdges(polygon)) {
      for (const ring of rings) {
        for (const [c, d] of ringEdges(ring)) {
          const hit = segmentSegmentHit(a, b, c, d);
          if (hit && hit.t > 1e-6 && hit.t < 1 - 1e-6) return true;
        }
      }
    }
    return false;
  });
}

type Box = ReturnType<typeof bounds>;

interface LandmarkBoxes {
  site: LandmarkInstance["site"];
  accesses: LandmarkInstance["accesses"];
  /** The box of every site part together. */
  all: Box;
  parts: Box[];
  accessBoxes: Box[];
}

/**
 * Boxes of a placed landmark's site parts and access lines. Placing, moving or removing a landmark makes a new
 * instance, so the boxes are kept per instance while its site and accesses are the same arrays.
 */
const landmarkBoxCache = new WeakMap<LandmarkInstance, LandmarkBoxes>();
function landmarkBoxes(instance: LandmarkInstance): LandmarkBoxes {
  const cached = landmarkBoxCache.get(instance);
  if (cached && cached.site === instance.site && cached.accesses === instance.accesses) return cached;
  const parts = instance.site.map(part => bounds(part.outer));
  const all: Box = parts.length
    ? [
        Math.min(...parts.map(b => b[0])),
        Math.min(...parts.map(b => b[1])),
        Math.max(...parts.map(b => b[2])),
        Math.max(...parts.map(b => b[3]))
      ]
    : [Infinity, Infinity, -Infinity, -Infinity];
  const boxes = {
    site: instance.site,
    accesses: instance.accesses,
    all,
    parts,
    accessBoxes: instance.accesses.map(access => bounds(access.points))
  };
  landmarkBoxCache.set(instance, boxes);
  return boxes;
}

export function landmarkReservationHits(document: CityDocument, polygon: Point[]): boolean {
  const box = bounds(polygon);
  const nearby = (other: Box, padding = 0) =>
    box[0] <= other[2] + padding &&
    box[2] >= other[0] - padding &&
    box[1] <= other[3] + padding &&
    box[3] >= other[1] - padding;
  return (document.landmarks ?? []).some(instance => {
    const boxes = landmarkBoxes(instance);
    return (
      instance.site.some((part, i) => nearby(boxes.parts[i]) && polygonIntersectsLandmark(polygon, [part])) ||
      instance.accesses.some(
        (access, i) =>
          nearby(boxes.accessBoxes[i], access.widthMeters / 2) &&
          accessCorridor(access.points, access.widthMeters).some(part => polygonIntersectsLandmark(polygon, [part]))
      )
    );
  });
}

export function accessCorridor(points: Point[], widthMeters: number): LandmarkPolygon[] {
  const half = widthMeters / 2;
  return points.slice(1).flatMap((end, i) => {
    const start = points[i];
    const dx = end[0] - start[0],
      dy = end[1] - start[1];
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) return [];
    const nx = (-dy / length) * half,
      ny = (dx / length) * half;
    return [
      {
        outer: [
          [start[0] + nx, start[1] + ny],
          [end[0] + nx, end[1] + ny],
          [end[0] - nx, end[1] - ny],
          [start[0] - nx, start[1] - ny]
        ] as Point[],
        holes: []
      }
    ];
  });
}

/** Road edges reachable from the map boundary; an unfinished local road draft is allowed when no root exists yet. */
export function connectedRoadEdgeIds(document: CityDocument): Set<string> {
  const roads = document.featureGroups.flatMap(group =>
    group.kind === "road" ? group.segments.map(ref => ref.edgeId) : []
  );
  const adjacency = new Map<string, Set<string>>();
  const half = document.frame.extentMeters / 2;
  const boundary = (point: Point): boolean => Math.max(Math.abs(point[0]), Math.abs(point[1])) >= half - 1e-3;
  const roots: string[] = [];
  for (const id of roads) {
    const edge = document.mesh.edges[id];
    if (!edge) continue;
    for (const vertexId of [edge.a, edge.b]) {
      const incident = adjacency.get(vertexId) ?? new Set<string>();
      incident.add(id);
      adjacency.set(vertexId, incident);
    }
    if (boundary(document.mesh.vertices[edge.a].point) || boundary(document.mesh.vertices[edge.b].point))
      roots.push(id);
  }
  if (!roots.length) return new Set(roads);
  const connected = new Set(roots);
  const queue = [...roots];
  for (let i = 0; i < queue.length; i++) {
    const edge = document.mesh.edges[queue[i]];
    for (const vertexId of [edge.a, edge.b]) {
      for (const next of adjacency.get(vertexId) ?? []) {
        if (connected.has(next)) continue;
        connected.add(next);
        queue.push(next);
      }
    }
  }
  return connected;
}

type PreservedLane = { points: Point[]; widthMeters: number; id?: Id; connectedToRoad?: boolean };
interface FacePolygon {
  id: Id;
  polygon: Point[];
  box: Box;
}

/**
 * What `placeLandmark` reads from the document apart from its landmarks: the faces a site or an access may not
 * enter, temples, lanes, road, river and wall edges. A caller placing many candidates on one town (automatic
 * facilities) builds it once; it is used only while the document still has the same mesh, feature groups,
 * elements, frame and lanes.
 */
export interface LandmarkPlacementContext {
  mesh: CityDocument["mesh"];
  featureGroups: CityDocument["featureGroups"];
  elements: CityDocument["elements"];
  frame: CityDocument["frame"];
  lanes: ReadonlyArray<PreservedLane>;
  /** Faces a site may not enter, in mesh order. */
  blockedFaces: FacePolygon[];
  /** Faces an access corridor may not cross. */
  corridorFaces: FacePolygon[];
  temples: Array<{ id: Id; corners: Point[] }>;
  laneBoxes: Box[];
  /** Positions in `blockedFaces`, `lanes` and `groupEdges` by their boxes grown by every reach a test allows. */
  blockedFaceIndex: PlotIndex<number>;
  laneIndex: PlotIndex<number>;
  groupEdgeIndex: PlotIndex<number>;
  /** Road, river and wall edges in feature-group order, with the bands a site may not cover. */
  groupEdges: Array<{ kind: string; id: Id; box: Box; halfWidth: number; band: Point[] | null }>;
  /** Connected road edges and road-connected lanes an entrance may reach. */
  accessTargets: Array<{ kind: "road" | "lane"; id: Id; points: Point[] }>;
  /** `accessTargets` by `kind:id`, in their order, for an access policy's frontage. */
  accessTargetsByOwner: Map<string, LandmarkPlacementContext["accessTargets"]>;
  /** River and wall segments an access corridor may not cross. */
  obstacles: Array<[Point, Point]>;
}

const facePolygon = (document: CityDocument, face: CityDocument["mesh"]["faces"][string]): FacePolygon => {
  const polygon = facePoints(document.mesh, face);
  return { id: face.id, polygon, box: bounds(polygon) };
};

/** Whether two boxes are more than a metre apart, so no positive-area intersection test between them can pass. */
const boxesApart = (a: Box, b: Box) => a[0] > b[2] + 1 || a[2] < b[0] - 1 || a[1] > b[3] + 1 || a[3] < b[1] - 1;

/** Each box's position, indexed by the box grown by its reach and a metre more. */
function positionIndex(boxes: Box[], reach: (index: number) => number): PlotIndex<number> {
  const index = new PlotIndex<number>();
  boxes.forEach((box, i) => {
    const grow = reach(i) + 1;
    if (box.every(Number.isFinite)) index.add(i, [box[0] - grow, box[1] - grow, box[2] + grow, box[3] + grow]);
  });
  return index;
}

/**
 * Positions whose grown boxes meet `box`, in ascending order, so reasons keep the order of a full scan. A box that is
 * not finite (an invalid transform) scans all `count` positions, as before the index.
 */
const positionsNear = (index: PlotIndex<number>, box: Box, count: number) =>
  box.every(Number.isFinite) ? index.query(box).sort((a, b) => a - b) : Array.from({ length: count }, (_, i) => i);

export function landmarkPlacementContext(
  document: CityDocument,
  preservedLanes: ReadonlyArray<PreservedLane> = []
): LandmarkPlacementContext {
  const { mesh } = document;
  const blockedFaces: FacePolygon[] = [];
  const corridorFaces: FacePolygon[] = [];
  for (const face of Object.values(mesh.faces)) {
    const closed =
      face.properties.water !== "land" ||
      face.properties.locked ||
      face.properties.ward === "castle" ||
      face.properties.ward === "cemetery";
    if (!closed && face.properties.buildable) continue;
    const entry = facePolygon(document, face);
    blockedFaces.push(entry);
    if (closed) corridorFaces.push(entry);
  }
  const temples = document.elements.flatMap(element => {
    if (element.kind !== "temple" || !element.point) return [];
    const footprint = templeRectForElement(
      element.point,
      element.sizeMeters,
      element.rotation,
      document.frame.extentMeters,
      element.templeType
    );
    const localCorners: Point[] = [
      [-footprint.length / 2, -footprint.width / 2],
      [footprint.length / 2, -footprint.width / 2],
      [footprint.length / 2, footprint.width / 2],
      [-footprint.length / 2, footprint.width / 2]
    ];
    const corners = localCorners.map(point =>
      transformLandmarkPoint(point, { position: footprint.center, rotation: footprint.rotation, scale: 1 })
    );
    return [{ id: element.id, corners }];
  });
  // Edges by their unordered vertex pair, in mesh order, so a river's edges are looked up rather than scanned.
  let edgesByPair: Map<string, Id[]> | undefined;
  const pairKey = (a: Id, b: Id) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const riverEdgeIds = (from: Id, to: Id): Id[] => {
    if (!edgesByPair) {
      edgesByPair = new Map();
      for (const edge of Object.values(mesh.edges)) {
        const key = pairKey(edge.a, edge.b);
        const ids = edgesByPair.get(key);
        if (ids) ids.push(edge.id);
        else edgesByPair.set(key, [edge.id]);
      }
    }
    return edgesByPair.get(pairKey(from, to)) ?? [];
  };
  const groupEdges: LandmarkPlacementContext["groupEdges"] = [];
  for (const group of document.featureGroups) {
    const edgeIds =
      group.kind === "river"
        ? group.vertices.slice(1).flatMap((id, i) => riverEdgeIds(group.vertices[i], id))
        : group.segments.map(ref => ref.edgeId);
    for (const edgeId of edgeIds) {
      const edge = mesh.edges[edgeId];
      const a = mesh.vertices[edge.a]?.point;
      const b = mesh.vertices[edge.b]?.point;
      if (!a || !b) continue;
      const width = group.style.widthMeters / 2;
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        length = Math.hypot(dx, dy);
      const nx = length ? (-dy / length) * width : 0,
        ny = length ? (dx / length) * width : 0;
      groupEdges.push({
        kind: group.kind,
        id: group.id,
        box: bounds([a, b]),
        halfWidth: width,
        band: length
          ? [
              [a[0] + nx, a[1] + ny],
              [b[0] + nx, b[1] + ny],
              [b[0] - nx, b[1] - ny],
              [a[0] - nx, a[1] - ny]
            ]
          : null
      });
    }
  }
  const connectedRoads = connectedRoadEdgeIds(document);
  const accessTargets: LandmarkPlacementContext["accessTargets"] = [
    ...document.featureGroups.flatMap(group =>
      group.kind === "road"
        ? group.segments.flatMap(ref => {
            if (!connectedRoads.has(ref.edgeId)) return [];
            const edge = mesh.edges[ref.edgeId];
            const a = mesh.vertices[edge?.a]?.point;
            const b = mesh.vertices[edge?.b]?.point;
            return a && b ? [{ kind: "road" as const, id: group.id, points: [a, b] }] : [];
          })
        : []
    ),
    ...preservedLanes.flatMap(lane =>
      lane.connectedToRoad && lane.id ? [{ kind: "lane" as const, id: lane.id, points: lane.points }] : []
    )
  ];
  const accessTargetsByOwner = new Map<string, LandmarkPlacementContext["accessTargets"]>();
  for (const target of accessTargets) {
    const key = `${target.kind}:${target.id}`;
    const group = accessTargetsByOwner.get(key);
    if (group) group.push(target);
    else accessTargetsByOwner.set(key, [target]);
  }
  const obstacles: Array<[Point, Point]> = [];
  for (const obstacle of document.featureGroups) {
    if (obstacle.kind === "river")
      obstacle.vertices.slice(1).forEach((id, i) => {
        const c = mesh.vertices[obstacle.vertices[i]]?.point;
        const d = mesh.vertices[id]?.point;
        if (c && d) obstacles.push([c, d]);
      });
    else if (obstacle.kind === "wall")
      for (const segment of obstacle.segments) {
        const wall = mesh.edges[segment.edgeId];
        const c = mesh.vertices[wall?.a]?.point;
        const d = mesh.vertices[wall?.b]?.point;
        if (c && d) obstacles.push([c, d]);
      }
  }
  const laneBoxes = preservedLanes.map(lane => bounds(lane.points));
  return {
    mesh,
    featureGroups: document.featureGroups,
    elements: document.elements,
    frame: document.frame,
    lanes: preservedLanes,
    blockedFaces,
    corridorFaces,
    temples,
    laneBoxes,
    blockedFaceIndex: positionIndex(
      blockedFaces.map(face => face.box),
      () => 1
    ),
    laneIndex: positionIndex(laneBoxes, i => preservedLanes[i].widthMeters / 2),
    groupEdgeIndex: positionIndex(
      groupEdges.map(edge => edge.box),
      i => groupEdges[i].halfWidth
    ),
    groupEdges,
    accessTargets,
    accessTargetsByOwner,
    obstacles
  };
}

/** Place one asset atomically. Rejected placements leave the original document untouched. */
export function placeLandmark(
  document: CityDocument,
  asset: LandmarkAsset,
  placement: Pick<LandmarkInstance, "id" | "position" | "rotation" | "scale">,
  preservedLanes: ReadonlyArray<PreservedLane> = [],
  accessPolicy?: LandmarkAccessPolicy,
  context?: LandmarkPlacementContext
): { document: CityDocument | null; reasons: string[] } {
  const inputs =
    context &&
    context.mesh === document.mesh &&
    context.featureGroups === document.featureGroups &&
    context.elements === document.elements &&
    context.frame === document.frame &&
    context.lanes === preservedLanes
      ? context
      : landmarkPlacementContext(document, preservedLanes);
  const site = transformLandmarkPolygons(asset.minimumSite, placement);
  const siteBox = bounds(site.flatMap(part => part.outer));
  const nearSite = (box: Box, padding = 0) => {
    const margin =
      padding + Math.max(1, box[2] - box[0], box[3] - box[1], siteBox[2] - siteBox[0], siteBox[3] - siteBox[1]) * 1e-6;
    return (
      siteBox[0] <= box[2] + margin &&
      siteBox[2] >= box[0] - margin &&
      siteBox[1] <= box[3] + margin &&
      siteBox[3] >= box[1] - margin
    );
  };
  const reasons: string[] = [];
  if (
    !finitePoint(placement.position) ||
    !Number.isFinite(placement.rotation) ||
    !Number.isFinite(placement.scale) ||
    placement.scale <= 0 ||
    validateLandmarks({ ...document, version: document.sceneRegions ? 4 : 3, landmarkAssets: [asset], landmarks: [] })
      .length
  )
    reasons.push("Invalid landmark asset or transform");
  const half = document.frame.extentMeters / 2;
  if (site.some(part => part.outer.some(([x, y]) => Math.abs(x) > half || Math.abs(y) > half)))
    reasons.push("Outside map frame");
  if ((document.landmarks ?? []).some(other => other.id === placement.id)) reasons.push("Duplicate landmark ID");
  for (const position of positionsNear(inputs.blockedFaceIndex, siteBox, inputs.blockedFaces.length)) {
    const face = inputs.blockedFaces[position];
    if (boxesApart(face.box, siteBox)) continue;
    if (site.some(part => polygonIntersectsLandmark(face.polygon, [part]))) reasons.push(`Blocked face ${face.id}`);
  }
  for (const other of document.landmarks ?? []) {
    if (boxesApart(landmarkBoxes(other).all, siteBox)) continue;
    if (site.some(part => other.site.some(existing => polygonIntersectsLandmark(part.outer, [existing]))))
      reasons.push(`Overlaps landmark ${other.id}`);
  }
  for (const temple of inputs.temples)
    if (site.some(part => polygonIntersectsLandmark(temple.corners, [part])))
      reasons.push(`Overlaps temple ${temple.id}`);
  for (const index of positionsNear(inputs.laneIndex, siteBox, preservedLanes.length)) {
    const lane = preservedLanes[index];
    if (!nearSite(inputs.laneBoxes[index], lane.widthMeters / 2)) continue;
    if (
      accessCorridor(lane.points, lane.widthMeters).some(band =>
        site.some(part => polygonIntersectsLandmark(band.outer, [part]))
      )
    )
      reasons.push(`Blocks existing lane ${index + 1}`);
  }
  for (const position of positionsNear(inputs.groupEdgeIndex, siteBox, inputs.groupEdges.length)) {
    const edge = inputs.groupEdges[position];
    if (!nearSite(edge.box, edge.halfWidth) || !edge.band) continue;
    const band = edge.band;
    if (site.some(part => polygonIntersectsLandmark(band, [part]))) reasons.push(`Blocks ${edge.kind} ${edge.id}`);
  }
  const accesses: LandmarkInstance["accesses"] = [];
  let accessTargets = inputs.accessTargets;
  if (accessPolicy) {
    const frontage = accessPolicy.frontage;
    const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
    accessTargets = (inputs.accessTargetsByOwner.get(`${frontage.kind}:${frontage.id}`) ?? []).flatMap(target => {
      if (target.kind !== frontage.kind || target.id !== frontage.id) return [];
      const [a, b] = frontage.points;
      const present = target.points.slice(1).some((d, i) => {
        const c = target.points[i];
        return (same(a, c) && same(b, d)) || (same(a, d) && same(b, c));
      });
      return present ? [{ ...target, points: frontage.points }] : [];
    });
  }
  for (const entrance of asset.entrances.filter(entry => entry.required)) {
    const start = transformLandmarkPoint(entrance.point, placement);
    const outward: Point = [
      entrance.outward[0] * Math.cos(placement.rotation) - entrance.outward[1] * Math.sin(placement.rotation),
      entrance.outward[0] * Math.sin(placement.rotation) + entrance.outward[1] * Math.cos(placement.rotation)
    ];
    const candidates = accessTargets
      .flatMap(target => {
        const point = nearestOnPolyline(start, target.points).point;
        const distance = Math.hypot(point[0] - start[0], point[1] - start[1]);
        const facing = (point[0] - start[0]) * outward[0] + (point[1] - start[1]) * outward[1];
        if (distance > (accessPolicy?.maxLengthMeters ?? 80) || facing < -0.1) return [];
        if (accessPolicy && distance > 1e-6) {
          const cross = (point[0] - start[0]) * outward[1] - (point[1] - start[1]) * outward[0];
          if (facing <= 0 || Math.abs(cross) > distance * Math.hypot(...outward) * Math.sin(Math.PI / 36)) return [];
        }
        return [{ target, point, distance }];
      })
      .sort((a, b) => a.distance - b.distance);
    // The first valid candidate in distance order is the same result as sorting
    // every validated candidate, without checking routes that cannot be selected.
    const chosen = candidates.find(({ point }) => {
      const corridor = accessCorridor([start, point], entrance.widthMeters);
      const corridorBox = bounds(corridor.flatMap(part => part.outer));
      if (
        (document.landmarks ?? []).some(
          other =>
            !boxesApart(landmarkBoxes(other).all, corridorBox) &&
            corridor.some(part => polygonIntersectsLandmark(part.outer, other.site))
        )
      )
        return false;
      if (
        inputs.corridorFaces.some(
          face =>
            !boxesApart(face.box, corridorBox) && corridor.some(part => polygonIntersectsLandmark(face.polygon, [part]))
        )
      )
        return false;
      if (inputs.obstacles.some(([c, d]) => corridor.some(part => segmentHitsPolygon(c, d, part.outer)))) return false;
      return true;
    });
    if (chosen)
      accesses.push({
        entranceId: entrance.id,
        points: [start, chosen.point],
        widthMeters: entrance.widthMeters,
        target: { kind: chosen.target.kind, id: chosen.target.id, point: chosen.point }
      });
    else reasons.push(`No road or lane access for ${entrance.id}`);
  }
  if (reasons.length) return { document: null, reasons: [...new Set(reasons)] };
  const next: CityDocument = {
    ...document,
    version: document.version === 6 ? 6 : document.sceneRegions ? 4 : 3,
    landmarkAssets: (document.landmarkAssets ?? []).some(
      existing => existing.id === asset.id && existing.revision === asset.revision
    )
      ? document.landmarkAssets
      : [...(document.landmarkAssets ?? []), asset],
    landmarks: [
      ...(document.landmarks ?? []),
      {
        ...placement,
        assetId: asset.id,
        assetRevision: asset.revision,
        site,
        accesses,
        locked: false
      }
    ]
  };
  return { document: next, reasons: [] };
}

/** Re-place one editable instance and regenerate its site and required access as one change. */
export function transformPlacedLandmark(
  document: CityDocument,
  instanceId: Id,
  transform: Pick<LandmarkInstance, "position" | "rotation" | "scale">,
  preservedLanes: ReadonlyArray<{ points: Point[]; widthMeters: number; id?: Id; connectedToRoad?: boolean }> = []
): { document: CityDocument | null; reasons: string[] } {
  const instance = document.landmarks?.find(item => item.id === instanceId);
  if (!instance) return { document: null, reasons: ["Landmark not found"] };
  if (instance.locked) return { document: null, reasons: ["Landmark is locked"] };
  const asset = document.landmarkAssets?.find(
    item => item.id === instance.assetId && item.revision === instance.assetRevision
  );
  if (!asset) return { document: null, reasons: ["Landmark asset not found"] };
  const withoutInstance: CityDocument = {
    ...document,
    landmarks: document.landmarks?.filter(item => item.id !== instanceId)
  };
  const result = placeLandmark(withoutInstance, asset, { id: instanceId, ...transform }, preservedLanes);
  if (!result.document) return result;
  const replacement = result.document.landmarks?.find(item => item.id === instanceId);
  if (!replacement) return { document: null, reasons: ["Landmark replacement failed"] };
  return {
    document: {
      ...result.document,
      landmarks: document.landmarks?.map(item => (item.id === instanceId ? replacement : item))
    },
    reasons: []
  };
}

export function validateLandmarks(document: CityDocument): string[] {
  const errors: string[] = [];
  if (
    (document.landmarks?.length || document.landmarkAssets?.length) &&
    document.version !== 3 &&
    document.version !== 4 &&
    document.version !== 5 &&
    document.version !== 6
  )
    errors.push("Landmarks require document version 3 or later");
  const assets = new Map<string, LandmarkAsset>();
  for (const asset of document.landmarkAssets ?? []) {
    if (
      asset.residentialDwellings !== undefined &&
      (!Number.isSafeInteger(asset.residentialDwellings) || asset.residentialDwellings < 0)
    )
      errors.push(`Invalid landmark dwelling capacity ${asset.id}`);
    const key = `${asset.id}@${asset.revision}`;
    if (assets.has(key)) errors.push(`Duplicate landmark asset ${key}`);
    assets.set(key, asset);
    if (
      asset.bvModel &&
      (typeof asset.bvModel.id !== "string" ||
        !asset.bvModel.id ||
        !["low", "high"].includes(asset.bvModel.quality) ||
        !Number.isFinite(asset.bvModel.heightMeters) ||
        asset.bvModel.heightMeters <= 0)
    )
      errors.push(`Invalid BV model ${key}`);
    if (
      !asset.id ||
      !asset.revision ||
      !asset.name ||
      !asset.provenanceId ||
      !asset.dimensionSource ||
      asset.referenceSizeMeters.length !== 2 ||
      asset.referenceSizeMeters.some(n => !Number.isFinite(n) || n <= 0)
    )
      errors.push(`Invalid landmark asset ${key}`);
    if (!validPolygons(asset.footprint) || !validPolygons(asset.minimumSite))
      errors.push(`Invalid landmark geometry ${key}`);
    if (!asset.entrances.some(e => e.required)) errors.push(`Missing required landmark entrance ${key}`);
    if (
      !asset.entrances.every(
        e =>
          e.id && finitePoint(e.point) && finitePoint(e.outward) && Number.isFinite(e.widthMeters) && e.widthMeters > 0
      )
    )
      errors.push(`Invalid landmark entrance ${key}`);
    // Render markup is deliberately limited to static path geometry. The original
    // source SVG is never inserted into the document without normalization.
    if (
      !/^<svg(?:\s[^>]*)?>[\s\S]*<\/svg>$/.test(asset.renderSvg) ||
      /<(?!\/?(?:svg|g|path|circle|rect|ellipse|polygon|polyline|line)\b)[^>]*>/i.test(asset.renderSvg) ||
      /\b(?:on\w+|href|style|url\s*\()\s*=/i.test(asset.renderSvg)
    )
      errors.push(`Unsafe landmark SVG ${key}`);
  }
  const ids = new Set<string>();
  for (const instance of document.landmarks ?? []) {
    const bv = assets.get(`${instance.assetId}@${instance.assetRevision}`)?.bvModel;
    if (bv && instance.scale !== 1) errors.push(`BV landmark must retain authored scale ${instance.id}`);
    if (ids.has(instance.id)) errors.push(`Duplicate landmark ${instance.id}`);
    ids.add(instance.id);
    if (!assets.has(`${instance.assetId}@${instance.assetRevision}`))
      errors.push(`Missing landmark asset ${instance.id}`);
    const asset = assets.get(`${instance.assetId}@${instance.assetRevision}`);
    if (
      asset?.entrances.some(
        entrance => entrance.required && !instance.accesses.some(access => access.entranceId === entrance.id)
      )
    )
      errors.push(`Unconnected landmark entrance ${instance.id}`);
    if (
      !finitePoint(instance.position) ||
      !Number.isFinite(instance.rotation) ||
      !Number.isFinite(instance.scale) ||
      instance.scale <= 0 ||
      !validPolygons(instance.site)
    )
      errors.push(`Invalid landmark instance ${instance.id}`);
    for (const access of instance.accesses) {
      if (
        !access.entranceId ||
        access.points.length < 2 ||
        !access.points.every(finitePoint) ||
        !Number.isFinite(access.widthMeters) ||
        access.widthMeters <= 0 ||
        (access.target.kind !== "road" && access.target.kind !== "lane") ||
        !finitePoint(access.target.point)
      )
        errors.push(`Invalid landmark access ${instance.id}`);
      if (
        access.target.kind === "road" &&
        !document.featureGroups.some(group => group.kind === "road" && group.id === access.target.id)
      )
        errors.push(`Missing landmark road ${instance.id}`);
    }
  }
  return errors;
}

function validPolygons(polygons: LandmarkPolygon[]): boolean {
  return (
    Array.isArray(polygons) &&
    polygons.length > 0 &&
    polygons.every(
      p =>
        Array.isArray(p.outer) &&
        p.outer.length >= 3 &&
        p.outer.every(finitePoint) &&
        Array.isArray(p.holes) &&
        p.holes.every(h => h.length >= 3 && h.every(finitePoint))
    )
  );
}
