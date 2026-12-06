import { SHIP_DIMENSIONS } from "@/city-editor/data/ships";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { type HarborShore, planHarborOnShores } from "@/city-editor/generators/harborFabric";
import { type HarborWaterField, polygonHarborWaterField } from "@/city-editor/generators/harborNavigation";
import {
  allowedShipTypesForPeriod,
  isExplorationOrLater,
  type KnownPier,
  planShipsAtPiers
} from "@/city-editor/generators/harborShips";
import { convexInfillParts } from "@/city-editor/generators/lotGeometry";
import { corridor, plotArea } from "@/city-editor/generators/parcelGeometry";
import type { ParcelFrontage } from "@/city-editor/generators/parcelTypes";
import { makeRng } from "@/city-editor/generators/prng";
import { MOORED_SHIP_STATE } from "@/city-editor/generators/shipDisplayState";
import { normalizeShipType } from "@/city-editor/generators/ships";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { bridgeGeometry, nearestRoadAnchor } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { pointSegmentDistance, samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface, simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { validateVectorHarbor, vectorHarborWater, vectorPortWater } from "@/city-editor/generators/vector/harbor";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { HarborPreset } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorHarborPlan, VectorHarborShip } from "@/city-editor/types/vector/harbor";

export const GENERATED_HARBOR_ID = "harbor:generated";
/** Harbour water depth. The mesh editor falls back to 3 m where a cell gives none, yet moors galleons there; the
 * stored plan checks each hull's real draft (a galleon's is over 3 m), so a sea port's water is 6 m deep, as the
 * mesh editor's harbour fixtures (P5b). */
const SEA_DEPTH_METERS = 6;
/** A navigable river's channel: enough for the river barges that berth at its short bank piers (P5b-3). */
const RIVER_DEPTH_METERS = 3;
/** The mesh editor's flat quay height over the sea where land cells have no elevation (`flatSeaDropMeters`). */
const WATER_BELOW_QUAY_METERS = 1;
/** Shore chords about the length of a mesh editor's harbour cell edge, straight to within a deck's tolerance. */
const SHORE_CHORD = { min: 12, max: 60, deviation: 1.5 };
/** Land behind a shore that its quay, yard and crane may use (a harbour cell's depth). */
const SHORE_LAND_DEPTH = 40;
/** A shore this near a point where the land blocks could not be cut round the harbour is left out on a retry. */
const FAULT_RADIUS = 30;
/** Bank a river port lays its quays along, both banks together: a town's landing reach, not the whole river
 * through it, which would leave its central banks to yards instead of houses. */
const RIVER_QUAY_METERS = 120;

const area = (regions: VectorPolygon[]) => regions.reduce((n, r) => n + regionArea(r), 0);
const ring = (outer: Point[]): VectorPolygon => ({ outer, holes: [] });
const segments = (points: Point[], width: number): ParcelFrontage[] =>
  points.slice(1).flatMap((b, i) => {
    const a = points[i];
    return Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6 ? [{ a, b, widthMeters: width }] : [];
  });
const roadWidth = (road: VectorPath) => road.width.leftMeters + road.width.rightMeters;

/**
 * Convex pieces of a region for the planner's barrier test, which knows no holes: a region with holes (a closed
 * wall's ring) is first cut through each hole, so its convex pieces do not cover the town inside it.
 */
function solidParts(region: VectorPolygon, depth = 0): Point[][] {
  const hole = region.holes[0];
  if (!hole || depth > 8) return convexInfillParts(region.outer);
  const x = polygonCentroid(hole)[0],
    ys = region.outer.map(p => p[1]),
    xs = region.outer.map(p => p[0]),
    y0 = Math.min(...ys) - 1,
    y1 = Math.max(...ys) + 1,
    side = (a: number, b: number) =>
      ring([
        [a, y0],
        [b, y0],
        [b, y1],
        [a, y1]
      ]);
  return [side(Math.min(...xs) - 1, x), side(x, Math.max(...xs) + 1)].flatMap(box =>
    regionBoolean([region], [box], "intersection").flatMap(part => solidParts(part, depth + 1))
  );
}

/**
 * Each river's landing reach: its shores furthest downstream (along the river's path, source to mouth) until
 * `RIVER_QUAY_METERS` of bank, both banks together, after its `skip` furthest. Craft come up from the mouth or the
 * sea, and the quays then lie below the town's bridges. Sea shores are kept whole. Undefined once a river has no
 * shore left past `skip`.
 */
function riverLandings(doc: VectorCityDocument, shores: readonly HarborShore[], skip = 0) {
  // How far down its river a point lies: the station of the river path's nearest sample.
  const position = (river: string, p: Point) => {
    const path = doc.paths[river],
      points = path ? samplePath(path).map(q => q.point) : [];
    let station = 0,
      best = { at: 0, distance: Infinity };
    points.forEach((q, i) => {
      if (i) station += Math.hypot(q[0] - points[i - 1][0], q[1] - points[i - 1][1]);
      const distance = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (distance < best.distance) best = { at: station, distance };
    });
    return best.at;
  };
  const keep = new Set<HarborShore>(shores.filter(s => !s.riverId));
  for (const river of new Set(shores.flatMap(s => (s.riverId ? [s.riverId] : [])))) {
    const ranked = shores
      .filter(s => s.riverId === river)
      .map(s => ({ s, at: position(river, [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]) }))
      .sort((x, y) => y.at - x.at)
      .slice(skip);
    if (!ranked.length) return undefined;
    let length = 0;
    for (const { s } of ranked) {
      if (length > 0 && length + s.length > RIVER_QUAY_METERS) break;
      keep.add(s);
      length += s.length;
    }
  }
  return shores.filter(s => keep.has(s));
}

export type VectorHarborOutcome = { document: VectorCityDocument } | { failure: string };

/**
 * A sea harbour raised by the mesh editor's harbour and ship planners (`planHarborOnShores`, `planShipsAtPiers`) on
 * the meshless coast, instead of the harbour ward's cells (P5b): the coast within the town is cut into straight
 * shores of a harbour cell's length, each with the land behind it; the planner lays quays, yards, cranes, crane
 * quays, cargo piles and piers on them and links each quayside (quays that touch) to the nearest street, and ships
 * moor at the piers, at an anchorage and under the cranes. The plan is kept only when it validates as a fixed
 * harbour.
 */
export function raiseVectorHarbor(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  avoid: readonly Point[] = [],
  /** How far from the centre the shores may lie when the town has port land on a farther shore (P9g-1). */
  reachMeters = 0
): VectorHarborOutcome {
  try {
    return raise(doc, settings, avoid, reachMeters);
  } catch {
    // A polygon operation that fails on the coast leaves the town without a harbour, not without a skeleton.
    return { failure: "harbor-geometry" };
  }
}
function raise(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  avoid: readonly Point[],
  reachMeters: number
): VectorHarborOutcome {
  const site = doc.site;
  if (!site) return { failure: "harbor-site" };
  if (doc.environment?.harbor) return { failure: "harbor-exists" };
  if (doc.environment?.terrain) return { failure: "harbor-relief" };
  // A river port needs the river's fixed physical water, which the stored plan's navigation is checked against.
  const bodies = vectorHarborWater(doc);
  if (!bodies) return { failure: "harbor-river" };
  if (!bodies.length) return { failure: "harbor-no-sea" };
  const water = bodies.map(b => b.polygon),
    depthOf = (k: number) => (bodies[k].river ? RIVER_DEPTH_METERS : SEA_DEPTH_METERS),
    land = regionBoolean(site.domain, water, "difference"),
    onLand = (p: Point) => containsRegion(land, p),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    decks = Object.values(doc.connections.bridges).map(b =>
      ring(bridgeGeometry(doc, b, vectorWaterSurfaces(doc)).deck)
    ),
    blocked = [
      ...walls.map(pathSurface),
      ...decks,
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...Object.values(doc.regions).filter(r => r.kind === "reservation")
    ],
    roadSurfaces = roads.map(pathSurface),
    overlaps = (polygon: Point[], regions: VectorPolygon[]) =>
      polygon.length >= 3 && area(regionBoolean([ring(polygon)], regions, "intersection")) > 0.01;
  // The town reach: the outer wall, else the planned town radius (or 0.6 of the site's half width).
  const hub = site.center,
    reach = Math.max(
      ...walls.flatMap(w => samplePath(w).map(s => Math.hypot(s.point[0] - hub[0], s.point[1] - hub[1]))),
      site.descriptor?.frame.cityRadiusMeters ??
        0.6 * Math.min(...site.domain[0].outer.map(p => Math.max(Math.abs(p[0] - hub[0]), Math.abs(p[1] - hub[1])))),
      reachMeters
    );

  // Shores: straight chords of the sea outline where it meets the land, inside the town reach.
  const found: HarborShore[] = [],
    lands = new Map<string, Point[]>(),
    waterIds: string[] = [];
  const served = vectorPortWater(doc);
  bodies.forEach(({ polygon: sea, river }, k) => {
    // A water whose port toggle is off keeps its navigation but takes no quay.
    if (!served(river)) return;
    const waterId = `harbor-water:${k}`,
      // Long straight edges are split so no shore runs longer than a harbour cell's edge.
      outline = sea.outer.flatMap((a, i) => {
        const b = sea.outer[(i + 1) % sea.outer.length],
          parts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (SHORE_CHORD.max / 2)));
        return Array.from(
          { length: parts },
          (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]
        );
      }),
      n = outline.length,
      coastal = outline.map((a, i) => {
        const b = outline[(i + 1) % n],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 1e-6) return false;
        const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
        return [1, -1].some(s => onLand([mid[0] + normal[0] * s, mid[1] + normal[1] * s]));
      });
    if (!coastal.some(Boolean)) return;
    waterIds[k] = waterId;
    // Start the walk on a dry edge so no coastal run is split across the seam.
    const first = coastal.every(Boolean) ? 0 : (coastal.findIndex(c => !c) + 1) % n;
    let i = first,
      steps = 0;
    while (steps < n) {
      if (!coastal[i % n]) {
        i++;
        steps++;
        continue;
      }
      let j = i + 1;
      for (let next = i + 1; next - i <= n && coastal[(next - 1) % n]; next++) {
        const a = outline[i % n],
          b = outline[next % n],
          length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length > SHORE_CHORD.max) break;
        let straight = true;
        for (let m = i + 1; m < next && straight; m++)
          straight = pointSegmentDistance(outline[m % n], a, b) <= SHORE_CHORD.deviation;
        if (!straight) break;
        j = next;
      }
      const a = outline[i % n],
        b = outline[j % n],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]),
        mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      steps += j - i;
      i = j;
      if (
        length < SHORE_CHORD.min ||
        Math.hypot(mid[0] - hub[0], mid[1] - hub[1]) > reach ||
        avoid.some(p => pointSegmentDistance(p, a, b) < FAULT_RADIUS)
      )
        continue;
      let inward: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
      if (!onLand([mid[0] + inward[0], mid[1] + inward[1]])) inward = [-inward[0], -inward[1]];
      if (!onLand([mid[0] + inward[0], mid[1] + inward[1]])) continue;
      const back = (p: Point): Point => [p[0] + inward[0] * SHORE_LAND_DEPTH, p[1] + inward[1] * SHORE_LAND_DEPTH],
        // The shore's land: the strip behind it, cut to the dry site and to the piece at the shore.
        piece = regionBoolean([ring([a, b, back(b), back(a)])], land, "intersection").find(
          r => !r.holes.length && containsRegion([r], [mid[0] + inward[0] * 1.2, mid[1] + inward[1] * 1.2])
        );
      if (!piece || !simpleContour(piece.outer, true)) continue;
      const id = `shore:${k}:${found.length}`,
        landId = `harbor-land:${found.length}`;
      lands.set(landId, piece.outer);
      // A river shore takes the planner's short bank piers (a quarter of the channel) and barges.
      found.push({
        id,
        landId,
        waterId,
        ...(river ? { riverId: river } : {}),
        a,
        b,
        inward,
        length,
        depth: depthOf(k),
        water: outline
      });
    }
  });
  if (!found.length) return { failure: "harbor-no-shore" };

  const streets = roads.flatMap(r =>
      segments(
        samplePath(r).map(s => s.point),
        roadWidth(r)
      )
    ),
    period = doc.context.historicalPeriod ?? "ageOfExploration",
    extent = doc.frame.extentMeters,
    navigationMasks = (minimumDepth = 0) => [
      ...land.map(polygon => ({ polygon, water: false })),
      ...water.map((polygon, k) => ({ polygon, water: depthOf(k) >= minimumDepth }))
    ],
    waterField = (minimumDepth = 0, obstacles: readonly Point[][] = []): HarborWaterField =>
      polygonHarborWaterField(
        extent,
        true,
        [...navigationMasks(minimumDepth), ...obstacles.map(o => ({ polygon: ring(o), water: false }))],
        true
      );
  let field: HarborWaterField | undefined;
  // A port with a merchants' compound, a storehouse or docks has the wide quays of a warehouse port, as in the mesh
  // editor (port-freight-queue-and-warehouses.md §6.2); the cargo its warehouses cannot hold waits on the yards.
  const warehouse = site.descriptor?.economy?.portWarehouse,
    preset: HarborPreset =
      warehouse?.layout === "compound" || warehouse?.layout === "stateStore" || warehouse?.layout === "dock"
        ? "warehouse"
        : "dense",
    // A river port's quay runs along the whole bank of its land, not only where it berths (the mesh editor's bank
    // spaces, P9g-2): a 12 m strip 6 m in from each stretch of its river's bank beside the land.
    // On natural relief each quay lies level at its own height; a bank strip joining them would step between them.
    bankSpacesOf = (shores: HarborShore[]) =>
      doc.environment?.relief
        ? []
        : shores
            .filter(s => s.riverId)
            .flatMap(shore => {
              const piece = lands.get(shore.landId),
                body = bodies.find(b => b.river === shore.riverId);
              if (!piece || !body) return [];
              const outline = body.polygon.outer;
              return outline.flatMap((a, i) => {
                const b = outline[(i + 1) % outline.length],
                  length = Math.hypot(b[0] - a[0], b[1] - a[1]);
                if (length < 1) return [];
                const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
                let inward: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
                if (pointInPolygon([mid[0] + inward[0], mid[1] + inward[1]], outline))
                  inward = [-inward[0], -inward[1]];
                // Only the bank beside this shore's land.
                if (![a, mid, b].some(p => pointInPolygon([p[0] + inward[0] * 3, p[1] + inward[1] * 3], piece)))
                  return [];
                const shift = (p: Point): Point => [p[0] + inward[0] * 6, p[1] + inward[1] * 6];
                return [
                  {
                    shore: { ...shore, id: `${shore.id}:bank:${i}`, a, b, inward, length, depth: 1 },
                    polygon: corridor(shift(a), shift(b), 12)
                  }
                ];
              });
            });
  const planOn = (shores: HarborShore[]) => {
    const plan = planHarborOnShores({
      shores,
      bankSpaces: bankSpacesOf(shores),
      streets,
      throughStreets: streets,
      barriers: blocked.flatMap(solidParts),
      keepOff: roadSurfaces.flatMap(solidParts),
      // Harbour spaces keep off the streets; the cart path to a street stops at its kerb.
      isFree: polygon => !overlaps(polygon, blocked) && !overlaps(polygon, roadSurfaces),
      pathIsFree: (from, to) => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]),
          kerb =
            Math.max(...streets.map(s => (pointSegmentDistance(to, s.a, s.b) < 0.01 ? s.widthMeters / 2 : 0))) + 0.3;
        if (length <= kerb) return true;
        const end: Point = [to[0] - ((to[0] - from[0]) / length) * kerb, to[1] - ((to[1] - from[1]) / length) * kerb];
        const path = corridor(from, end, 3, 0);
        return !overlaps(path, blocked) && !overlaps(path, roadSurfaces);
      },
      period,
      extentMeters: extent,
      landPolygon: id => lands.get(id),
      rootIsDry: (id, root) => {
        const polygon = lands.get(id);
        return !!polygon && pointInPolygon(root, polygon) && onLand(root);
      },
      connectable: p => onLand(p) && !containsRegion(blocked, p),
      preset: () => preset,
      flatSite: () => true,
      waterBelowQuay: WATER_BELOW_QUAY_METERS,
      // Sea-going ships unload at a crane on the sea, not on the river.
      cargoWater: shore => !shore.riverId,
      waterField: () => (field ??= waterField()),
      // Touching quays are one quayside, a street in itself: one cart path links it to the town's streets, so no
      // row of parallel paths runs inland from each quay (every shore here has its own land).
      sharedQuayAccess: true,
      ...(warehouse ? { warehouse } : {})
    });

    // The quay paths that end on a street are the harbour's accesses.
    const accesses: VectorHarborPlan["accesses"] = plan.frontages
      .flatMap(f => {
        if (f.widthMeters !== 3) return [];
        const hit = roads
          .map(path => {
            const anchor: CurveAnchor = nearestRoadAnchor(path, f.b),
              target = evaluateAnchor(path, anchor);
            return { anchor, target, distance: Math.hypot(target[0] - f.b[0], target[1] - f.b[1]) };
          })
          .sort((x, y) => x.distance - y.distance)[0];
        return hit && hit.distance <= 0.05
          ? [{ points: [f.a, hit.target], widthMeters: f.widthMeters, road: hit.anchor }]
          : [];
      })
      .map((a, i) => ({ id: `harbor-access:${i}`, ...a }));
    return { plan, accesses };
  };
  // A river's landing reach is its furthest-downstream bank. Where no quay there reaches a street (the reach often
  // lies where the town wall or a bridge meets the river, with only the main roads laid yet), it moves up the river
  // a shore at a time.
  let shores: HarborShore[] = [],
    plan: ReturnType<typeof planOn>["plan"] | undefined,
    accesses: VectorHarborPlan["accesses"] = [];
  for (let skip = 0; !accesses.length; skip++) {
    const reach = riverLandings(doc, found, skip);
    if (!reach?.length) break;
    shores = reach;
    ({ plan, accesses } = planOn(shores));
    if (!found.some(s => s.riverId)) break;
  }
  if (!plan || !accesses.length) return { failure: "harbor-road-access" };

  const usedLands = new Set([
    ...plan.spaces.map(s => s.faceId),
    ...plan.piers.flatMap(p => (p.landFaceId ? [p.landFaceId] : [])),
    ...(plan.cargoQuays ?? []).map(q => q.landFaceId)
  ]);
  const knownPiers: KnownPier[] = plan.piers.flatMap(p => {
    if (!p.start || !p.end || !p.width) return [];
    const length = Math.hypot(p.end[0] - p.start[0], p.end[1] - p.start[1]);
    // A river pier reaches only a quarter of the channel and can be shorter than a sea pier's 5 m; its barge
    // lies along the bank beside it (the planner turns a river hull parallel to the shore), so it still berths.
    if (length < (p.riverId ? 1 : 5)) return [];
    const dir: Point = [(p.end[0] - p.start[0]) / length, (p.end[1] - p.start[1]) / length];
    return [
      {
        id: p.id,
        landFaceId: p.landFaceId,
        waterFaceId: p.waterFaceId,
        ...(p.riverId ? { riverId: p.riverId } : {}),
        water: shores.find(s => s.landId === p.landFaceId)?.water,
        depth: p.depth,
        start: p.start,
        end: p.end,
        length,
        width: p.width,
        dir,
        normal: [-dir[1], dir[0]],
        polygon: p.polygon
      }
    ];
  });
  const seaLand = [...usedLands].find(id => shores.some(s => s.landId === id && !s.riverId)),
    firstLand = seaLand ? lands.get(seaLand) : undefined,
    crossingLines = [
      ...streets.map(s => ({ a: s.a, b: s.b, halfWidth: s.widthMeters / 2 })),
      ...decks.flatMap(d => segments([...d.outer, d.outer[0]], 0).map(s => ({ a: s.a, b: s.b, halfWidth: 0.5 })))
    ];
  const elements = planShipsAtPiers({
    piers: knownPiers,
    rng: makeRng(`${settings.seed}:harbor-ships:ships`),
    exploration: isExplorationOrLater(period),
    typesForWater: () => allowedShipTypesForPeriod(period),
    waterField,
    waterPolygons: new Map(water.flatMap((s, k) => (waterIds[k] ? [[waterIds[k], s.outer] as [string, Point[]]] : []))),
    landPolygons: land.map(l => l.outer),
    physicalWater: water.map(w => w.outer),
    crossingLines,
    // Only a sea port has a roadstead.
    ...(seaLand && firstLand
      ? {
          anchorage: {
            landId: seaLand,
            center: polygonCentroid(firstLand),
            sea: id => !bodies[waterIds.indexOf(id)]?.river,
            depth: id => depthOf(waterIds.indexOf(id))
          }
        }
      : {}),
    harborPiers: plan.piers.map(p => p.polygon),
    cargoQuays: plan.cargoQuays ?? [],
    cargoWater: () => true,
    waterDepth: id => depthOf(waterIds.indexOf(id)),
    fixedShips: []
  });
  const ships: VectorHarborShip[] = elements.flatMap(e => {
    const waterId = e.faceIds[0],
      landId = e.harborFaceId;
    if (!e.point || !waterId || !landId) return [];
    const type = normalizeShipType(e.shipType);
    return [
      {
        id: `harbor-ship:${e.id.replace(/^gc:/, "")}`,
        type,
        point: e.point,
        rotation: e.rotation ?? 0,
        length: e.sizeMeters ?? SHIP_DIMENSIONS[type].defaultSizeMeters,
        state: { ...MOORED_SHIP_STATE, ...e.shipState },
        landId,
        waterId,
        ...(e.harborOperation
          ? {
              cargo: {
                ...e.harborOperation,
                ...(e.harborOperation.sourceShipId
                  ? { sourceShipId: `harbor-ship:${e.harborOperation.sourceShipId.replace(/^gc:/, "")}` }
                  : {})
              }
            }
          : {})
      }
    ];
  });
  for (const s of ships) usedLands.add(s.landId);

  const harbor: VectorHarborPlan = {
    id: GENERATED_HARBOR_ID,
    editPolicy: "fixed",
    navigation: {
      extentMeters: extent,
      initialWater: true,
      openBoundary: true,
      land,
      water,
      depths: water.map((polygon, i) => ({
        id: `harbor-water:${i}`,
        polygon,
        depthMeters: depthOf(i),
        levelMeters: -WATER_BELOW_QUAY_METERS
      }))
    },
    lands: [...lands].filter(([id]) => usedLands.has(id)).map(([id, outer]) => ({ id, polygon: ring(outer) })),
    spaces: plan.spaces.flatMap(s =>
      (s.kind === "quay" || s.kind === "loading-yard") && plotArea(s.polygon) > 1 && simpleContour(s.polygon, true)
        ? [{ id: s.id, landId: s.faceId, kind: s.kind, polygon: ring(s.polygon) }]
        : []
    ),
    frontages: plan.frontages.map(f => ({
      a: f.a,
      b: f.b,
      widthMeters: f.widthMeters,
      ...(f.cargo ? { cargo: true } : {})
    })),
    accesses,
    piers: plan.piers.map(p => ({
      id: p.id,
      landId: p.landFaceId!,
      waterId: p.waterFaceId,
      polygon: ring(p.polygon),
      depthMeters: p.depth
    })),
    cranes: plan.cranes,
    quays: (plan.cargoQuays ?? []).map(({ landFaceId, waterFaceId, ...q }) => ({
      ...q,
      landId: landFaceId,
      waterId: waterFaceId
    })),
    cargoPiles: plan.cargoPiles,
    ships
  };
  const withHarbor = (h: VectorHarborPlan): VectorCityDocument => ({
    ...doc,
    environment: { features: {}, hidden: [], ...doc.environment, harbor: h }
  });
  let next = withHarbor(harbor),
    errors = validateVectorHarbor(next);
  // A ship the stored plan cannot re-solve (a crane berth or a channel) is left out rather than the harbour.
  if (errors.some(e => e.startsWith("harbor:ships"))) {
    const kept: VectorHarborShip[] = [];
    for (const ship of ships.filter(s => !s.cargo?.sourceShipId)) {
      const trial = withHarbor({ ...harbor, ships: [...kept, ship] });
      if (!validateVectorHarbor(trial).length) kept.push(ship);
    }
    for (const ship of ships.filter(s => s.cargo?.sourceShipId)) {
      const trial = withHarbor({ ...harbor, ships: [...kept, ship] });
      if (!validateVectorHarbor(trial).length) kept.push(ship);
    }
    next = withHarbor({ ...harbor, ships: kept });
    errors = validateVectorHarbor(next);
  }
  if (errors.length) return { failure: errors[0] };
  return { document: next };
}
