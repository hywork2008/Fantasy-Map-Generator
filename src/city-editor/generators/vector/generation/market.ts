import { placementPalette } from "../../../../buildings/placementModels";
import type { Point } from "../../../types/primitives";
import type { VectorCityDocument } from "../../../types/vector/document";
import type { VectorPolygon } from "../../../types/vector/generation";
import { polygonOverlaps } from "../../fortifications";
import { nearestOnPolyline, polygonArea, polygonCentroid, segmentSegmentHit } from "../../geom";
import { insetConvexKernel } from "../../lotGeometry";
import { layoutMarketStalls } from "../../marketPlacement";
import { corridor } from "../../parcelGeometry";
import { defenseAccessSurface } from "../defense";
import { featureReservations } from "../environmentState";
import { evaluateAnchor } from "../geometry/curves";
import { gateOpening, nearestRoadAnchor } from "../geometry/network";
import { containsRegion, regionBoolean, regionsExceed, regionsOverlap } from "../geometry/regions";
import { samplePath } from "../geometry/sampling";
import { pathSurface } from "../geometry/surfaces";
import { allVectorWater } from "../geometry/water";

export const CIVIC_PLAZA_ID = "feature:civic-plaza";
/** The mesh editor's market aisle width. */
const AISLE_WIDTH = 4;

/**
 * A market day on the civic plaza, laid by the mesh editor's market rules (`layoutMarketStalls`, P6b): aisles from
 * every street that meets the plaza and from its axes' edges to a hub near the middle, and up to six produce, bread,
 * grain and cloth stalls in two rows along its long sides. The stalls are placements of the catalogue's stall
 * models; the aisles are the plaza's ground pieces. False leaves the plaza as an open square.
 */
export function raiseVectorPlazaMarket(doc: VectorCityDocument, why?: (reason: string) => void): boolean {
  return raiseVectorMarketDay(doc, CIVIC_PLAZA_ID, { port: false, stallPrefix: "civic:market-stall", why });
}

/**
 * A market day on any market feature by the mesh editor's market rules (`layoutMarketStalls`): the civic plaza
 * (P6b), the fairground (P9e-2) or the harbour market, whose stalls are the fish tables and booths of a port market
 * (`port`, P9f-3).
 */
export function raiseVectorMarketDay(
  doc: VectorCityDocument,
  featureId: string,
  /** `why` hears the check that refused the market (docs/analytics/ce-meshless-fmg-20261205.md E). */
  options: { port: boolean; stallPrefix: string; why?: (reason: string) => void }
): boolean {
  const plaza = doc.environment?.features[featureId];
  if (plaza?.kind !== "market") {
    options.why?.("not-a-market");
    return false;
  }
  const boundary = insetConvexKernel(
    plaza.boundary.outer,
    plaza.boundary.outer.map(() => 0.1)
  );
  if (boundary.length < 3) {
    options.why?.("no-kernel");
    return false;
  }
  const water = allVectorWater(doc),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    wetRegion = (polygon: Point[]) => regionsOverlap([{ outer: polygon, holes: [] }], water, 1e-5),
    // Solid ground the aisles walk round: buildings, other precincts, walls.
    solids = [
      ...Object.values(doc.placements).map(p => p.site.outer),
      ...Object.values(doc.environment?.features ?? {})
        .filter(f => f.id !== plaza.id)
        .map(f => f.boundary.outer),
      // A wall's band, piece by piece: a closed wall's outline would take in the whole town.
      ...Object.values(doc.paths)
        .filter(p => p.role === "wall")
        .flatMap(p => {
          const line = samplePath(p).map(s => s.point),
            width = p.width.leftMeters + p.width.rightMeters;
          return line.slice(1).map((b, i) => corridor(line[i], b, width, width / 2));
        })
    ],
    reserved: Point[][] = [...solids, ...roads.map(r => pathSurface(r).outer)];
  // Where the streets meet the plaza's edge, and the plaza's own entrance.
  const closed = [...boundary, boundary[0]],
    accessTargets: Point[] = [plaza.entrance];
  for (const road of roads) {
    const line = samplePath(road).map(s => s.point);
    for (let i = 1; i < line.length; i++)
      for (let j = 1; j < closed.length; j++) {
        const hit = segmentSegmentHit(line[i - 1], line[i], closed[j - 1], closed[j]);
        if (hit)
          accessTargets.push([
            line[i - 1][0] + (line[i][0] - line[i - 1][0]) * hit.t,
            line[i - 1][1] + (line[i][1] - line[i - 1][1]) * hit.t
          ]);
      }
  }
  const aisles: Point[][] = [];
  const layout = layoutMarketStalls({
    boundary,
    port: options.port,
    accessTargets,
    solids,
    clearAccess: line =>
      line.slice(1).every((b, i) => {
        const strip = corridor(line[i], b, AISLE_WIDTH);
        return !solids.some(s => polygonOverlaps(strip, s)) && !wetRegion(strip);
      }),
    wet: wetRegion,
    reserved: plot => [...reserved, ...aisles].some(r => polygonOverlaps(plot, r)),
    reserveAccess: route => {
      for (let i = 1; i < route.length; i++)
        aisles.push(corridor(route[i - 1], route[i], AISLE_WIDTH, AISLE_WIDTH / 2));
    },
    accept: () => true,
    why: options.why
  });
  if (!layout) return false;
  // The aisles as the plaza's ground, cut to the plaza.
  const pieces = layout.accessPaths.flatMap((route, i) =>
    regionBoolean(defenseAccessSurface(route, AISLE_WIDTH), [plaza.boundary], "intersection").map(
      (polygon: VectorPolygon, j: number) => ({
        id: `${plaza.id}:aisle:${i}:${j}`,
        role: "ground" as const,
        polygon,
        heightMeters: 0.03,
        color: "#cdbf9f"
      })
    )
  );
  plaza.pieces = [...plaza.pieces.filter(p => !p.id.includes(":aisle:")), ...pieces];
  plaza.settings.activity = "market-day";
  layout.stalls.forEach((stall, i) => {
    const id = `${options.stallPrefix}:${i + 1}`,
      palette = placementPalette(stall.modelId, stall.palette);
    doc.placements[id] = {
      id,
      modelId: stall.modelId,
      position: stall.position,
      facingDegrees: stall.facingDegrees,
      origin: "automatic",
      editPolicy: "editable",
      site: { outer: stall.plot, holes: [] },
      accesses: [plaza.access],
      appearance: { quality: "high", ...(palette ? { palette } : {}), activity: "market-day" },
      display: {
        kind: "object",
        heightMeters: 2.5,
        footprint: [{ outer: stall.plot, holes: [] }],
        provenance: "copied",
        note: "Market stall laid by the mesh editor's market rules; excluded from residential capacity.",
        dwellings: 0
      }
    };
    plaza.placementIds.push(id);
  });
  return true;
}

/** The harbour market's feature id. */
export const HARBOR_MARKET_ID = "feature:harbor-market";
/** The mesh editor's harbour market keeps behind the quay and its handling strip, within 100 m of it. */
const QUAY_STRIP_METERS = 12;
const HARBOR_MARKET_REACH_METERS = 100;
/** The fish market's ground: room for the mesh editor's two rows of stalls either side of a 4 m aisle. */
const HARBOR_MARKET = { halfAlong: 15, halfDepth: 12 } as const;
/** A market area within this of a street is reached from it (`placeHarborMarket`). */
const MARKET_STREET_REACH_METERS = 24;

/**
 * The harbour market of a port (the mesh editor's `placeHarborMarket`, P9f-3): open ground behind a quay frontage or a
 * pier's landward end, past the quay and its 12 m handling strip and within 100 m of it, clear of the water, the
 * roads, the placements and every reserved ground, with a market day of fish tables and booths. False when the town
 * has no harbour or no such ground.
 */
export function raiseVectorHarborMarket(doc: VectorCityDocument): boolean {
  const harbor = doc.environment?.harbor,
    site = doc.site;
  if (!harbor || !site || doc.environment!.features[HARBOR_MARKET_ID]) return false;
  const water = allVectorWater(doc),
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    blocked = [
      ...roads.map(pathSurface),
      ...Object.values(doc.placements).map(p => p.site),
      ...featureReservations(doc),
      ...Object.values(doc.paths)
        .filter(p => p.role === "wall")
        .map(pathSurface),
      // A gate's passage and the ground before it stay open (its access is checked across it).
      ...Object.values(doc.connections.gates).map(g => ({
        outer: gateOpening(doc, g).map((q, _i, ring): Point => {
          const c = polygonCentroid(ring);
          return [c[0] + (q[0] - c[0]) * 3, c[1] + (q[1] - c[1]) * 3];
        }),
        holes: []
      }))
    ],
    wet = (p: Point) => water.some(w => containsRegion([w], p)),
    roots: { point: Point; inward: Point }[] = [];
  for (const f of harbor.frontages) {
    const l = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    if (l < 1) continue;
    const mid: Point = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2],
      n: Point = [-(f.b[1] - f.a[1]) / l, (f.b[0] - f.a[0]) / l],
      inward: Point = wet([mid[0] + n[0] * 6, mid[1] + n[1] * 6]) ? [-n[0], -n[1]] : n;
    roots.push({ point: mid, inward });
  }
  for (const pier of harbor.piers) {
    const ring = pier.polygon.outer;
    if (ring.length !== 4) continue;
    // The short edges are the pier's ends; the one on dry land is its root.
    const edges = [0, 1, 2, 3].map(i => {
        const a = ring[i],
          b = ring[(i + 1) % 4];
        return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
      }),
      ends = [...edges].sort((a, b) => a.length - b.length).slice(0, 2),
      [land, sea] = wet(ends[0].mid) ? [ends[1], ends[0]] : [ends[0], ends[1]],
      l = Math.hypot(land.mid[0] - sea.mid[0], land.mid[1] - sea.mid[1]);
    if (l < 1) continue;
    roots.push({ point: land.mid, inward: [(land.mid[0] - sea.mid[0]) / l, (land.mid[1] - sea.mid[1]) / l] });
  }
  for (const root of roots)
    for (const depth of [QUAY_STRIP_METERS + HARBOR_MARKET.halfDepth, 30, 42, 56])
      for (const shift of [0, 14, -14, 28, -28]) {
        if (Math.hypot(depth, shift) > HARBOR_MARKET_REACH_METERS) continue;
        const u: Point = [-root.inward[1], root.inward[0]],
          c: Point = [
            root.point[0] + root.inward[0] * depth + u[0] * shift,
            root.point[1] + root.inward[1] * depth + u[1] * shift
          ],
          corner = (a: number, b: number): Point => [
            c[0] + u[0] * a + root.inward[0] * b,
            c[1] + u[1] * a + root.inward[1] * b
          ],
          outer = [
            corner(-HARBOR_MARKET.halfAlong, -HARBOR_MARKET.halfDepth),
            corner(HARBOR_MARKET.halfAlong, -HARBOR_MARKET.halfDepth),
            corner(HARBOR_MARKET.halfAlong, HARBOR_MARKET.halfDepth),
            corner(-HARBOR_MARKET.halfAlong, HARBOR_MARKET.halfDepth)
          ],
          boundary: VectorPolygon = { outer: polygonArea(outer) < 0 ? outer.reverse() : outer, holes: [] };
        if (regionsExceed([boundary], site.domain, 1e-3)) continue;
        if (regionsOverlap([boundary], water, 1e-3) || regionsOverlap([boundary], blocked, 1e-3)) continue;
        // Reached from a street within 24 m of its edge or its middle, as the mesh editor's harbour market is.
        const probes = [
            c,
            ...boundary.outer,
            ...boundary.outer.map(
              (p, i): Point => [
                (p[0] + boundary.outer[(i + 1) % 4][0]) / 2,
                (p[1] + boundary.outer[(i + 1) % 4][1]) / 2
              ]
            )
          ],
          road = roads
            .map(r => {
              const line = samplePath(r).map(q => q.point);
              return { r, d: Math.min(...probes.map(q => nearestOnPolyline(q, line).dist)) };
            })
            .sort((a, b) => a.d - b.d)[0];
        if (!road || road.d > MARKET_STREET_REACH_METERS) continue;
        const access = nearestRoadAnchor(road.r, c),
          target = evaluateAnchor(road.r, access),
          entrance = nearestOnPolyline(target, [...boundary.outer, boundary.outer[0]]).point;
        doc.environment!.features[HARBOR_MARKET_ID] = {
          id: HARBOR_MARKET_ID,
          kind: "market",
          boundary,
          access,
          entrance,
          connector: [entrance, target],
          pathIds: [],
          placementIds: [],
          pieces: [
            {
              id: `${HARBOR_MARKET_ID}:ground`,
              role: "ground",
              polygon: boundary,
              heightMeters: 0.02,
              color: "#d9cfba"
            }
          ],
          settings: { density: 0, heightMeters: 1, activity: "closed", culture: "timber", moatWidthMeters: 0 },
          editPolicy: "editable"
        };
        if (raiseVectorMarketDay(doc, HARBOR_MARKET_ID, { port: true, stallPrefix: "harbor:market-stall" }))
          return true;
        // No stall fits: the ground is not a market.
        delete doc.environment!.features[HARBOR_MARKET_ID];
      }
  return false;
}
