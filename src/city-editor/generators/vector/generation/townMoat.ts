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

export const TOWN_MOAT_ID = "auto-moat";
/** Whether a river-role path is an artificial defensive moat (town or castle moat), not a natural river. */
export const isMoatPath = (path: Pick<VectorPath, "id" | "role">): boolean =>
  path.role === "river" && (path.id === TOWN_MOAT_ID || path.id.includes("moat"));
/** Natural river paths, excluding artificial town and castle moats. */
export const isNaturalRiverPath = (path: Pick<VectorPath, "id" | "role">): boolean =>
  path.role === "river" && !isMoatPath(path);
/** The mesh editor's town moat (`circuits.ts`: 12 m) and the berm between it and the wall foot. */
export const TOWN_MOAT_WIDTH_METERS = 12,
  MOAT_BERM_METERS = 6;
/**
 * A wet moat round the outer wall (P4c-2): a closed water course a berm outside the wall foot, with a straight
 * bridge wherever a road crosses it. The bridges keep to the shared skew policy through document validation; a
 * wall turned so that a road meets the moat obliquely is rejected and the next rotation tried.
 */
export function addTownMoat(
  doc: VectorCityDocument,
  wallId: string,
  settings: VectorGenerationSettings
): VectorCityDocument {
  const { ring, offset } = moatCourse(doc, wallId),
    half = TOWN_MOAT_WIDTH_METERS / 2,
    line = outerMoatLine(ring, offset);
  doc.paths[TOWN_MOAT_ID] = {
    id: TOWN_MOAT_ID,
    revision: 0,
    role: "river",
    origin: "automatic",
    editPolicy: "editable",
    source: curveSource(line, "polyline", true),
    width: { leftMeters: half, rightMeters: half, stations: [] }
  };
  for (const road of Object.values(doc.paths).filter(p => p.role === "road"))
    bridgeTownMoat(doc, road.id, settings.wallMaterial === "wood" ? "timber" : "stone");
  return doc;
}

/** A straight bridge wherever the road crosses the town moat; throws where the road bends over it. */
export function bridgeTownMoat(doc: VectorCityDocument, roadId: string, structure: "stone" | "timber"): void {
  const moat = doc.paths[TOWN_MOAT_ID],
    road = doc.paths[roadId],
    half = TOWN_MOAT_WIDTH_METERS / 2;
  let number = 0;
  for (const hit of pathIntersections(moat, road)) {
    const segment = road.source.kind === "curve" ? road.source.segments.find(s => s.id === hit.b.segmentId) : undefined;
    if (segment?.kind !== "line") throw new Error("moat-bridge");
    const tangent = unit(evaluateAnchor(moat, hit.a, true)),
      axis = unit(evaluateAnchor(road, hit.b, true)),
      sine = Math.abs(tangent[0] * axis[1] - tangent[1] * axis[0]),
      width = widthAt(road, hit.b),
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

/** Whether the moat round `wallId` can hold water: its ground nearly level, and near the water of a river it meets. */
export function townMoatHoldsWater(doc: VectorCityDocument, wallId: string): boolean {
  if (!doc.environment?.relief?.parts.length) return true;
  const { ring, offset } = moatCourse(doc, wallId),
    line = walkRing(outerMoatLine(ring, offset), DRY_DITCH.stepMeters),
    natural = reliefHeightFunction(doc.environment.relief),
    { waterAt } = vectorTerrainNow(doc),
    // The moat's water is cut to its line's lowest ground.
    grounds = line.map(natural),
    low = Math.min(...grounds);
  if (Math.max(...grounds) - low > WET_MOAT_MAX_FALL_METERS) return false;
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
    sea = (doc.site?.water ?? []).flatMap(w => w.polygons),
    open = line.map(
      p =>
        !containsRegion(sea, p) &&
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
