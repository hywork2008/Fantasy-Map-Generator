import { nearestOnPolyline, pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import { CASTLE_FEATURE_ID } from "@/city-editor/generators/vector/generation/castleIds";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import { offsetSimpleRing, regionArea, regionBoolean } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { pathSurface } from "@/city-editor/generators/vector/geometry/surfaces";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { SOGAMAE_DITCH_PREFIX, SOGAMAE_PREFIX } from "@/city-editor/generators/vector/sogamaeGround";
import { vectorTerrainNow } from "@/city-editor/generators/vector/terrain";
import { isJapaneseTown } from "@/city-editor/types/contracts/burgage";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { castleLandformFootprint } from "./castleLandform";
import { isNaturalRiverPath } from "./townMoat";

/**
 * The bank and moat round a Japanese town, its sogamae (docs/plan/ce-meshless-japanese-plot-patterns.md §5.8). It is no
 * wall: Shimogyo's moat was 6.5 m wide and 2 m deep, Kaizuka's about 3 ken (5.5 m), Odawara's a dry one of some 9 km
 * round castle and town. It is dug in stretches that stop at the roads, which cross on ground left standing, and at the
 * rivers and the shore; on uneven ground it is dry.
 */
const WIDTH_METERS: readonly [number, number] = [5.5, 7];
/** From the middle of the town's outer street to the moat's near edge: half the street, a verge and the bank. */
const STREET_TO_MOAT_METERS = 12;
/** Bays of the town's outline narrower than twice this are closed: the moat runs straight past them. */
const CLOSING_METERS = 80;
/** The rounded corners the closing leaves are cut straight, to within this. */
const STRAIGHT_METERS = 7;
/** Ground left standing either side of a road. */
const CAUSEWAY_METERS = 2.5;
/** A river or the shore this near guards the town itself: no second water is dug along it. */
const WATER_GAP_METERS = 25;
const CASTLE_GAP_METERS = 6;
/** A river this near is the town's moat on that side: its own ends there, and opens into it. */
const RIVER_GUARD_METERS = 75;
/** How far into the river's water it runs, and how far back along it a clear way to the river is looked for. */
const MOUTH_METERS = 1.5;
const MOUTH_BACK_METERS = 80;
const MOUTH_STEP_METERS = 6;
const MOUTH_MOST_METERS = 150;
/** A shorter stretch from the river back to it would moat an empty corner. */
const LEAST_LOOP_METERS = 320;
const EDGE_METERS = 12;
const STEP_METERS = 2;
const LEAST_STRETCH_METERS = 40;
const DRY = { depth: 3, floorWidth: 2, stepMeters: 10, runPoints: 12 };

/** Whether these settings dig one. */
export function hasSogamae(
  settings: Pick<GenerationSettings, "plotFabric" | "sogamae" | "descriptor"> &
    Partial<Pick<GenerationSettings, "config">>
): boolean {
  if (!isJapaneseTown(settings.plotFabric)) return false;
  if (settings.sogamae === "none" || settings.sogamae === "ring") return settings.sogamae === "ring";
  return (
    settings.plotFabric === "jp-temple-town" ||
    settings.plotFabric === "jp-enclosed-town" ||
    // Any other on its own, as one FMG walls: Kyoto's two halves and Komaki had theirs too.
    (settings.descriptor ? !!settings.descriptor.burg.walls : !!settings.config?.features.walls)
  );
}

/** Digs it round the town's land, and round the castle where that stands by the town. Mutates the document; false where
 * there is no room for any of it. */
export function digSogamae(doc: VectorCityDocument): boolean {
  const site = doc.site!,
    width = Math.round(makeRng(`${doc.recipe.seed}:sogamae`).range(...WIDTH_METERS) * 10) / 10,
    castle = doc.environment?.features[CASTLE_FEATURE_ID]?.boundary,
    hill = doc.environment?.relief?.parts.find(p => p.kind === "castle-landform"),
    ring = courseRound(site.domain, castle, STREET_TO_MOAT_METERS + width / 2);
  if (!ring) return false;
  const half = doc.frame.extentMeters / 2 - EDGE_METERS,
    roads = Object.values(doc.paths)
      .filter(p => p.role === "road")
      .map(p => ({
        line: samplePath(p).map(s => s.point),
        clear: Math.max(p.width.leftMeters, p.width.rightMeters) + CAUSEWAY_METERS
      })),
    barred = [
      ...allVectorWater(doc).map(p => ({ p, gap: WATER_GAP_METERS })),
      ...(castle ? [{ p: castle, gap: CASTLE_GAP_METERS }] : []),
      ...(hill?.kind === "castle-landform" ? [{ p: castleLandformFootprint(hill, 0), gap: 1 }] : []),
      ...Object.values(doc.placements).map(p => ({ p: p.site, gap: 1 }))
    ].map(({ p, gap }) => ({ rings: [p.outer, ...p.holes].map(r => [...r, r[0]]), p, gap: gap + width / 2 })),
    walked = ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length],
        n = Math.max(1, Math.ceil(distance(a, b) / STEP_METERS));
      return Array.from({ length: n }, (_, k) => ({
        p: [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n] as Point,
        corner: k === 0
      }));
    }),
    wet = !doc.environment?.relief?.parts.length,
    rivers = wet
      ? Object.values(doc.paths)
          .filter(isNaturalRiverPath)
          .map(p => ({
            line: samplePath(p).map(s => s.point),
            half: Math.min(p.width.leftMeters, p.width.rightMeters)
          }))
      : [],
    // A slanting road is cleared across the moat's whole width.
    open = walked.map(
      ({ p }) =>
        Math.max(Math.abs(p[0]), Math.abs(p[1])) <= half &&
        roads.every(r => nearestOnPolyline(p, r.line).dist > r.clear + width / 2) &&
        rivers.every(r => nearestOnPolyline(p, r.line).dist > RIVER_GUARD_METERS + r.half) &&
        barred.every(
          b =>
            !(pointInPolygon(p, b.p.outer) && !b.p.holes.some(h => pointInPolygon(p, h))) &&
            b.rings.every(r => nearestOnPolyline(p, r).dist > b.gap)
        )
    ),
    start = open.indexOf(false);
  // Every town has a road out; a ring without a break has no beginning to walk it from.
  if (start < 0) return false;
  const stretches: Point[][] = [];
  let run: (typeof walked)[number][] = [];
  for (let k = 1; k <= walked.length; k++) {
    const i = (start + k) % walked.length;
    if (open[i]) run.push(walked[i]);
    if (open[i] && k < walked.length) continue;
    const length = run.slice(1).reduce((n, q, j) => n + distance(run[j].p, q.p), 0);
    if (length >= LEAST_STRETCH_METERS) {
      const last = run.length - 1,
        kept = run.filter(
          (q, j) =>
            j === 0 || j === last || (q.corner && distance(q.p, run[0].p) > width && distance(q.p, run[last].p) > width)
        );
      stretches.push(kept.map(q => q.p));
    }
    run = [];
  }
  if (!stretches.length) return false;
  if (rivers.length) {
    const barredRings = barred.slice(allVectorWater(doc).length),
      clear = (p: Point) =>
        roads.every(r => nearestOnPolyline(p, r.line).dist > r.clear + width / 2) &&
        barredRings.every(
          b => !pointInPolygon(p, b.p.outer) && b.rings.every(ring => nearestOnPolyline(p, ring).dist > b.gap)
        );
    for (const points of stretches.splice(0)) {
      const long = points.slice(1).reduce((n, p, i) => n + distance(points[i], p), 0),
        last = openInto(points, rivers, clear);
      points.reverse();
      const first = openInto(points, rivers, clear);
      points.reverse();
      if (!(first && last && long < LEAST_LOOP_METERS)) stretches.push(points);
    }
  }
  const relief = doc.environment?.relief;
  if (relief?.parts.length) digDry(doc, relief, stretches, width);
  else
    stretches.forEach((points, k) => {
      const id = `${SOGAMAE_PREFIX}${k}`,
        path: VectorPath = {
          id,
          revision: 0,
          role: "river",
          origin: "automatic",
          editPolicy: "editable",
          source: curveSource(points, "polyline", false),
          width: { leftMeters: width / 2, rightMeters: width / 2, stations: [] }
        };
      try {
        pathSurface(path);
        doc.paths[id] = path;
      } catch {
        // A stretch folded on itself at a sharp turn is left undug.
      }
    });
  return true;
}

interface Course {
  line: Point[];
  half: number;
}
const farFrom = (p: Point, { line, half }: Course) => nearestOnPolyline(p, line).dist - half;

/** Runs the end of a moat straight into the river that broke it off, the shortest clear way; whether a river did. */
function openInto(points: Point[], rivers: readonly Course[], clear: (p: Point) => boolean): boolean {
  const end = points.at(-1)!,
    river = rivers.reduce((a, b) => (farFrom(end, b) < farFrom(end, a) ? b : a));
  if (farFrom(end, river) > RIVER_GUARD_METERS + 2 * STEP_METERS) return false;
  // Places back along the moat, and the river's water across from each.
  const back = [...points].reverse(),
    ways: { from: Point; to: Point; index: number; length: number }[] = [];
  let walked = 0;
  for (let i = 0; i + 1 < back.length && walked <= MOUTH_BACK_METERS; i++) {
    const [a, b] = [back[i], back[i + 1]],
      l = distance(a, b);
    for (let s = 0; s < l && walked + s <= MOUTH_BACK_METERS; s += MOUTH_STEP_METERS) {
      const from: Point = [a[0] + ((b[0] - a[0]) * s) / l, a[1] + ((b[1] - a[1]) * s) / l];
      for (const q of stepped(river.line, MOUTH_STEP_METERS)) {
        const d = distance(from, q),
          reach = d - river.half + MOUTH_METERS;
        if (reach < 4 || d > MOUTH_MOST_METERS) continue;
        const to: Point = [from[0] + ((q[0] - from[0]) * reach) / d, from[1] + ((q[1] - from[1]) * reach) / d];
        // Not doubling back along itself, and no long slant beside the river.
        if (((to[0] - from[0]) * (b[0] - a[0]) + (to[1] - from[1]) * (b[1] - a[1])) / (reach * l) > 0.3) continue;
        if (farFrom(to, river) > 0) continue;
        ways.push({ from, to, index: i, length: reach + (walked + s) * 0.5 });
      }
    }
    walked += l;
  }
  const way = ways
    .sort((a, b) => a.length - b.length)
    .find(({ from, to }) => stepped([from, to], STEP_METERS).slice(0, -1).every(clear));
  if (way)
    points.splice(
      points.length - 1 - way.index,
      way.index + 1,
      ...(distance(way.from, points[points.length - 1 - way.index - 1]) > 0.5 ? [way.from] : []),
      way.to
    );
  return true;
}

/** A line's own points with others between them, at most `step` apart. */
function stepped(line: readonly Point[], step: number): Point[] {
  return line.flatMap((b, i): Point[] => {
    if (!i) return [b];
    const a = line[i - 1],
      n = Math.max(1, Math.ceil(distance(a, b) / step));
    return Array.from(
      { length: n },
      (_, k): Point => [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]
    );
  });
}

/** The moat's middle line: the town's outline with its narrow bays closed, `out` metres beyond it. It runs
 * anticlockwise, so the town lies on its left. */
function courseRound(land: VectorPolygon[], castle: VectorPolygon | undefined, out: number): Point[] | undefined {
  const largest = (polygons: VectorPolygon[]) =>
      polygons.reduce<VectorPolygon | undefined>((a, b) => (!a || regionArea(b) > regionArea(a) ? b : a), undefined),
    grown = [...land, ...(castle ? [castle] : [])].flatMap(p => {
      const ring = offsetSimpleRing(p.outer, out + CLOSING_METERS);
      return ring ? [{ outer: ring, holes: [] }] : [];
    }),
    joined = largest(regionBoolean(grown, [], "union")),
    back = joined && offsetSimpleRing(joined.outer, -CLOSING_METERS);
  if (!back || back.length < 3) return undefined;
  const ring = straightened(back);
  if (ring.length < 3) return undefined;
  return polygonArea(ring) > 0 ? ring.reverse() : ring;
}

/** A ring of the corners that matter: those a straight run between two others would miss by `STRAIGHT_METERS`. */
function straightened(ring: Point[]): Point[] {
  const far = ring.reduce((best, p, i) => (distance(p, ring[0]) > distance(ring[best], ring[0]) ? i : best), 0),
    run = (line: Point[]): Point[] => {
      const ends = [line[0], line.at(-1)!];
      let worst = 0,
        at = 0;
      line.forEach((p, i) => {
        const { dist } = nearestOnPolyline(p, ends);
        if (dist > worst) [worst, at] = [dist, i];
      });
      return worst > STRAIGHT_METERS ? [...run(line.slice(0, at + 1)).slice(0, -1), ...run(line.slice(at))] : ends;
    };
  return [...run(ring.slice(0, far + 1)).slice(0, -1), ...run([...ring.slice(far), ring[0]]).slice(0, -1)];
}

type Relief = NonNullable<NonNullable<VectorCityDocument["environment"]>["relief"]>;
/** A dry moat: its floor follows the ground. */
function digDry(doc: VectorCityDocument, relief: Relief, stretches: readonly Point[][], width: number): void {
  const ground = vectorTerrainNow(doc).heightAt;
  let number = 0;
  const works = stretches.flatMap(points => {
    const line = points.flatMap((b, i): Point[] => {
        if (!i) return [b];
        const a = points[i - 1],
          n = Math.max(1, Math.ceil(distance(a, b) / DRY.stepMeters));
        return Array.from(
          { length: n },
          (_, k): Point => [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]
        );
      }),
      runs: Point[][] = [];
    for (let k = 0; k < line.length - 1; k += DRY.runPoints) runs.push(line.slice(k, k + DRY.runPoints + 1));
    return runs.map(run => {
      const floors = run.map(p => ground(p) - DRY.depth);
      return {
        kind: "ditch" as const,
        id: `${SOGAMAE_DITCH_PREFIX}${number++}`,
        line: run,
        closed: false,
        widthMeters: width,
        floorWidthMeters: DRY.floorWidth,
        floorMeters: Math.min(...floors),
        floorsMeters: floors
      };
    });
  });
  relief.earthworks = [...relief.earthworks, ...works];
}
