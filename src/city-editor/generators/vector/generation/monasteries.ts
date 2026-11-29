import { getUrbanDwellings } from "../../../../utils/urbanDwellings";
import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import type { VectorBlock, VectorPolygon } from "../../../types/vector/generation";
import { MONASTERY_NAMES, monasteryCountFor, monasteryKindsFor } from "../../aerialLandmarks";
import { facilityMonasteryKinds, requestedFacilityCounts } from "../../facilitySettings";
import { bufferPolygon, convexHull, nearestOnPolyline, pointInPolygon, polygonArea, polygonCentroid } from "../../geom";
import { fitMonastery, type Monastery } from "../../monasteryLayout";
import { makeRng } from "../../prng";
import { featureReservations } from "../environmentState";
import { pathIsClosed } from "../geometry/curves";
import { regionArea, regionBoolean, regionsExceed, regionsOverlap } from "../geometry/regions";
import { pointSegmentDistance, samplePath } from "../geometry/sampling";
import { pathSurface } from "../geometry/surfaces";
import { allVectorWater } from "../geometry/water";
import { validateVectorMonasteries } from "../monastery";
import { vectorOccupiedSites } from "../occupancy";

/** The mesh editor's precinct rules (`aerialLandmarks.ts`): a block pulled back from its streets and big enough. */
const STREET_VERGE = 1.8;
const MIN_BLOCK_AREA = 3600;
/** A walled town's abbey stands outside the walls (P9i-1). Where the site has no land block there, it takes a piece
 * beside an approach road, this long along the road and this deep, every `ROADSIDE_STEP_METERS`; the site grows to
 * take it, as it takes the guild yards and inns. The mesh editor's outskirts cells are about this size. */
const ROADSIDE_PIECES: [number, number][] = [
  [124, 92],
  [100, 78]
];
const ROADSIDE_STEP_METERS = 20;
/** The mesh editor's glacis clearance for works outside the walls (`clearsGlacis`). */
const GLACIS_CLEARANCE = 10;
/** Half the width of the ground joining a precinct laid beyond the site to its road, about the gatehouse's. */
const APRON_HALF_METERS = 4;

const ring = (outer: Point[]): VectorPolygon => ({ outer, holes: [] });
const hits = (polygon: Point[], regions: VectorPolygon[], grow = 0) =>
  regionsOverlap(
    [
      ring(
        grow
          ? bufferPolygon(
              polygon,
              polygon.map(() => -grow)
            )
          : polygon
      )
    ],
    regions,
    1e-3
  );

/**
 * Religious houses by the mesh editor's rules (P6c): the faith and period found abbeys, friaries or Orthodox
 * monasteries, as many as the town's size calls for; each takes the best land block for `fitMonastery`'s precinct
 * (church on the nearest street, cloister or courtyard behind it). A friary stands inside the walls some 150 m from a
 * gate, a walled town's abbey outside them; precincts stay 140 m apart. A walled town's abbey may take a piece of land
 * beside an approach road beyond the walls, and the site grows to take its precinct (P9i-1).
 */
export function raiseVectorMonasteries(
  doc: VectorCityDocument,
  blocks: VectorBlock[]
): { document: VectorCityDocument; wanted: number } {
  const site = doc.site!,
    period = doc.context.historicalPeriod,
    walls = Object.values(doc.paths).filter(p => p.role === "wall"),
    outerWall = walls.find(w => pathIsClosed(w) && !w.id.includes("inner")),
    walled = !!outerWall,
    // The counts set in the city settings replace the automatic ones kind by kind (P9i-2).
    kinds = facilityMonasteryKinds(
      monasteryKindsFor(site.descriptor?.civilization?.faith, period, walled).slice(
        0,
        monasteryCountFor(getUrbanDwellings(doc.context.targetPopulation ?? 0), period)
      ),
      requestedFacilityCounts(doc.context.requestedSettings)
    );
  if (!kinds.length) return { document: doc, wanted: 0 };
  const town = outerWall
      ? samplePath(outerWall).map(s => s.point)
      : site.domain.reduce((a, b) => (regionArea(b) > regionArea(a) ? b : a)).outer,
    townDistance = (p: Point) =>
      Math.min(...town.map((a, i) => pointSegmentDistance(p, a, town[(i + 1) % town.length]))),
    gates = Object.values(doc.connections.gates)
      .map(g => doc.connections.nodes[g.nodeId]?.position)
      .filter(Boolean),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    roadLines = roads.map(r => ({
      line: samplePath(r).map(s => s.point),
      half: Math.max(r.width.leftMeters, r.width.rightMeters)
    })),
    nearestRoad = (p: Point) =>
      Math.min(
        ...roadLines.flatMap(({ line, half }) =>
          line.slice(1).map((b, i) => pointSegmentDistance(p, line[i], b) - half)
        )
      ),
    water = allVectorWater(doc),
    blocked: VectorPolygon[] = [
      ...featureReservations(doc),
      ...vectorOccupiedSites(doc, "reserved"),
      ...walls.map(pathSurface)
    ],
    roadSurfaces = roads.map(pathSurface),
    rng = makeRng(`${doc.recipe.seed}:monastery`);
  // Land blocks a precinct can fill, pulled back from their streets.
  const candidates = blocks.flatMap(b => {
    if (b.holes.length || Math.abs(polygonArea(b.outer)) < MIN_BLOCK_AREA * 1.2) return [];
    if (Math.abs(polygonArea(b.outer)) < 0.82 * Math.abs(polygonArea(convexHull(b.outer)))) return [];
    const pulled = bufferPolygon(
      b.outer,
      b.outer.map(() => STREET_VERGE)
    );
    if (pulled.length < 3 || Math.abs(polygonArea(pulled)) < MIN_BLOCK_AREA) return [];
    return [{ id: b.id, ring: pulled, centre: polygonCentroid(pulled), roadside: false }];
  });
  // Pieces beside the approach roads beyond the walls, for the abbey of a walled town.
  const half = doc.frame.extentMeters / 2,
    wallSurfaces = walls.map(pathSurface);
  if (outerWall && kinds.includes("abbey"))
    for (const road of roads) {
      const line = samplePath(road).map(s => s.point),
        roadHalf = Math.max(road.width.leftMeters, road.width.rightMeters);
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1],
          b = line[i],
          span = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (span < 1e-6) continue;
        const u: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
        for (let t = 0; t < span; t += ROADSIDE_STEP_METERS) {
          const p: Point = [a[0] + u[0] * t, a[1] + u[1] * t];
          if (pointInPolygon(p, town) || townDistance(p) > 280) continue;
          for (const [length, depth] of ROADSIDE_PIECES)
            for (const side of [1, -1]) {
              const v: Point = [-u[1] * side, u[0] * side],
                near = roadHalf + STREET_VERGE + 0.5,
                corner = (du: number, dv: number): Point => [
                  p[0] + u[0] * du + v[0] * dv,
                  p[1] + u[1] * du + v[1] * dv
                ],
                square = [
                  corner(-length / 2, near),
                  corner(length / 2, near),
                  corner(length / 2, near + depth),
                  corner(-length / 2, near + depth)
                ],
                outer = polygonArea(square) < 0 ? square.reverse() : square;
              if (outer.some(q => Math.abs(q[0]) > half - 10 || Math.abs(q[1]) > half - 10)) continue;
              candidates.push({
                id: `roadside:${road.id}:${i}:${t}:${length}:${side}`,
                ring: outer,
                centre: polygonCentroid(outer),
                roadside: true
              });
            }
        }
      }
    }
  const houses: Record<string, Monastery> = {};
  kinds.forEach((kind, index) => {
    const outside = kind === "abbey" && walled;
    let best: { score: number; monastery: Monastery } | undefined;
    for (const block of candidates) {
      if (block.roadside && !outside) continue;
      const inside = !outerWall || pointInPolygon(block.centre, town),
        edge = townDistance(block.centre);
      if (outside ? inside || edge < 40 || edge > 280 : !inside || edge < 25) continue;
      if (Object.values(houses).some(m => Math.hypot(m.gate[0] - block.centre[0], m.gate[1] - block.centre[1]) < 140))
        continue;
      const nearGate = gates.length
        ? Math.min(...gates.map(g => Math.hypot(g![0] - block.centre[0], g![1] - block.centre[1])))
        : 0;
      if (kind === "friary" && gates.length && (nearGate < 50 || nearGate > 340)) continue;
      const distances = block.ring.map((a, i) => {
          const b = block.ring[(i + 1) % block.ring.length];
          return nearestRoad([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        }),
        nearest = Math.min(...distances),
        frontEdges = distances.flatMap((d, i) => (d <= nearest + 8 ? [i] : []));
      const fit = fitMonastery({
        kind,
        id: `monastery:${index}`,
        faceId: block.id,
        ring: block.ring,
        rng: makeRng(`${block.id}:${kind}:${index}`),
        frontEdges,
        margin: outside ? 22 : 8
      });
      if (!fit) continue;
      const precinct = fit.monastery.precinct;
      if (
        hits(precinct, water, 3) ||
        hits(precinct, roadSurfaces) ||
        hits(precinct, blocked) ||
        Object.values(houses).some(m => hits(precinct, [ring(m.precinct)])) ||
        (outside && hits(precinct, wallSurfaces, GLACIS_CLEARANCE)) ||
        (!block.roadside && regionsExceed([ring(precinct)], site.domain, 1))
      )
        continue;
      const score =
        fit.scale * 8 -
        Math.abs(fit.looseness - 1.9) * 0.7 -
        Math.min(nearest, 60) * 0.03 -
        (kind === "friary" && gates.length ? Math.abs(nearGate - 150) * 0.008 : 0) -
        (outside ? Math.abs(edge - 110) * 0.01 : 0) +
        rng() * 0.4;
      if (!best || score > best.score) best = { score, monastery: fit.monastery };
    }
    if (!best) return;
    best.monastery.name = `${MONASTERY_NAMES[kind]} #${index + 1}`;
    houses[best.monastery.id] = best.monastery;
  });
  if (!Object.keys(houses).length) return { document: doc, wanted: kinds.length };
  // The site takes in a precinct laid beyond it, and the ground from its gate out to the road.
  const beyond = Object.values(houses)
    .filter(m => regionsExceed([ring(m.precinct)], site.domain, 1e-3))
    .flatMap(m => {
      const road = roadLines
          .map(({ line }) => nearestOnPolyline(m.gate, line))
          .reduce((a, b) => (b.dist < a.dist ? b : a)),
        d: Point = [(road.point[0] - m.gate[0]) / (road.dist || 1), (road.point[1] - m.gate[1]) / (road.dist || 1)],
        w: Point = [-d[1] * APRON_HALF_METERS, d[0] * APRON_HALF_METERS],
        from: Point = [m.gate[0] - d[0], m.gate[1] - d[1]],
        apron = [
          [from[0] + w[0], from[1] + w[1]],
          [road.point[0] + w[0], road.point[1] + w[1]],
          [road.point[0] - w[0], road.point[1] - w[1]],
          [from[0] - w[0], from[1] - w[1]]
        ] as Point[];
      return [ring(m.precinct), ring(polygonArea(apron) < 0 ? apron.reverse() : apron)];
    });
  const next: VectorCityDocument = {
    ...doc,
    site: beyond.length ? { ...site, domain: regionBoolean(site.domain, beyond, "union") } : site,
    environment: { features: {}, hidden: [], ...doc.environment, monasteries: houses }
  };
  return validateVectorMonasteries(next).length
    ? { document: doc, wanted: kinds.length }
    : { document: next, wanted: kinds.length };
}
