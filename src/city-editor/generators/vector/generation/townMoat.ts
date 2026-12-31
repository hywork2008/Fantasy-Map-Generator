import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { evaluateAnchor } from "@/city-editor/generators/vector/geometry/curves";
import { pathIntersections } from "@/city-editor/generators/vector/geometry/intersections";
import { distance, unit, widthAt } from "@/city-editor/generators/vector/geometry/network";
import { containsRegion, offsetSimpleRing } from "@/city-editor/generators/vector/geometry/regions";
import { distanceToSegment } from "@/city-editor/generators/vector/geometry/rings";
import { compactRing, offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import { reliefHeightFunction } from "@/city-editor/generators/vector/relief";
import { vectorTerrainNow } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings, VectorPolygon } from "@/city-editor/types/vector/generation";
import { isTownMoatId, TOWN_MOAT_ID } from "./townMoatIds";

/** Whether a river-role path is an artificial defensive moat (town or castle moat), not a natural river. */
export const isMoatPath = (path: Pick<VectorPath, "id" | "role">): boolean =>
  path.role === "river" && path.id.includes("moat");
/** Natural river paths, excluding artificial town and castle moats. */
export const isNaturalRiverPath = (path: Pick<VectorPath, "id" | "role">): boolean =>
  path.role === "river" && !isMoatPath(path);
/** The mesh editor's town moat (`circuits.ts`: 12 m) and the berm between it and the wall foot. */
export const TOWN_MOAT_WIDTH_METERS = 12,
  MOAT_BERM_METERS = 6;
/**
 * A wet moat round the outer wall (P4c-2): a closed water course a berm outside the wall foot, with a straight
 * bridge wherever a road crosses it. The bridges keep to the shared skew policy through document validation; a
 * wall turned so that a road meets the moat obliquely is rejected and the next rotation tried. By the sea it is dug on
 * the land side only, in a stretch from shore to shore (`landStretches`).
 */
export function addTownMoat(
  doc: VectorCityDocument,
  wallId: string,
  settings: VectorGenerationSettings
): VectorCityDocument {
  const { ring, offset } = moatCourse(doc, wallId),
    half = TOWN_MOAT_WIDTH_METERS / 2,
    line = outerMoatLine(ring, offset),
    stretches = landStretches(line, townSea(doc), ring);
  // The sea is all the moat there is room for.
  if (stretches && !stretches.length) throw new Error("moat-in-sea");
  for (const [k, points] of (stretches ?? [line]).entries()) {
    const id = k ? `${TOWN_MOAT_ID}:${k}` : TOWN_MOAT_ID;
    doc.paths[id] = {
      id,
      revision: 0,
      role: "river",
      origin: "automatic",
      editPolicy: "editable",
      source: curveSource(points, "polyline", !stretches),
      width: { leftMeters: half, rightMeters: half, stations: [] }
    };
  }
  for (const road of Object.values(doc.paths).filter(p => p.role === "road"))
    bridgeTownMoat(doc, road.id, settings.wallMaterial === "wood" ? "timber" : "stone");
  return doc;
}

/** The sea and the lakes by the town: its water that is no river's. */
const townSea = (doc: VectorCityDocument): VectorPolygon[] =>
  (doc.site?.water ?? []).filter(w => !w.riverPathId).flatMap(w => w.polygons);
const shoreDistance = (sea: VectorPolygon[], p: Point) => {
  let best = { dist: Number.POSITIVE_INFINITY, point: p };
  for (const polygon of sea)
    for (const ring of [polygon.outer, ...polygon.holes]) {
      const hit = nearestOnPolyline(p, [...ring, ring[0]]);
      if (hit.dist < best.dist) best = hit;
    }
  return best;
};
/** The ground kept between a moat or ditch and the shore it runs beside; nearer than this, the sea does its work. */
const SHORE_STRIP_METERS = 8,
  /** How far the mouth of a moat reaches past the shore, so that its end lies in the water. */
  MOUTH_METERS = 8,
  /** A shorter piece of moat between two shores is not dug. */
  LEAST_STRETCH_METERS = 40,
  /** The farthest a moat is led from its line to the sea. */
  OPENING_REACH_METERS = 40;
/** Whether the moat's middle may run here: on land, a strip of ground clear of the shore. */
const onLand = (sea: VectorPolygon[], p: Point): boolean =>
  !containsRegion(sea, p) && shoreDistance(sea, p).dist >= TOWN_MOAT_WIDTH_METERS / 2 + SHORE_STRIP_METERS;

/**
 * The stretches of the moat's closed line that lie on land, each opened to the sea at both its ends by the shortest cut;
 * undefined where the sea lies clear of all of it. `wall` is the ring the cuts keep off.
 */
function landStretches(line: Point[], sea: VectorPolygon[], wall: Point[]): Point[][] | undefined {
  if (!sea.length) return undefined;
  const corners = new Set(line),
    walked = line.flatMap((a, i) => {
      const steps = walkRing([a, line[(i + 1) % line.length]], 2);
      // Out along the edge only: the walk of a two-point ring comes back.
      return [a, ...steps.slice(1, steps.length / 2)];
    }),
    land = walked.map(p => onLand(sea, p)),
    start = land.indexOf(false);
  if (start < 0) return undefined;
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (let k = 1; k <= walked.length; k++) {
    const i = (start + k) % walked.length;
    if (land[i]) run.push(walked[i]);
    else {
      if (run.length) runs.push(run);
      run = [];
    }
  }
  const wallLine = [...wall, wall[0]];
  /** The run from its first point that reaches the sea clear of the wall, with that mouth before it. */
  const opened = (points: Point[]): Point[] | undefined => {
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        { point: shore, dist } = shoreDistance(sea, p),
        way: Point = [(shore[0] - p[0]) / dist, (shore[1] - p[1]) / dist],
        mouth: Point = [shore[0] + way[0] * MOUTH_METERS, shore[1] + way[1] * MOUTH_METERS];
      if (dist > OPENING_REACH_METERS) return undefined;
      const clear = [0, 0.25, 0.5, 0.75, 1].every(
        t =>
          nearestOnPolyline([p[0] + (mouth[0] - p[0]) * t, p[1] + (mouth[1] - p[1]) * t], wallLine).dist >
          TOWN_MOAT_WIDTH_METERS / 2 + MOAT_BERM_METERS / 2
      );
      if (clear && containsRegion(sea, mouth)) return [mouth, ...points.slice(i)];
    }
    return undefined;
  };
  return runs.flatMap(points => {
    const from = opened(points),
      both = from && opened(from.slice(1).reverse());
    if (!from || !both) return [];
    const whole = [from[0], ...both.reverse()],
      last = whole.length - 1,
      // Its own corners and ends only: a bridge stands on one straight piece of road and moat.
      kept = whole.filter(
        (p, i) =>
          i < 2 || i > last - 2 || (corners.has(p) && distance(p, whole[1]) > 1 && distance(p, whole[last - 1]) > 1)
      ),
      length = kept.slice(1).reduce((n, p, i) => n + distance(kept[i], p), 0);
    return length < LEAST_STRETCH_METERS ? [] : [kept];
  });
}

/** A straight bridge wherever the road crosses the town moat; throws where the road bends over it. */
export function bridgeTownMoat(doc: VectorCityDocument, roadId: string, structure: "stone" | "timber"): void {
  const moats = Object.values(doc.paths).filter(p => isTownMoatId(p.id)),
    road = doc.paths[roadId];
  let number = 0;
  for (const { moat, hit } of moats.flatMap(moat => pathIntersections(moat, road).map(hit => ({ moat, hit })))) {
    const segment = road.source.kind === "curve" ? road.source.segments.find(s => s.id === hit.b.segmentId) : undefined;
    if (segment?.kind !== "line") throw new Error("moat-bridge");
    const tangent = unit(evaluateAnchor(moat, hit.a, true)),
      axis = unit(evaluateAnchor(road, hit.b, true)),
      sine = Math.abs(tangent[0] * axis[1] - tangent[1] * axis[0]),
      width = widthAt(road, hit.b),
      half = Math.max(moat.width.leftMeters, moat.width.rightMeters),
      // Water plus a dry landing each side, measured along the road, plus the deck's own half width.
      cosine = Math.sqrt(Math.max(0, 1 - sine * sine)),
      span =
        (half + 1.2 + (Math.max(width.left, width.right) * cosine) / Math.max(sine, 0.1)) / Math.max(sine, 0.1) + 0.5,
      dt = span / distance(segment.from, segment.to);
    if (hit.b.t - dt <= 0 || hit.b.t + dt >= 1) throw new Error("moat-bridge");
    let bridgeId = `auto-moat-bridge:${number++}`;
    while (Object.hasOwn(doc.connections.bridges, bridgeId)) bridgeId = `auto-moat-bridge:${number++}`;
    doc.connections.bridges[bridgeId] = {
      id: bridgeId,
      roadPathId: road.id,
      riverAnchor: hit.a,
      from: { ...hit.b, t: hit.b.t - dt },
      to: { ...hit.b, t: hit.b.t + dt },
      structure,
      dryLandingMeters: 1,
      editPolicy: "editable"
    };
  }
}

/** A moat holds water only where its line lies this nearly level, and this near the water of a river it meets: a moat
 * on a slope would pull the whole town down to its lowest point (docs/plan/ce-meshless-walled-city-medieval-fixes.md D1). */
export const WET_MOAT_MAX_FALL_METERS = 3;
/** The town's dry ditch: as wide as the moat, dug in runs short enough that a point's height reads few of them. */
const DRY_DITCH = { depth: 3.5, floorWidth: 3, stepMeters: 10, runPoints: 12, causewayMeters: 5 };
export const TOWN_DITCH_ID = "auto-ditch";
export const isTownDitch = (work: { id: string }): boolean => work.id.startsWith(`${TOWN_DITCH_ID}:`);

/** The wall's ring without its closing point, and how far outside it the moat's middle runs. */
function moatCourse(doc: VectorCityDocument, wallId: string): { ring: Point[]; offset: number } {
  const wall = doc.paths[wallId],
    sampled = samplePath(wall)
      .map(s => s.point)
      .filter((p, i, all) => i === 0 || distance(p, all[i - 1]) > 1e-6);
  return {
    ring: compactRing(distance(sampled[0], sampled.at(-1)!) < 1e-6 ? sampled.slice(0, -1) : sampled, 0.05),
    offset: Math.max(wall.width.leftMeters, wall.width.rightMeters) + MOAT_BERM_METERS + TOWN_MOAT_WIDTH_METERS / 2
  };
}

/** The line walked every `step` metres, closed. */
function walkRing(ring: Point[], step: number): Point[] {
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    return Array.from({ length: n }, (_, k): Point => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
}

/** The open line walked every `step` metres. */
const walkLine = (line: Point[], step: number): Point[] =>
  line.flatMap((b, i) => {
    if (!i) return [b];
    const a = line[i - 1],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    return Array.from(
      { length: n },
      (_, k): Point => [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]
    );
  });

/** Whether the moat round `wallId` can hold water: its ground nearly level, and near the water of a river it meets. */
export function townMoatHoldsWater(doc: VectorCityDocument, wallId: string): boolean {
  if (!doc.environment?.relief?.parts.length) return true;
  const { ring, offset } = moatCourse(doc, wallId),
    course = outerMoatLine(ring, offset),
    line = (
      landStretches(course, townSea(doc), ring)?.map(s => walkLine(s.slice(1, -1), DRY_DITCH.stepMeters)) ?? [
        walkRing(course, DRY_DITCH.stepMeters)
      ]
    ).flat(),
    natural = reliefHeightFunction(doc.environment.relief),
    { waterAt } = vectorTerrainNow(doc),
    // The moat's water is cut to its line's lowest ground.
    grounds = line.map(natural),
    low = Math.min(...grounds);
  if (!line.length || Math.max(...grounds) - low > WET_MOAT_MAX_FALL_METERS) return false;
  return line.every(p => {
    const water = waterAt(p);
    return water === null || Math.abs(water - low) <= WET_MOAT_MAX_FALL_METERS;
  });
}

/**
 * A dry ditch round the outer wall, where the ground slopes too much for a moat: its floor follows the ground, and it
 * is broken by a causeway at every road and by the rivers. Laid as earthworks, so the ground itself is cut.
 */
export function addTownDitch(doc: VectorCityDocument, wallId: string): VectorCityDocument {
  const { ring, offset } = moatCourse(doc, wallId),
    line = walkRing(outerMoatLine(ring, offset), DRY_DITCH.stepMeters / 2),
    ground = vectorTerrainNow(doc).heightAt,
    half = TOWN_MOAT_WIDTH_METERS / 2,
    courses = Object.values(doc.paths)
      .filter(p => p.role !== "wall")
      .map(p => ({
        line: samplePath(p).map(s => s.point),
        clear:
          Math.max(p.width.leftMeters, p.width.rightMeters) + (p.role === "river" ? half : DRY_DITCH.causewayMeters)
      })),
    // The rivers' courses are cleared above; the sea keeps a strip of ground before the ditch.
    rivers = (doc.site?.water ?? []).filter(w => w.riverPathId).flatMap(w => w.polygons),
    sea = townSea(doc),
    open = line.map(
      p =>
        !containsRegion(rivers, p) &&
        onLand(sea, p) &&
        !courses.some(c => c.line.slice(1).some((b, i) => distanceToSegment(p, c.line[i], b) < c.clear))
    ),
    start = Math.max(0, open.indexOf(false)),
    runs: Point[][] = [];
  // Walked once round from a break, or from the first point of an unbroken ring, whose last run closes on it.
  let run: Point[] = [];
  const end = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  for (let k = 0; k <= line.length; k++) {
    const i = (start + k) % line.length;
    if (!open[i]) {
      end();
      continue;
    }
    run.push(line[i]);
    if (run.length > DRY_DITCH.runPoints) {
      const last = run.at(-1)!;
      end();
      run = [last];
    }
  }
  end();
  const relief = doc.environment!.relief!;
  relief.earthworks = [
    ...relief.earthworks.filter(w => !isTownDitch(w)),
    ...runs.map((points, k) => {
      const floors = points.map(p => ground(p) - DRY_DITCH.depth);
      return {
        kind: "ditch" as const,
        id: `${TOWN_DITCH_ID}:${k}`,
        line: points,
        closed: false,
        widthMeters: TOWN_MOAT_WIDTH_METERS,
        floorWidthMeters: DRY_DITCH.floorWidth,
        floorMeters: Math.min(...floors),
        floorsMeters: floors
      };
    })
  ];
  return doc;
}

/** A ditch run's ground in the plan, lip to lip. */
export function ditchBand(work: { line: Point[]; widthMeters: number }): VectorPolygon {
  const { line } = work,
    half = work.widthMeters / 2,
    side = (k: number): Point[] =>
      line.map((p, i) => {
        const a = line[Math.max(0, i - 1)],
          b = line[Math.min(line.length - 1, i + 1)],
          [ux, uy] = unit([b[0] - a[0], b[1] - a[1]]);
        return [p[0] - uy * half * k, p[1] + ux * half * k];
      });
  return { outer: [...side(1), ...side(-1).reverse()], holes: [] };
}

/** Offset the wall ring outward for the moat, falling back to Clipper round-offset when short castle-junction steps fold. */
function outerMoatLine(ring: Point[], meters: number): Point[] {
  try {
    return offsetRing(ring, meters);
  } catch {
    const offset = offsetSimpleRing(ring, meters);
    if (!offset) throw new Error("offset-split");
    const rounded = compactRing(offset, 0.5);
    if (!simpleContour(rounded, true)) throw new Error("offset-split");
    return rounded;
  }
}
