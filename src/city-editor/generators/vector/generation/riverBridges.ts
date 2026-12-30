import { pointInPolygon, segmentsIntersect } from "@/city-editor/generators/geom";
import { mapDocumentAnchors } from "@/city-editor/generators/vector/editing/anchors";
import { joinVectorGenerationAnchors, proposeSquareBridge } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { evaluateAnchor, pathIsClosed } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { bridgeGeometry, distance, unit } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, regionBoolean, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { densify } from "@/city-editor/generators/vector/geometry/rings";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater, vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGeneration, VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { fortKeepsToItsBank } from "./castleChoice";
import { isFerryRiver, riverBridgeStructure } from "./ferries";
import { roadEndpoints } from "./roadPorts";
import { vectorSettlementGroupOf } from "./settlementGroup";
import { addTownDitch, isTownDitch } from "./townMoat";
import { isTownMoatId } from "./townMoatIds";
import { TOWN_WALL_ID } from "./townWallOutlines";
import { gateWall, wallCrossingsFit } from "./wallCrossings";

/** A town bridge over every river of the site that has none, as near the centre as one crosses squarely. `before`: the
 * paths the generation was given. */
export function bridgeRivers(
  doc: VectorCityDocument,
  settings: VectorGenerationSettings,
  before: ReadonlySet<string>,
  diagnostics: VectorGeneration["diagnostics"]
): VectorCityDocument {
  const center = doc.site!.center;
  let bridgeNumber = 0;
  for (const river of Object.values(doc.paths).filter(p => p.role === "river" && !isTownMoatId(p.id))) {
    // A bastioned town's routes bridge the river out beyond the works (P9h-4): the town still needs its own bridge.
    const fortress = !!Object.keys(doc.environment?.defenses ?? {}).length;
    if (
      Object.values(doc.connections.bridges).some(
        b =>
          b.riverAnchor?.pathId === river.id &&
          (!fortress || containsRegion(doc.site!.domain, evaluateAnchor(river, b.riverAnchor)))
      )
    )
      continue;
    // A river FMG crosses by ferry has no bridge of the period; its roads end at ferry landings (P5b-4).
    if (isFerryRiver(doc, river)) continue;
    // A fort keeping to its own bank builds no bridge of its own (`fortKeepsToItsBank`).
    if (fortKeepsToItsBank(vectorSettlementGroupOf(settings) === "fort", doc.site)) continue;
    const samples = samplePath(river).filter(s => containsRegion(doc.site!.domain, s.point));
    const candidate = samples.sort((a, b) => distance(a.point, center) - distance(b.point, center))[0];
    // Linear paths need interior candidates too; samples intentionally do not densify straight source segments.
    let anchors = candidate ? [candidate.anchor] : [];
    if (river.source.kind === "curve") {
      const candidates = river.source.segments
        .flatMap(s => Array.from({ length: 17 }, (_, i) => ({ pathId: river.id, segmentId: s.id, t: i / 16 })))
        .filter(a => containsRegion(doc.site!.domain, evaluateAnchor(river, a)))
        .sort((a, b) => distance(evaluateAnchor(river, a), center) - distance(evaluateAnchor(river, b), center));
      if (candidates.length) anchors = candidates;
    }
    if (!anchors.length) continue;
    // A river that runs outside the town's closed wall: its bridge is of use only with a road through a gate to it.
    const outside = riverOutsideWall(doc, river),
      stranded = outside && strandedRoad(doc, river, center);
    if (stranded)
      anchors = [...anchors].sort(
        (a, b) =>
          distance(evaluateAnchor(river, a), stranded.crossing) - distance(evaluateAnchor(river, b), stranded.crossing)
      );
    try {
      // Nearest the centre first; where a meander bends too tightly there for a square bridge, the next places
      // along it in turn (docs/plan/ce-outskirts-workshop-sizes.md §8.23).
      let failure: unknown;
      let bridged: VectorCityDocument | undefined;
      for (const anchor of anchors) {
        try {
          const proposed = proposeSquareBridge(
            doc,
            anchor,
            settings.roadWidthMeters,
            settings.roadWidthMeters / 2 + settings.clearanceMeters + 2,
            riverBridgeStructure(doc)
          );
          bridged = outside ? roadThroughGate(proposed, doc, settings, outside, stranded?.end) : proposed;
          break;
        } catch (error) {
          failure ??= error;
        }
      }
      if (!bridged) throw failure;
      doc = bridged;
      const created = Object.values(doc.connections.bridges).find(
        b => !before.has(b.roadPathId) && !b.roadPathId.startsWith("auto-bridge-road:")
      );
      if (created) {
        const oldId = created.roadPathId;
        let newId = `auto-bridge-road:${bridgeNumber++}`;
        while (Object.hasOwn(doc.paths, newId)) newId = `auto-bridge-road:${bridgeNumber++}`;
        doc.paths[newId] = { ...doc.paths[oldId], id: newId };
        delete doc.paths[oldId];
        mapDocumentAnchors(doc, a => (a.pathId === oldId ? { ...a, pathId: newId } : a));
        for (const edge of Object.values(doc.connections.edges)) if (edge.pathId === oldId) edge.pathId = newId;
        created.roadPathId = newId;
      }
    } catch {
      diagnostics.push({ code: "bridge-unavailable", entityId: river.id, severity: "warning" });
    }
  }
  return doc;
}
/** The ring of the town's closed outer wall, where the river nowhere runs inside it. */
function riverOutsideWall(doc: VectorCityDocument, river: VectorPath): Point[] | undefined {
  const wall = doc.paths[TOWN_WALL_ID];
  if (!wall || !pathIsClosed(wall)) return undefined;
  const ring = samplePath(wall).map(s => s.point),
    course = densify(
      samplePath(river).map(s => s.point),
      8
    );
  return course.some(p => pointInPolygon(p, ring)) ? undefined : ring;
}

/** An approach that ends across the river from the town, and where its way on to the centre meets the river. */
function strandedRoad(doc: VectorCityDocument, river: VectorPath, center: Point) {
  const course = samplePath(river).map(s => s.point);
  for (const road of Object.values(doc.paths)) {
    if (road.role !== "road" || pathIsClosed(road)) continue;
    const end = roadEndpoints(road).sort(
        (a, b) => distance(evaluateAnchor(road, a), center) - distance(evaluateAnchor(road, b), center)
      )[0],
      from = evaluateAnchor(road, end),
      i = course.findIndex((q, k) => k > 0 && segmentsIntersect(from, center, course[k - 1], q));
    // A road that crosses the river itself reaches the town over a bridge of its own.
    if (i > 0 && !pathIntersections(road, river).length)
      return { end, crossing: lineMeeting(from, center, course[i - 1], course[i]) };
  }
  return undefined;
}

/** Where the line through `a` and `b` meets the one through `c` and `d`. */
function lineMeeting(a: Point, b: Point, c: Point, d: Point): Point {
  const r: Point = [b[0] - a[0], b[1] - a[1]],
    s: Point = [d[0] - c[0], d[1] - c[1]],
    t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / (r[0] * s[1] - r[1] * s[0]);
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

/** The farthest a bridge outside the wall stands from its gate. */
const BRIDGE_GATE_REACH_METERS = 120;

/**
 * The new bridge of `proposed` led straight on through a gate of its own into the town, and on its far side to the
 * approach left there (`stranded`). Throws where the wall takes no gate at that place, or something stands in the way.
 */
function roadThroughGate(
  proposed: VectorCityDocument,
  before: VectorCityDocument,
  settings: VectorGenerationSettings,
  ring: Point[],
  stranded: CurveAnchor | undefined
): VectorCityDocument {
  let doc = proposed;
  const center = doc.site!.center,
    bridge = Object.values(doc.connections.bridges).find(b => !before.connections.bridges[b.id])!,
    road = doc.paths[bridge.roadPathId],
    [near, far] = roadEndpoints(road).sort(
      (a, b) => distance(evaluateAnchor(road, a), center) - distance(evaluateAnchor(road, b), center)
    ),
    from = evaluateAnchor(road, near),
    back = evaluateAnchor(road, far),
    dir = unit([from[0] - back[0], from[1] - back[1]]),
    along = (d: number): Point => [from[0] + dir[0] * d, from[1] + dir[1] * d],
    wall = doc.paths[TOWN_WALL_ID],
    inset = wall.width.leftMeters + wall.width.rightMeters + settings.clearanceMeters + settings.roadWidthMeters;
  let reach = 0;
  while (reach < BRIDGE_GATE_REACH_METERS && !pointInPolygon(along(reach), ring)) reach += 1;
  if (reach >= BRIDGE_GATE_REACH_METERS || !pointInPolygon(along(reach + inset), ring)) throw new Error("bridge-gate");
  const blocked = [
    ...allVectorWater(doc),
    ...featureReservations(doc),
    ...Object.values(doc.regions).filter(r => r.kind === "reservation")
  ];
  const lay = (points: [Point, Point], join: (id: string) => CurveAnchor[][]) => {
    let number = 0;
    while (Object.hasOwn(doc.paths, `auto-bridge-approach:${number}`)) number++;
    const id = `auto-bridge-approach:${number}`,
      half = settings.roadWidthMeters / 2,
      path: VectorPath = {
        id,
        revision: 0,
        role: "road",
        origin: "automatic",
        editPolicy: "editable",
        source: curveSource(points, "polyline", false),
        width: { leftMeters: half, rightMeters: half, stations: [] }
      };
    if (regionsOverlap([pathSurface(path)], blocked, 1e-5)) throw new Error("bridge-gate");
    doc.paths[id] = path;
    for (const anchors of join(id)) joinVectorGenerationAnchors(doc, anchors);
    return path;
  };
  const inward = lay([from, along(reach + inset)], id => [[near, { pathId: id, segmentId: "segment:0", t: 0 }]]);
  // The gate stands on a straight run of the wall, clear of its other gates.
  const others = Object.values(doc.paths).filter(
    p => p.id !== inward.id && (p.role === "road" || p.role === "river") && pathIntersections(wall, p).length
  );
  if (!wallCrossingsFit(wall, [inward, ...others], settings)) throw new Error("bridge-gate");
  if (stranded) {
    const end = evaluateAnchor(doc.paths[stranded.pathId], stranded);
    if (distance(end, back) > 1)
      lay([back, end], id => [
        [far, { pathId: id, segmentId: "segment:0", t: 0 }],
        [stranded, { pathId: id, segmentId: "segment:0", t: 1 }]
      ]);
  }
  doc = gateWall(doc, TOWN_WALL_ID, settings);
  // The dry ditch leaves a causeway for the new road.
  return doc.environment?.relief?.earthworks.some(isTownDitch) ? addTownDitch(doc, TOWN_WALL_ID) : doc;
}

/** Throws where a road enters water off a bridge's deck. */
export function assertRoadsBridged(doc: VectorCityDocument) {
  const waters = allVectorWater(doc),
    decks = Object.values(doc.connections.bridges).map(b => ({
      outer: bridgeGeometry(doc, b, vectorWaterSurfaces(doc)).deck,
      holes: []
    }));
  for (const road of Object.values(doc.paths).filter(p => p.role === "road")) {
    const inDomain = regionBoolean([pathSurface(road)], doc.site!.domain, "intersection");
    const exposed = regionBoolean(inDomain, decks, "difference");
    if (regionsOverlap(exposed, waters, 1e-5)) throw new Error(`unbridged-road:${road.id}`);
  }
}
