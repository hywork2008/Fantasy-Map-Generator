import type { BVFacilityRequest } from "@/city-editor/generators/allocateBVFacilities";
import { polygonCentroid } from "@/city-editor/generators/geom";
import { joinVectorGenerationAnchors, rebuildRoadGraph } from "@/city-editor/generators/vector/editing/network";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { featureReservations } from "@/city-editor/generators/vector/environmentState";
import { vectorCastleGlacis } from "@/city-editor/generators/vector/generation/castleGlacis";
import { deriveVectorBlocks } from "@/city-editor/generators/vector/generation/landBlocks";
import { nearestRoadAnchor } from "@/city-editor/generators/vector/generation/urbanPacking";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import {
  containsRegion,
  regionArea,
  regionBoolean,
  regionsExceed,
  regionsOverlap
} from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorOccupiedSites } from "@/city-editor/generators/vector/occupancy";
import type { Point } from "@/city-editor/types/primitives";
import type { CurveAnchor, VectorCityDocument, VectorPath, VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorBlock, VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorUrbanSettings } from "@/city-editor/types/vector/urban";
import { placeCompoundBuilding } from "./supportHuts";

/** A camp street: a cart's width and a man's either side, between the barracks' rows (plan §5.2.1 (b), step 4). */
const CAMP_STREET_METERS = 4;
/** Camp streets apart along a road, as deep as their land block allows up to this. */
const CAMP_STREET_SPACING_METERS = 40;
const CAMP_STREET_MAX_METERS = 160;
/** Camp streets a compound lays at most, a few at a time while its camp still wants room. */
const CAMP_STREETS_MAX = 16;
const CAMP_STREETS_AT_ONCE = 2;

/** A road's bend is built along where it leaves its chord no more than this. */
const BEND_SAG_METERS = 2.5;

/** A block with the frontage along a road's gentle bends joined: each run of short pieces as its chord, set in clear of
 * the road where the bend swells into the block. */
function withBendFrontage(block: VectorBlock): VectorBlock {
  const pieces = [...block.frontage],
    joined: VectorBlock["frontage"] = [],
    meets = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
  while (pieces.length) {
    const first = pieces.shift()!,
      run: Point[] = [first.from, first.to];
    for (;;) {
      const next = pieces.findIndex(
        f => f.pathId === first.pathId && (meets(f.from, run.at(-1)!) || meets(f.to, run.at(-1)!))
      );
      if (next < 0) break;
      const f = pieces[next],
        to = meets(f.from, run.at(-1)!) ? f.to : f.from,
        [a, b] = [run[0], to],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      if (
        [...run.slice(1)].some(
          p => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / length > BEND_SAG_METERS
        )
      )
        break;
      run.push(to);
      pieces.splice(next, 1);
    }
    const a = run[0],
      b = run.at(-1)!,
      length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (run.length === 2 || length < 1e-3) {
      joined.push(first);
      continue;
    }
    let normal: Point = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      deep = BEND_SAG_METERS + 1;
    if (!containsRegion([block], [middle[0] + normal[0] * deep, middle[1] + normal[1] * deep]))
      normal = [-normal[0], -normal[1]];
    const swell = Math.max(0, ...run.map(p => (p[0] - a[0]) * normal[0] + (p[1] - a[1]) * normal[1]));
    joined.push({
      pathId: first.pathId,
      from: [a[0] + normal[0] * swell, a[1] + normal[1] * swell],
      to: [b[0] + normal[0] * swell, b[1] + normal[1] * swell],
      lengthMeters: length
    });
  }
  return { ...block, frontage: joined };
}

/** The land the camp and the huts stand on: the land blocks clear of the castle's precinct and the open ground
 * before it (its glacis), and of every feature, its outposts on its way up among them (scattered castle §5.3); with no
 * bridge over its waters, those on the castle's own bank (plan §5.2.1 (c)). */
export function campLand(doc: VectorCityDocument, gate: Point) {
  const derived = deriveVectorBlocks(doc, [...featureReservations(doc), ...vectorCastleGlacis(doc)]),
    // A natural fort's roads wind with the ground: the camp stands along their gentle bends as along straight ones.
    blocks = doc.generation?.ground ? derived.map(withBendFrontage) : derived,
    water = allVectorWater(doc);
  // A natural fort's roads keep to its bank or cross on their own bridges: what they front is reached.
  if (doc.generation?.ground || Object.keys(doc.connections.bridges).length || !water.length) return blocks;
  const banks = regionBoolean(doc.site!.domain, water, "difference"),
    home = banks.filter(p => containsRegion([p], gate)),
    ownBank = home.length ? home : banks.filter(p => containsRegion([p], doc.site!.center));
  return ownBank.length ? blocks.filter(b => containsRegion(ownBank, polygonCentroid(b.outer))) : blocks;
}

/**
 * Lays up to `count` camp streets into the land blocks nearest `near` (plan §5.2.1 (b), step 4): straight lanes from a
 * road into its block, as the town engine's lanes are, so the camp's barracks find frontage beyond the roads'. Their
 * ids are added to `owned`. Returns how many were laid.
 */
export function layCampStreets(
  doc: VectorCityDocument,
  blocks: VectorBlock[],
  near: Point,
  owned: string[],
  count: number
) {
  const mouths = owned.map(id =>
    doc.paths[id].source.kind === "curve" ? doc.paths[id].source.segments[0].from : near
  );
  const candidates = blocks
    .filter(b => b.reachable)
    .flatMap(block =>
      block.frontage.flatMap(f => {
        const tangent: Point = [(f.to[0] - f.from[0]) / f.lengthMeters, (f.to[1] - f.from[1]) / f.lengthMeters],
          found: { block: VectorBlock; pathId: string; p: Point; normal: Point; depth: number }[] = [];
        for (
          let offset = CAMP_STREET_SPACING_METERS / 2;
          offset + 2 < f.lengthMeters;
          offset += CAMP_STREET_SPACING_METERS
        ) {
          const p: Point = [f.from[0] + tangent[0] * offset, f.from[1] + tangent[1] * offset];
          let normal: Point = [-tangent[1], tangent[0]];
          if (!containsRegion([block], [p[0] + normal[0] * 0.1, p[1] + normal[1] * 0.1]))
            normal = [-normal[0], -normal[1]];
          let depth = 0;
          while (
            depth + 10 <= CAMP_STREET_MAX_METERS &&
            containsRegion([block], [p[0] + normal[0] * (depth + 10), p[1] + normal[1] * (depth + 10)])
          )
            depth += 10;
          if (depth >= 40) found.push({ block, pathId: f.pathId, p, normal, depth: depth - 6 });
        }
        return found;
      })
    )
    .sort((a, b) => Math.hypot(a.p[0] - near[0], a.p[1] - near[1]) - Math.hypot(b.p[0] - near[0], b.p[1] - near[1]));
  let laid = 0;
  for (const c of candidates) {
    if (laid >= count) break;
    if (mouths.some(m => Math.hypot(m[0] - c.p[0], m[1] - c.p[1]) < CAMP_STREET_SPACING_METERS * 0.75)) continue;
    const parent = doc.paths[c.pathId],
      anchor = nearestRoadAnchor(parent, c.p),
      start = evaluateAnchor(parent, anchor),
      end: Point = [c.p[0] + c.normal[0] * c.depth, c.p[1] + c.normal[1] * c.depth];
    let id = `compound:camp-street:${owned.length}`;
    while (doc.paths[id]) id += "x";
    const street: VectorPath = {
      id,
      revision: 0,
      role: "road",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource([start, end], "polyline", false),
      width: { leftMeters: CAMP_STREET_METERS / 2, rightMeters: CAMP_STREET_METERS / 2, stations: [] }
    };
    try {
      const surface = pathSurface(street),
        allowed = regionBoolean([c.block], [pathSurface(parent)], "union");
      if (regionBoolean([surface], allowed, "difference").reduce((n, p) => n + regionArea(p), 0) > 8) continue;
      if (
        Object.values(doc.paths)
          .filter(p => p.role !== "wall" && p.id !== parent.id)
          .some(p => regionsOverlap([surface], [pathSurface(p)], 1e-5))
      )
        continue;
    } catch {
      continue;
    }
    doc.paths[id] = street;
    joinVectorGenerationAnchors(doc, [anchor, { pathId: id, segmentId: "segment:0", t: 0 }]);
    owned.push(id);
    mouths.push(start);
    laid++;
  }
  if (laid) rebuildRoadGraph(doc);
  return laid;
}

/** Where a compound's camp, corrals or tents stand (docs/plan/ce-meshless-burg-group-generation.md §5.2): the land
 * blocks by its gate and the camp streets laid into them so far. */
export interface CampGround {
  gate: Point;
  land: VectorBlock[];
  streets: string[];
}
export const campGround = (doc: VectorCityDocument, gate: Point): CampGround => ({
  gate,
  land: campLand(doc, gate),
  streets: []
});

/**
 * Places the first of `requests` the camp's frontage takes, as near its gate as it can; while none fits it lays camp
 * streets into the land beside the roads, a few at a time (at most `CAMP_STREETS_MAX`), and tries again.
 */
export function placeInCamp(
  doc: VectorCityDocument,
  settings: VectorUrbanSettings,
  ground: CampGround,
  requests: BVFacilityRequest[]
): VectorPlacement | undefined {
  const place = () => {
    for (const request of requests) {
      const placed = placeCompoundBuilding(doc, settings, request, ground.gate, ground.land);
      if (placed) return placed;
    }
    return undefined;
  };
  let placed = place();
  while (
    !placed &&
    ground.streets.length < CAMP_STREETS_MAX &&
    layCampStreets(
      doc,
      ground.land,
      ground.gate,
      ground.streets,
      Math.min(CAMP_STREETS_AT_ONCE, CAMP_STREETS_MAX - ground.streets.length)
    )
  ) {
    ground.land = campLand(doc, ground.gate);
    placed = place();
  }
  return placed;
}

/** A rectangle `width` along its road and `depth` away from it, its road side first (`footprint[0]`–`[1]`). */
export interface RoadsideSite {
  footprint: Point[];
  center: Point;
  /** Along the road, and away from it. */
  along: Point;
  away: Point;
  road: VectorPath;
  anchor: CurveAnchor;
  /** The road's point before the rectangle's front. */
  roadPoint: Point;
}

export const rectangle = (center: Point, along: Point, away: Point, halfAlong: number, halfAway: number): Point[] =>
  [
    [-halfAlong, -halfAway],
    [halfAlong, -halfAway],
    [halfAlong, halfAway],
    [-halfAlong, halfAway]
  ].map(([a, w]) => [center[0] + along[0] * a + away[0] * w, center[1] + along[1] * a + away[1] * w] as Point);

/**
 * The ground beside a road a compound's core stands on (plan §5.2.3, §5.2.4): a rectangle fronting the road, clear of
 * the roads, waters, sites and features, the nearest to `near` first — or, with `water`, the nearest to a shore it keeps
 * `waterClearance` from. Within the site, or (with `beyond`) out to the edge of the map it is cut to, the site then
 * taking it in.
 */
export function siteBesideRoad(
  doc: VectorCityDocument,
  width: number,
  depth: number,
  options: { near?: Point; water?: boolean; beyond?: boolean; clearance?: number; waterClearance?: number } = {}
): RoadsideSite | undefined {
  const near = options.near ?? doc.site!.center,
    clearance = options.clearance ?? 2.5,
    waterClearance = options.waterClearance ?? 4,
    // Within the map the compound is cut to, not the wider range it is generated on (widened-frame plan §10.2).
    half = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - 4,
    roads = Object.values(doc.paths).filter(p => p.role === "road"),
    surfaces = roads.map(pathSurface),
    water = allVectorWater(doc),
    blocked = [...featureReservations(doc), ...vectorOccupiedSites(doc, "reserved")];
  const shoreDistance = (p: Point) =>
    water.length
      ? Math.min(
          ...water.flatMap(w =>
            [w.outer, ...w.holes].flatMap(r =>
              r.map((a, i) => {
                const b = r[(i + 1) % r.length],
                  dx = b[0] - a[0],
                  dy = b[1] - a[1],
                  t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
                return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
              })
            )
          )
        )
      : 0;
  const candidates: (RoadsideSite & { score: number })[] = [];
  for (const road of roads) {
    const samples = samplePath(road),
      roadHalf = Math.max(road.width.leftMeters, road.width.rightMeters);
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1].point,
        b = samples[i].point,
        span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (span < 1e-6) continue;
      const along: Point = [(b[0] - a[0]) / span, (b[1] - a[1]) / span];
      for (let t = 0; t < span; t += 8) {
        const p: Point = [a[0] + along[0] * t, a[1] + along[1] * t];
        for (const side of [1, -1]) {
          const away: Point = [-along[1] * side, along[0] * side],
            reach = roadHalf + clearance + depth / 2,
            center: Point = [p[0] + away[0] * reach, p[1] + away[1] * reach],
            footprint = rectangle(center, along, away, width / 2, depth / 2);
          if (footprint.some(q => Math.abs(q[0]) > half || Math.abs(q[1]) > half)) continue;
          const score =
            Math.hypot(center[0] - near[0], center[1] - near[1]) +
            (options.water && water.length ? shoreDistance(center) * 2 : 0);
          candidates.push({
            footprint,
            center,
            along,
            away,
            road,
            anchor: nearestRoadAnchor(road, p),
            roadPoint: p,
            score
          });
        }
      }
    }
  }
  candidates.sort((x, y) => x.score - y.score);
  const grown = (c: RoadsideSite, by: number): VectorPolygon => ({
    outer: rectangle(c.center, c.along, c.away, width / 2 + by, depth / 2 + by),
    holes: []
  });
  for (const c of candidates) {
    const ring: VectorPolygon = { outer: c.footprint, holes: [] };
    if (!options.beyond && regionsExceed([ring], doc.site!.domain, 1e-3)) continue;
    if (regionsOverlap([grown(c, waterClearance)], water, 1e-3)) continue;
    if (regionsOverlap([grown(c, 0.5)], surfaces, 1e-3)) continue;
    if (regionsOverlap([ring], blocked, 1e-3)) continue;
    const { score: _score, ...site } = c;
    return { ...site, anchor: nearestRoadAnchor(c.road, c.roadPoint) };
  }
  return undefined;
}

/** Takes a compound's ground laid beyond the site into it, as the town's inns and religious houses are. */
export function takeIntoSite(doc: VectorCityDocument, footprint: Point[]) {
  const ring: VectorPolygon = { outer: footprint, holes: [] };
  if (regionsExceed([ring], doc.site!.domain, 1e-3))
    doc.site!.domain = regionBoolean(doc.site!.domain, [ring], "union");
}
