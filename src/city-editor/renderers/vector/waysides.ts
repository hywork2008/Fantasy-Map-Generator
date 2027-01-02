import RBush from "rbush";
import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { cellHouseCount, cellHouseRing, unpackLine, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { CAPITAL_VERGE_METERS } from "@/city-editor/generators/vector/generation/mansion";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { isVillageFabric, type PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { growthRandom } from "@/utils/urbanMorphology";
import { angleTo, type JapaneseModel } from "./japaneseModels";
import { COMPOUND_LEAST_METERS } from "./plotSurfaces";
import type { VectorRenderSurface } from "./renderDataTypes";
import { isEdo } from "./waysidePeriod";

/**
 * The stone Jizo and the small shrines of Inari by the streets of a Japanese town or village, and the Inari in the
 * compounds of the lord's men (docs/plan/ce-meshless-japanese-waysides.md). Derived from the finished drawing, never
 * saved. The Jizo by a temple's gate and the quarters' Inari shrines stand in their precincts (`japaneseFacilityModels`).
 */
export const WAYSIDE_ROLE = "wayside";

/** People to each, the most of them in a town, and how far apart they stand. Hypotheses. */
const JIZO = { people: 450, most: 12, apart: 90 };
const INARI = { people: 900, least: 300, most: 8, apart: 130 };
/** Share of the crossings' Jizo that stand in a little hall. */
const HALL_SHARE = 0.5;
/** Share of the compounds with an Inari of their own, before the Edo period and in it. */
const COMPOUND_SHARE = { before: 0.12, edo: 0.35 };
/** The torii of a small shrine, of a great one's measure, and how far it stands before the cell. */
const SMALL_TORII = { scale: 0.58, ahead: 2.1 };
/** The ground each takes along the street and back from it, and how far its front keeps from the street. */
const GROUND = { jizo: [1.1, 0.9], hall: [1.9, 1.7], inari: [3.3, 3.5], compound: [2.1, 2.3] } as const;
const SETBACK_METERS = 0.15;
const CLEAR_METERS = 0.25;
/** A town's road leaves it where no house has stood within this of it, and its Jizo stands within the next metres. */
export const HOUSE_REACH_METERS = 28;
const EXIT_METERS = [3, 40] as const;
/** How near a corner a Jizo of a crossing stands. */
export const CORNER_METERS = 9;

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export const boxOf = (ring: readonly Point[], pad = 0): Box => ({
  minX: Math.min(...ring.map(p => p[0])) - pad,
  minY: Math.min(...ring.map(p => p[1])) - pad,
  maxX: Math.max(...ring.map(p => p[0])) + pad,
  maxY: Math.max(...ring.map(p => p[1])) + pad
});
export const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export interface Waysides {
  models: JapaneseModel[];
  rings: Point[][];
}

/** A place beside a street: its front's middle, the way along the street, and the way out to it. */
export interface Place {
  at: Point;
  out: Point;
  key: string;
}

export const rectangle = ({ at: [x, y], out: [ox, oy] }: Place, [width, depth]: readonly [number, number]): Point[] =>
  [
    [-width / 2, 0],
    [width / 2, 0],
    [width / 2, -depth],
    [-width / 2, -depth]
  ].map(([s, t]): Point => [x - oy * s + ox * t, y + ox * s + oy * t]);

/** Grounds nothing is raised on: a Jizo may stand on a yard's corner by the street, a shrine on vacant ground alone. */
const YARDS: ReadonlySet<string> = new Set(["yard", "mansion-yard"]);

/** What is drawn already, asked whether a rectangle is clear of it. */
export function freeGround(surfaces: readonly VectorRenderSurface[], sites: readonly Point[][]) {
  const index = new RBush<Box & { outer: readonly Point[]; holes: readonly Point[][]; yard: boolean }>();
  index.load([
    ...surfaces.flatMap(({ kind, pieceRole = "", polygons }) =>
      kind === "region" || kind === "block" || pieceRole.startsWith("land-use-") || pieceRole === "ground"
        ? []
        : polygons.map(({ outer, holes }) => ({ ...boxOf(outer), outer, holes, yard: YARDS.has(pieceRole) }))
    ),
    ...sites.map(outer => ({ ...boxOf(outer), outer, holes: [], yard: false }))
  ]);
  const middles = (ring: readonly Point[]) =>
    ring.map((p, i): Point => {
      const q = ring[(i + 1) % ring.length];
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    });
  return {
    clear(ring: readonly Point[], onYards: boolean): boolean {
      const probes = [...ring, ...middles(ring), polygonCentroid([...ring])];
      return !index.search(boxOf(ring, CLEAR_METERS)).some(({ outer, holes, yard }) => {
        if (yard && onYards) return false;
        return (
          probes.some(p => pointInPolygon(p, [...outer]) && !holes.some(h => pointInPolygon(p, h))) ||
          [...outer, ...middles(outer)].some(p => pointInPolygon(p, [...ring])) ||
          // A street's edge may come close; a wall may not.
          ring.some(p => nearestOnPolyline(p, [...outer, outer[0]]).dist < (yard ? 0 : SETBACK_METERS * 0.6))
        );
      });
    },
    take(ring: Point[]) {
      index.insert({ ...boxOf(ring), outer: ring, holes: [], yard: false });
    }
  };
}

export interface Street {
  id: string;
  points: Point[];
  half: number;
  road: boolean;
}

/** The streets, lanes and main roads as drawn. */
export function streetsOf(doc: VectorCityDocument): Street[] {
  const { districts = {}, cells = {} } = doc.fabric ?? {};
  return [
    ...[...Object.values(districts), ...Object.values(cells)].flatMap(owner => {
      const lines = "streets" in owner ? owner.streets : owner.lanes,
        detached = new Set((owner.detachedLines ?? []).map(l => l.index));
      return lines.widths.flatMap((width, i) =>
        detached.has(i)
          ? []
          : [{ id: `${owner.id}:${i}`, points: unpackLine(lines, i, owner.origin), half: width / 2, road: false }]
      );
    }),
    ...Object.values(doc.paths).flatMap(path =>
      path.role === "road"
        ? [
            {
              id: path.id,
              points: samplePath(path).map(s => s.point),
              half: Math.max(path.width.leftMeters, path.width.rightMeters),
              road: true
            }
          ]
        : []
    )
  ].filter(street => street.points.length > 1);
}

/** Places along both sides of a street every `step` metres, with how far along it each lies. */
export function placesBeside(
  { id, points, half }: Street,
  step: number,
  from = step / 2
): (Place & { along: number })[] {
  const places: (Place & { along: number })[] = [];
  let walked = 0,
    next = from;
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i], points[i + 1]],
      l = gap(a, b);
    if (l < 1e-6) continue;
    const u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (; next <= walked + l; next += step)
      for (const side of [-1, 1]) {
        const out: Point = [u[1] * side, -u[0] * side],
          t = next - walked,
          off = half + SETBACK_METERS;
        places.push({
          at: [a[0] + u[0] * t - out[0] * off, a[1] + u[1] * t - out[1] * off],
          out,
          key: `${id}:${Math.round(next)}:${side}`,
          along: next
        });
      }
    walked += l;
  }
  return places;
}

/** Where three ways or more meet: the ends of streets that lie on another, and the crossings of any two. */
export function crossingsOf(streets: readonly Street[]): Point[] {
  const index = new RBush<Box & { street: number; a: Point; b: Point }>();
  index.load(
    streets.flatMap(({ points }, street) =>
      points.slice(1).map((b, i) => ({ ...boxOf([points[i], b]), street, a: points[i], b }))
    )
  );
  const found: Point[] = [],
    note = (p: Point) => {
      if (!found.some(q => gap(p, q) < CORNER_METERS)) found.push(p);
    };
  streets.forEach(({ points, half }, street) => {
    for (const end of [points[0], points.at(-1)!])
      for (const item of index.search(boxOf([end], half + 3)))
        if (item.street !== street && nearestOnPolyline(end, [item.a, item.b]).dist < streets[item.street].half + 0.6)
          note(end);
  });
  for (const s of index.all())
    for (const o of index.search(s)) {
      if (o.street <= s.street) continue;
      const [ux, uy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]],
        [vx, vy] = [o.b[0] - o.a[0], o.b[1] - o.a[1]],
        cross = ux * vy - uy * vx;
      if (Math.abs(cross) < 1e-6) continue;
      const t = ((o.a[0] - s.a[0]) * vy - (o.a[1] - s.a[1]) * vx) / cross,
        k = ((o.a[0] - s.a[0]) * uy - (o.a[1] - s.a[1]) * ux) / cross;
      if (t >= 0 && t <= 1 && k >= 0 && k <= 1) note([s.a[0] + ux * t, s.a[1] + uy * t]);
    }
  return found;
}

/** The places where the town's main roads leave its last houses. */
export function exitsOf(streets: readonly Street[], houses: readonly Point[], center: Point): Place[][] {
  const index = new RBush<Box>();
  index.load(houses.map(p => boxOf([p])));
  const housed = (p: Point) => index.search(boxOf([p], HOUSE_REACH_METERS)).length > 0;
  return streets
    .filter(s => s.road)
    .flatMap(street => {
      const all = placesBeside(street, 2, 1),
        built = all.filter(p => housed(p.at));
      if (!built.length) return [];
      const [first, last] = [built[0].along, built.at(-1)!.along],
        // The way in and the way out, each only where it leads off from the town.
        beyond = (from: number, sign: 1 | -1) =>
          all
            .filter(p => (p.along - from) * sign > EXIT_METERS[0] && (p.along - from) * sign < EXIT_METERS[1])
            .sort((p, q) => (p.along - q.along) * sign),
        leads = (places: Place[]) =>
          places.length > 8 && gap(places.at(-1)!.at, center) > gap(places[0].at, center) ? [places] : [];
      return [...leads(beyond(first, -1)), ...leads(beyond(last, 1))];
    });
}

/** The Jizo and Inari of a town, and the ground of each. */
export function townWaysides(
  doc: VectorCityDocument,
  fabric: PlotFabric,
  surfaces: readonly VectorRenderSurface[],
  frame: { center: Point; extent: number }
): Waysides {
  const out: Waysides = { models: [], rings: [] },
    cells = Object.values(doc.fabric?.cells ?? {});
  if (!cells.length) return out;
  const seed = doc.recipe.seed,
    edo = isEdo(doc.context.historicalPeriod),
    bib = edo ? "-bib" : "",
    people = doc.urban?.report.targetPopulation ?? 0,
    village = isVillageFabric(fabric) && fabric !== "jp-road-town",
    sites = Object.values(doc.placements).flatMap(p => (p.building?.kind === "facility" ? [p.site.outer] : [])),
    ground = freeGround(surfaces, sites),
    houses = cells.flatMap(cell =>
      Array.from({ length: cellHouseCount(cell) }, (_, i) => polygonCentroid(cellHouseRing(cell, i)))
    ),
    streets = streetsOf(doc),
    half = frame.extent / 2 - 4,
    inFrame = ([x, y]: Point) => Math.abs(x - frame.center[0]) < half && Math.abs(y - frame.center[1]) < half,
    draw = (key: string) => growthRandom(`${seed}:wayside:${key}`);
  const stand = (place: Place, size: readonly [number, number], onYards: boolean, build: () => JapaneseModel[]) => {
    const ring = rectangle(place, size);
    if (!ring.every(inFrame) || !ground.clear(ring, onYards)) return false;
    ground.take(ring);
    out.rings.push(ring);
    out.models.push(...build());
    return true;
  };
  /** A part in the middle of a place's ground, `back` metres behind its front. */
  const piece = (part: string, { at, out: [ox, oy], key }: Place, back: number, scale = 1): JapaneseModel => ({
    part,
    center: [at[0] - ox * back, at[1] - oy * back],
    angle: angleTo([ox, oy]),
    scale: [scale, scale, scale],
    shade: 0.9 + 0.2 * draw(`${key}:shade`)
  });
  const jizo = (place: Place, hall: boolean) =>
    (hall &&
      stand(place, GROUND.hall, true, () => [
        piece(`jp.jizo.hall${bib}`, place, japaneseTownPart("jp.jizo.hall")!.size[2] / 2 + 0.3)
      ])) ||
    stand(place, GROUND.jizo, true, () => [piece(`jp.jizo.single${bib}`, place, 0.45)]);

  // Where the roads leave the last houses, as at a village's or a street's end.
  const stood: Point[] = [],
    most = Math.min(JIZO.most, Math.max(1, Math.round(people / JIZO.people)));
  for (const places of exitsOf(streets, houses, doc.site?.center ?? frame.center)) {
    if (stood.length >= Math.ceil(most / 2)) break;
    const place = places.find(
      p => !stood.some(q => gap(p.at, q) < JIZO.apart) && jizo(p, draw(`${p.key}:hall`) < HALL_SHARE)
    );
    if (place) stood.push(place.at);
  }
  // Then by the crossings, in an order of the town's own.
  const corners = crossingsOf(streets)
    .filter(c => houses.some(h => gap(h, c) < HOUSE_REACH_METERS))
    .sort((a, b) => draw(a.map(Math.round).join()) - draw(b.map(Math.round).join()));
  const beside = new RBush<Box & { place: Place }>();
  beside.load(streets.flatMap(s => placesBeside(s, 1.2, 0.6).map(place => ({ ...boxOf([place.at]), place }))));
  for (const corner of corners) {
    if (stood.length >= most) break;
    if (stood.some(q => gap(corner, q) < JIZO.apart)) continue;
    const place = beside
      .search(boxOf([corner], CORNER_METERS))
      .map(item => item.place)
      .sort((p, q) => gap(p.at, corner) - gap(q.at, corner))
      .find(p => jizo(p, draw(`${p.key}:hall`) < HALL_SHARE));
    if (place) stood.push(place.at);
  }

  if (!village && people >= INARI.least) {
    const shrines: Point[] = [],
      count = Math.min(INARI.most, Math.max(1, Math.round(people / INARI.people))),
      near = new RBush<Box>();
    near.load(houses.map(p => boxOf([p])));
    const places = streets
      .flatMap(s => placesBeside(s, 5))
      .filter(p => near.search(boxOf([p.at], HOUSE_REACH_METERS)).length > 1)
      .map(place => ({ place, order: draw(place.key) }))
      .sort((p, q) => p.order - q.order);
    for (const { place } of places) {
      if (shrines.length >= count) break;
      if (shrines.some(q => gap(place.at, q) < INARI.apart)) continue;
      if (
        stand(place, GROUND.inari, false, () => [
          piece("jp.torii", place, 0.3, SMALL_TORII.scale),
          piece("jp.inari", place, 0.3 + SMALL_TORII.ahead)
        ])
      )
        shrines.push(place.at);
    }
  }
  if (fabric !== "jp-castle-town" && fabric !== "jp-capital-town") return out;
  const verge = (fabric === "jp-capital-town" ? CAPITAL_VERGE_METERS + 1.5 : 1.3) + CLEAR_METERS;
  for (const cell of cells) {
    const packed = cell.plots;
    packed?.offsets.forEach((start, i) => {
      const key = `${cell.id}:inari:${i}`,
        [a, b] = unpackPoints(packed.fronts, cell.origin, i * 2, i * 2 + 2),
        front = gap(a, b);
      if (front < COMPOUND_LEAST_METERS || draw(key) >= (edo ? COMPOUND_SHARE.edo : COMPOUND_SHARE.before)) return;
      const ring = unpackPoints(packed.coords, cell.origin, start, packed.offsets[i + 1] ?? packed.coords.length / 2);
      if (!houses.some(h => pointInPolygon(h, ring))) return;
      const u: Point = [(b[0] - a[0]) / front, (b[1] - a[1]) / front],
        middle = polygonCentroid(ring),
        sign = (middle[0] - a[0]) * -u[1] + (middle[1] - a[1]) * u[0] < 0 ? -1 : 1,
        v: Point = [-u[1] * sign, u[0] * sign],
        deep = Math.max(...ring.map(p => (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1])),
        [width, depth] = GROUND.compound;
      // In a back corner, looking toward the front.
      for (const side of draw(`${key}:side`) < 0.5 ? [0, 1] : [1, 0])
        for (let shift = 0; shift < 6; shift += 1) {
          const s = side ? front - verge - width / 2 - shift : verge + width / 2 + shift,
            t = deep - verge - depth,
            place: Place = {
              at: [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t],
              out: [-v[0], -v[1]],
              key
            };
          if (!rectangle(place, GROUND.compound).every(p => pointInPolygon(p, ring))) continue;
          if (stand(place, GROUND.compound, true, () => [piece("jp.inari", place, 1.15, 0.85)])) return;
        }
    });
  }
  return out;
}

/** The small roofs and stones as a plan draws them. */
export const waysideSurface = (rings: readonly Point[][]): VectorRenderSurface => ({
  id: "town~waysides",
  kind: "feature",
  featureKind: "burgage",
  pieceRole: WAYSIDE_ROLE,
  polygons: rings.map(outer => ({ outer: [...outer], holes: [] })),
  color: "#8b6f5a",
  heightMeters: 2,
  elevationMeters: 0.03
});
