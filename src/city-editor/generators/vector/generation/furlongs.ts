import { Delaunay } from "d3";
import { pointInPolygon, polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import {
  containsRegion,
  convexIntersection,
  regionArea,
  regionBoolean,
  regionSurelyWithin
} from "@/city-editor/generators/vector/geometry/regions";
import { simpleContour } from "@/city-editor/generators/vector/geometry/surfaces";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { VectorFurlong, VectorFurlongCourse } from "@/city-editor/types/vector/landUse";
import { contourAngle, type GroundSlope } from "./steepLand";

/**
 * Spacing of the furlong seeds. A selion was nominally a furlong (220 yd, about 200 m) long (Wikipedia "Selion";
 * Slater 1907 on Laxton: "a normal length of one furlong"), and a furlong held up to forty selions side by side
 * (Rackham, quoted in "Selion"): some tens of metres to some 280 m across. Hypothesis within those bounds.
 */
const FURLONG_SPACING = 180;
/**
 * Selion width in metres. Ridge and furrow runs "from about 5 yards (4.6 m) up to a chain wide (22 yards, about
 * 20 metres)" (Wikipedia "Ridge and furrow"); Laxton's lands are "a pretty uniform width of 5½ yards" (Slater 1907).
 * Drawn from 4.6–14.6 m, mostly near the narrow end.
 */
const SELION_MIN_METERS = 4.6;
const SELION_SPREAD_METERS = 10;
/** Half the headland left round every bundle, where the plough team turns; it doubles as the field track. */
const HEADLAND_HALF_METERS = 4;
/** A bundle smaller than this stays unstripped arable (a gore, a corner by the road). */
const MIN_FURLONG_M2 = 2500;
/** Strips narrower than this after clipping are slivers at the bundle's edge. */
const MIN_STRIP_M2 = 150;
/** Samples along each strip, enough for a smooth reversed S. */
const STRIP_SAMPLES = 12;

/** How a kind of ground is divided into fields. */
export interface FieldStyle {
  /** Of the bundles' ids. */
  prefix: string;
  spacingMeters: number;
  headlandHalfMeters: number;
  /** Each bundle's strips are this wide, and cut across into parcels this long. */
  stripMeters: readonly [number, number];
  parcelMeters: readonly [number, number];
  /** Drawn for each bundle. */
  courses: readonly VectorFurlongCourse[];
}
/**
 * Small fields of a Japanese village or town (docs/plan/ce-meshless-japanese-plot-patterns.md §6.2): sizes are
 * hypotheses. On level ground they lie square to one another, as on the plains whose fields kept the lines of the
 * ancient land grid (jori) without its even one-cho squares; on a slope each bundle follows the contour.
 */
const JP_FIELDS: Readonly<Record<"dry" | "paddy", FieldStyle>> = {
  dry: {
    prefix: "furlong",
    spacingMeters: 75,
    headlandHalfMeters: 1,
    stripMeters: [7, 14],
    parcelMeters: [20, 45],
    // Barley or wheat, and millet, beans or buckwheat.
    courses: ["winter", "spring"]
  },
  paddy: {
    prefix: "paddy",
    spacingMeters: 85,
    headlandHalfMeters: 0.8,
    stripMeters: [9, 17],
    parcelMeters: [22, 55],
    courses: ["paddy"]
  }
};
/** The parcels a city's fields are sized for: a wide countryside has larger ones. The bundles' edges cut about half as
 * many again, which stays well within what a document may hold (`MAX_STRIPS`). */
const MAX_PARCELS = { dry: 1300, paddy: 2300 };
const MAX_BUNDLES = { dry: 170, paddy: 300 };
/** What a document may hold of both together (512 bundles, 8,000 strips), shared out: woods, rivers and roads cut more
 * bundles in two than the sizes reckon with, and the fields are then laid again larger. */
const MOST_BUNDLES = { dry: 190, paddy: 320 };
const MOST_PARCELS = { dry: 2900, paddy: 5000 };
const LAYINGS = 4;

/** The dry fields or the paddies of a Japanese village or town. */
export function vectorJapaneseFields(
  kind: "dry" | "paddy",
  regions: VectorPolygon[],
  roads: Point[][],
  seed: string,
  centre: Point,
  slope?: GroundSlope
): VectorFurlong[] {
  const style = JP_FIELDS[kind],
    area = regions.reduce((n, r) => n + regionArea(r), 0),
    mean = ([a, b]: readonly [number, number]) => (a + b) / 2,
    parcel = Math.max(1, Math.sqrt(area / (MAX_PARCELS[kind] * mean(style.stripMeters) * mean(style.parcelMeters))));
  for (let larger = 1, laying = 1; ; laying++) {
    const wider = ([a, b]: readonly [number, number]) => [a * parcel * larger, b * parcel * larger] as const,
      fields = vectorFurlongs(regions, roads, `${seed}:${kind}`, centre, 3, slope, {
        ...style,
        spacingMeters: Math.max(style.spacingMeters, Math.sqrt(area / (0.87 * MAX_BUNDLES[kind]))) * larger,
        stripMeters: wider(style.stripMeters),
        parcelMeters: wider(style.parcelMeters)
      }),
      over = Math.max(
        fields.length / MOST_BUNDLES[kind],
        fields.reduce((n, f) => n + f.strips.length, 0) / MOST_PARCELS[kind]
      );
    if (over <= 1 || laying === LAYINGS) return fields;
    larger *= Math.sqrt(over) * 1.06;
  }
}

/**
 * A convex ring moved in by `d` on every side (the Voronoi cells are convex), as the ring clipped by each side's
 * half-plane moved inward; undefined when it closes up.
 */
function insetConvex(ring: Point[], d: number): Point[] | undefined {
  const n = ring.length,
    sign = ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * p[1], 0) > 0 ? 1 : -1;
  let out = ring;
  for (let i = 0; i < n && out.length >= 3; i++) {
    const a = ring[i],
      b = ring[(i + 1) % n],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    // Signed distance inside the side, less d.
    const side = (p: Point) => (sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]))) / l - d,
      next: Point[] = [];
    out.forEach((p, k) => {
      const q = out[(k + 1) % out.length],
        sp = side(p),
        sq = side(q);
      if (sp >= 0) next.push(p);
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq);
        next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    out = next;
  }
  if (out.length < 3) return undefined;
  const area = Math.abs(
    out.reduce((s, p, i) => s + p[0] * out[(i + 1) % out.length][1] - out[(i + 1) % out.length][0] * p[1], 0)
  );
  return area > 1 && simpleContour(out, true) ? out : undefined;
}

/** Direction of the road segment nearest `p`, or undefined with no road. */
function nearestRoadAngle(p: Point, roads: Point[][]): number | undefined {
  let best = Number.POSITIVE_INFINITY,
    angle: number | undefined;
  for (const line of roads)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        l2 = dx * dx + dy * dy;
      if (l2 < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)),
        d = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
      if (d < best) {
        best = d;
        angle = Math.atan2(dy, dx);
      }
    }
  return angle;
}

/** Bearing of the longest road, from end to end. */
function longestRoadAngle(roads: Point[][]): number {
  let best = 0,
    angle = 0;
  for (const line of roads) {
    const [a, b] = [line[0], line.at(-1)!],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l <= best) continue;
    best = l;
    angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
  return angle;
}

/** How much longer or shorter than the spacing a side of a square bundle may be. */
const SQUARE_SPREAD = 0.3;

/** Oblong bundles over a box, square to one bearing: columns of uneven width, each cut across at places of its own. */
function squareBundles(
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  spacing: number,
  bearing: number,
  rng: ReturnType<typeof makeRng>
): { middle: Point; ring: Point[] }[] {
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2],
    reach = Math.hypot(x1 - x0, y1 - y0) / 2,
    [c, s] = [Math.cos(bearing), Math.sin(bearing)],
    at = (u: number, v: number): Point => [cx + u * c - v * s, cy + u * s + v * c],
    side = () => spacing * rng.range(1 - SQUARE_SPREAD, 1 + SQUARE_SPREAD),
    out: { middle: Point; ring: Point[] }[] = [];
  for (let u = -reach; u < reach; ) {
    const to = u + side();
    for (let v = -reach - rng() * spacing; v < reach; ) {
      const end = v + side();
      out.push({ middle: at((u + to) / 2, (v + end) / 2), ring: [at(u, v), at(to, v), at(to, end), at(u, end)] });
      v = end;
    }
    u = to;
  }
  return out;
}

/** Whether the ring turns one way only (collinear runs allowed). */
function isConvexRing(ring: Point[]): boolean {
  let sign = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      c = ring[(i + 2) % ring.length],
      cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return sign !== 0;
}
/** The bundle's mean slope, so one bank or hollow does not turn it. */
const bundleSlope =
  (slope: GroundSlope, points: Point[]): GroundSlope =>
  () => {
    const gs = points.map(slope);
    return { x: gs.reduce((n, g) => n + g.x, 0) / gs.length, y: gs.reduce((n, g) => n + g.y, 0) / gs.length };
  };
/** Small fields are many: their corners are kept to the centimetre, which a document of a large town has room for.
 * Rounded towards the middle of the map, never past its edge. */
const centimetres = (r: VectorPolygon): VectorPolygon => {
  const round = (ring: Point[]) => ring.map((p): Point => [Math.trunc(p[0] * 100) / 100, Math.trunc(p[1] * 100) / 100]);
  return { outer: round(r.outer), holes: r.holes.map(round) };
};
const ok = (r: VectorPolygon) =>
  r.outer.length >= 3 && simpleContour(r.outer, true) && r.holes.every(h => simpleContour(h, true));

/**
 * The open fields of the arable (pre-acceptance U5c): the arable is cut into furlongs, bundles of a few to some tens
 * of parallel strips about a furlong long, each bundle turned its own way, square to or along the road nearest it.
 * Every bundle keeps a headland round it, where the plough team turns and the carts go; the strips bend in a gentle
 * reversed S. Corners and gores too small for a bundle stay plain arable.
 */
export function vectorFurlongs(
  arable: VectorPolygon[],
  roads: Point[][],
  seed: string,
  centre: Point,
  /** 3: winter corn, spring corn, fallow; 2: corn and fallow (the dry south). */
  fields: 2 | 3 = 3,
  /** The ground's slope on natural relief: a sloping bundle's strips run along the contour (P8h). */
  slope?: GroundSlope,
  /** Fields other than the open fields' long ploughed strips. */
  style?: FieldStyle
): VectorFurlong[] {
  const spacing = style?.spacingMeters ?? FURLONG_SPACING,
    // A small field is a bundle of its own where a gore of the open field is left plain.
    least = style ? MIN_FURLONG_M2 / 8 : MIN_FURLONG_M2,
    leastStrip = style ? MIN_STRIP_M2 / 5 : MIN_STRIP_M2;
  if (!arable.length) return [];
  const rng = makeRng(`${seed}:furlongs`),
    // The great fields as sectors round the town, each in one course of the rotation this year.
    turn = rng() * Math.PI * 2,
    courses: VectorFurlongCourse[] = fields === 3 ? ["winter", "spring", "fallow"] : ["winter", "fallow"],
    fieldOf = (p: Point) => {
      const a = (Math.atan2(p[1] - centre[1], p[0] - centre[0]) - turn + Math.PI * 4) % (Math.PI * 2);
      return Math.min(fields - 1, Math.floor((a / (Math.PI * 2)) * fields));
    };
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const r of arable)
    for (const [x, y] of r.outer) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  const level = style && !slope,
    bearing = level ? longestRoadAngle(roads) : 0,
    squares = level ? squareBundles([x0, y0, x1, y1], spacing, bearing, rng) : [];
  const seeds: Point[] = squares
    .filter(({ middle, ring }) => containsRegion(arable, middle) || ring.some(p => containsRegion(arable, p)))
    .map(({ middle }) => middle);
  const squareOf = new Map(squares.map(({ middle, ring }) => [middle, ring]));
  for (let y = y0 + spacing / 2; !level && y < y1; y += spacing * 0.87)
    for (let x = x0 + spacing / 2; x < x1; x += spacing) {
      const p: Point = [x + rng.range(-0.35, 0.35) * spacing, y + rng.range(-0.35, 0.35) * spacing];
      if (containsRegion(arable, p)) seeds.push(p);
    }
  if (seeds.length < 2) return [];
  const voronoi = level ? undefined : Delaunay.from(seeds).voronoi([x0 - 1, y0 - 1, x1 + 1, y1 + 1]),
    furlongs: VectorFurlong[] = [];
  seeds.forEach((s, i) => {
    const cell = squareOf.get(s) ?? voronoi?.cellPolygon(i)?.slice(0, -1);
    if (!cell) return;
    const ring = insetConvex(
      cell.map(([x, y]) => [x, y] as Point),
      style?.headlandHalfMeters ?? HEADLAND_HALF_METERS
    );
    if (!ring) return;
    // Most bundles lie wholly in the arable: their outline is the (convex) ring itself.
    const whole = regionSurelyWithin({ outer: ring, holes: [] }, arable),
      outline = (
        whole
          ? [{ outer: polygonArea(ring) > 0 ? [...ring].reverse() : ring, holes: [] }]
          : regionBoolean([{ outer: ring, holes: [] }], arable, "intersection")
      ).filter(r => ok(r) && regionArea(r) >= least);
    if (!outline.length) return;
    // A convex outline (the ring itself, or the ring cut by one straight edge of the arable) clips strips directly.
    const convexClip = whole
      ? ring
      : outline.length === 1 && !outline[0].holes.length && isConvexRing(outline[0].outer)
        ? outline[0].outer
        : undefined;
    const road = level ? bearing : nearestRoadAngle(s, roads),
      flat = (road ?? rng() * Math.PI) + (rng() < 0.5 ? 0 : Math.PI / 2),
      contour = slope ? contourAngle(bundleSlope(slope, [s, ...ring]), s) : undefined,
      angle = contour ?? flat,
      ux = Math.cos(angle),
      uy = Math.sin(angle);
    // The bundle in its own frame: u along the strips, v across them.
    let u0 = Infinity,
      u1 = -Infinity,
      v0 = Infinity,
      v1 = -Infinity;
    for (const [x, y] of ring) {
      const u = (x - s[0]) * ux + (y - s[1]) * uy,
        v = -(x - s[0]) * uy + (y - s[1]) * ux;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const width = style ? rng.range(...style.stripMeters) : SELION_MIN_METERS + SELION_SPREAD_METERS * rng() ** 2,
      bend = style ? 0 : Math.min(7, (u1 - u0) * 0.035) * (rng() < 0.5 ? -1 : 1),
      // A reversed S: the plough swings out at the start of the strip and back at its end.
      shift = (u: number) => bend * Math.sin(Math.PI * ((u - u0) / (u1 - u0) - 0.5)),
      at = (u: number, v: number): Point => [s[0] + u * ux - v * uy, s[1] + u * uy + v * ux],
      strips: VectorPolygon[] = [];
    const pad = Math.abs(bend) + 1;
    for (let v = v0 - pad; v < v1 + pad; v += width) {
      const runs: Point[][] = [];
      if (style)
        for (let u = u0 - rng() * style.parcelMeters[0]; u < u1; ) {
          const end = u + rng.range(...style.parcelMeters);
          runs.push([at(u, v), at(end, v), at(end, v + width), at(u, v + width)]);
          u = end;
        }
      else {
        const us = Array.from({ length: STRIP_SAMPLES + 1 }, (_, k) => u0 + ((u1 - u0) * k) / STRIP_SAMPLES);
        runs.push([...us.map(u => at(u, v + shift(u))), ...us.reverse().map(u => at(u, v + width + shift(u)))]);
      }
      for (const strip of runs) {
        // Skip strips wholly off the bundle before clipping.
        if (!strip.some(p => pointInPolygon(p, ring)) && !ring.some(p => pointInPolygon(p, strip))) continue;
        // Within a convex outline a strip is clipped edge by edge; elsewhere, or in pieces, by the kernel.
        const pieces =
          (convexClip ? convexIntersection(strip, convexClip) : undefined) ??
          regionBoolean([{ outer: strip, holes: [] }], outline, "intersection");
        strips.push(...(style ? pieces.map(centimetres) : pieces).filter(r => ok(r) && regionArea(r) >= leastStrip));
      }
    }
    if (strips.length >= 2) {
      const field = fieldOf(s);
      furlongs.push({
        id: `${style?.prefix ?? "furlong"}-${furlongs.length}`,
        angle,
        field,
        course: style ? style.courses[rng.int(0, style.courses.length)] : courses[field],
        outline,
        strips
      });
    }
  });
  return furlongs;
}
