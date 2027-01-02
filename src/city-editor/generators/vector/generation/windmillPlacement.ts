import { WINDMILL_SAIL_RADIUS_METERS } from "@/buildings/mills/millDimensions";
import type { AerialOpenSite, WindmillPlan } from "@/city-editor/generators/aerialLandmarks";
import { nearestOnPolyline, polygonArea } from "@/city-editor/generators/geom";
import type { Rng } from "@/city-editor/generators/prng";
import { containsRegion, regionsOverlap } from "@/city-editor/generators/vector/geometry/regions";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { windmillSweep, windmillWayStrip } from "@/city-editor/generators/vector/landmark";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import type { Windmill } from "@/city-editor/types/vector/landmark";
import { CASTLE_FEATURE_ID } from "./castleIds";
import { riverBankPlaces } from "./tanneryRowSteps/banks";
import { suburbLand } from "./windmillSiting";

/**
 * Where the carts reach a windmill (docs/plan/ce-windmill-siting.md §6): its yard opens on a road out of the town, or a
 * cart way runs to it from one, by a river or behind the plots along the road. Standing at the field's edge it takes a corner of the ploughland beside
 * the road, not a hole in the middle of it.
 */

/** Farthest out from the town's edge a mill is tried: downwind of a walled town the biotope rule keeps a post mill
 * some 220 m from the walls and 250 m from the roofs. */
const MAX_REACH_METERS = 450;
/** Nearest to the town's edge. */
const MIN_REACH_METERS = 22;
/** From a gate, whose ground before it is kept open. */
const GATE_CLEARANCE_METERS = 45;
/** Between two mills, which would take each other's wind. */
const SPACING_METERS = 34;
/** Step along the roads and the banks. */
const STEP_METERS = 8;
/** From the edge of the road, or of the water, to the yard. */
const VERGE_METERS = { road: 1, river: 4, backs: 1 } as const;
/** From the map's edge. */
const EDGE_METERS = 6;
/** Ground of the yard round the sails. */
const YARD_MARGIN_METERS = 1.5;
/** A river narrower than this carries no grain boats. A hypothesis. */
const BOAT_RIVER_METERS = 8;
/** Longest cart way from a road to a mill that does not stand on it, by a river or behind the plots along the road.
 * A hypothesis. */
const CART_WAY_METERS = 90;
/** A river bank this much below the best ground by a road is a valley floor, left to the watermills: the river mills
 * attested stood in flat country, where the bank was as high as any ground. A hypothesis. */
const VALLEY_METERS = 5;
/** How much a metre of hillside above its wind takes from a place. */
const HILL_PENALTY = 0.1;
/** Share of the mills that look for a road first, the others for a river: most mills attested by towns stood by the
 * roads out of them. A hypothesis. */
const ROAD_SHARE = 0.7;
/** Share of tower mills where they are built, as in the mesh editor. */
const TOWER_SHARE = 0.45;

/** The mills asked for, and whether one has its wind and clean air at a place; `bySuburb`: the houses along the roads
 * aside. */
interface WaysideMills extends Omit<WindmillPlan, "reach" | "accepts"> {
  accepts: (center: Point, kind: Windmill["kind"], bySuburb: boolean) => boolean;
  /** Metres the ground upwind of a place rises above what its sails need. */
  hillUpwind: (center: Point, kind: Windmill["kind"]) => number;
}

/** A place on the edge of a road, of a river, or of the plots along a road (`backs`): its direction, and the way out
 * from it over the land. */
interface Wayside {
  by: "road" | "river" | "backs";
  at: Point;
  along: Point;
  out: Point;
  /** Height of its ground. */
  elevation: number;
  score: number;
  id: number;
}

/** The mill's middle and its yard, the side on the road or the water first. */
function millAt({ by, at, along, out }: Wayside, kind: Windmill["kind"]): { center: Point; yard: Point[] } {
  const half = WINDMILL_SAIL_RADIUS_METERS[kind] + YARD_MARGIN_METERS,
    corner = (u: number, v: number): Point => [
      at[0] + along[0] * u + out[0] * (VERGE_METERS[by] + v),
      at[1] + along[1] * u + out[1] * (VERGE_METERS[by] + v)
    ];
  return {
    center: corner(0, half),
    yard: [corner(-half, 0), corner(half, 0), corner(half, 2 * half), corner(-half, 2 * half)]
  };
}

const lineOf = (path: VectorPath): Point[] => samplePath(path).map(s => s.point);

/** The roads the grain comes by: not the castle's own ways. */
const townRoads = (doc: VectorCityDocument) =>
  Object.values(doc.paths).filter(p => p.role === "road" && !p.id.startsWith(CASTLE_FEATURE_ID));

/** The way the carts take to a mill off the road: straight from the nearest road that no water, wall or works part from
 * it, from the road's edge to the mill's middle. Over the plots along that road only to a mill behind them. */
function cartWay(
  by: Wayside["by"],
  center: Point,
  roads: VectorPath[],
  site: AerialOpenSite,
  domain: VectorPolygon[]
): Point[] | undefined {
  return roads
    .map(road => ({
      ...nearestOnPolyline(center, lineOf(road)),
      edge: Math.max(road.width.leftMeters, road.width.rightMeters) + VERGE_METERS.road
    }))
    .filter(({ dist, edge }) => dist > edge && dist - edge <= CART_WAY_METERS)
    .sort((a, b) => a.dist - b.dist)
    .map(({ point, dist, edge }): Point[] => [
      [point[0] + ((center[0] - point[0]) * edge) / dist, point[1] + ((center[1] - point[1]) * edge) / dist],
      center
    ])
    .find(way => {
      const strip = windmillWayStrip(way);
      return (
        !site.hitsWater(strip) &&
        !site.hitsBlocked(strip) &&
        !site.hitsRoutes(strip, 0) &&
        (by === "backs" || !regionsOverlap([{ outer: strip, holes: [] }], domain, 1e-3))
      );
    });
}

function waysides(
  doc: VectorCityDocument,
  site: AerialOpenSite,
  half: number,
  hillUpwind: WaysideMills["hillUpwind"],
  rng: Rng,
  why: (reason: string) => void
): Wayside[] {
  const found: Wayside[] = [],
    domain = doc.site!.domain;
  const beyondMap = (p: Point) => Math.max(Math.abs(p[0]), Math.abs(p[1])) > half;
  /** One place: among the plots along the road, as most are, none. */
  const add = (by: Wayside["by"], at: Point, along: Point, out: Point, away: number) => {
    const off = VERGE_METERS[by] + WINDMILL_SAIL_RADIUS_METERS.post,
      middle: Point = [at[0] + out[0] * off, at[1] + out[1] * off];
    if (containsRegion(domain, middle)) return why("blocked");
    const elevation = site.elevation(at);
    found.push({
      id: found.length,
      by,
      at,
      along,
      out,
      elevation,
      score: elevation * 0.05 - away * 0.004 - hillUpwind(middle, "post") * HILL_PENALTY + rng()
    });
  };
  /** The places every few metres along a line, `off` metres to its left and to its right. */
  const beside = (by: Wayside["by"], line: Point[], off: { left?: number; right?: number }) => {
    let next = 0;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]],
        length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 1e-6) continue;
      const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (; next < length; next += STEP_METERS) {
        const middle: Point = [a[0] + along[0] * next, a[1] + along[1] * next];
        if (site.insideTown(middle)) continue;
        const away = site.townDistance(middle);
        if (away > MAX_REACH_METERS) continue;
        for (const [side, offset] of [
          [1, off.left],
          [-1, off.right]
        ] as const) {
          if (offset === undefined) continue;
          if (beyondMap(middle)) {
            why("frame");
            continue;
          }
          const out: Point = [-along[1] * side, along[0] * side];
          add(by, [middle[0] + out[0] * offset, middle[1] + out[1] * offset], along, out, away);
        }
      }
      next -= length;
    }
  };
  for (const path of townRoads(doc))
    beside("road", lineOf(path), { left: path.width.leftMeters, right: path.width.rightMeters });
  const close = (p: Point, margin: number) => site.insideTown(p) || site.townDistance(p) <= MAX_REACH_METERS + margin;
  for (const { at, along, out, widthMeters } of riverBankPlaces(doc, STEP_METERS, close)) {
    if (widthMeters < BOAT_RIVER_METERS || site.insideTown(at)) continue;
    const away = site.townDistance(at);
    if (away > MAX_REACH_METERS) continue;
    if (beyondMap(at)) why("frame");
    else add("river", at, along, out, away);
  }
  // `polygonArea` is negative for a ring that runs counter-clockwise on the map, its land on the left.
  for (const { outer } of suburbLand(doc))
    beside("backs", [...outer, outer[0]], polygonArea(outer) < 0 ? { right: 0 } : { left: 0 });
  return found.sort((p, q) => q.score - p.score);
}

/** The windmills of a town, each in a yard by a road, by a river or behind the plots along a road, near the town and on
 * high ground if it can; fewer than asked where no such place has its wind. The caller has drawn the facing from `rng`. */
export function placeWindmillsByWays(
  doc: VectorCityDocument,
  site: AerialOpenSite,
  { count, towerMills, gates, facing, accepts, hillUpwind }: WaysideMills,
  rng: Rng,
  /** Each place turned down, by its first failed test (`frame`: beyond the map's edge). Changes nothing placed. */
  why: (reason: string) => void
): Windmill[] {
  // A town laid out on a range wider than its map (`mapExtentMeters`) keeps its mills on the map.
  const half = (doc.frame.mapExtentMeters ?? doc.frame.extentMeters) / 2 - EDGE_METERS,
    places = waysides(doc, site, half, hillUpwind, rng, why),
    domain = doc.site!.domain,
    roads = townRoads(doc),
    // The bank of a valley floor comes after every place by a road.
    highRoad = Math.max(...places.filter(p => p.by === "road").map(p => p.elevation)),
    onValleyFloor = (p: Wayside) => p.by === "river" && p.elevation < highRoad - VALLEY_METERS,
    placed: Windmill[] = [];
  const hindrance = (
    place: Wayside,
    center: Point,
    yard: Point[],
    kind: Windmill["kind"],
    bySuburb: boolean
  ): string | undefined => {
    const near = (p: Point, meters: number) => Math.hypot(p[0] - center[0], p[1] - center[1]) < meters;
    if (placed.some(m => near(m.center, SPACING_METERS))) return "spacing";
    if (yard.some(p => Math.max(Math.abs(p[0]), Math.abs(p[1])) > half)) return "frame";
    if (gates.some(g => near(g, GATE_CLEARANCE_METERS))) return "gate";
    if (yard.some(p => site.insideTown(p) || site.townDistance(p) < MIN_REACH_METERS)) return "inside-town";
    if (!accepts(center, kind, bySuburb) || (place.by === "river" && hillUpwind(center, kind) > 0)) return "wind";
    if (site.walled && !site.clearsGlacis(yard)) return "glacis";
    if (site.hitsWater(yard, 2)) return "water";
    // A bend of its own road, or another one.
    if (site.hitsRoutes(yard, 0.2)) return "routes";
    // The houses and works by the road are still to come: the town's land stands for them.
    return site.hitsBlocked(yard) || regionsOverlap([{ outer: yard, holes: [] }], domain, 1e-3) ? "blocked" : undefined;
  };
  /** Places turned down already: what stands in the way of one mill does in the next one's. */
  const turnedDown = new Set<string>();
  for (let i = 0; i < count; i++) {
    const tower = towerMills && rng() < TOWER_SHARE,
      kinds: Windmill["kind"][] = tower ? ["tower", "post"] : towerMills ? ["post", "tower"] : ["post"],
      first = rng() < ROAD_SHARE ? "road" : "river",
      second = first === "road" ? "river" : "road",
      ordered = [
        ...[first, second].flatMap(by => places.filter(p => p.by === by && !onValleyFloor(p))),
        ...places.filter(onValleyFloor)
      ];
    // The other kind where the one drawn finds no place: a tower's sails reach higher into the wind. Where neither does,
    // the mill stands in the lee of the houses along a road, not of the walls and the town; and behind them where they
    // line the roads to the map's edge.
    const tries = [
      { places: ordered, bySuburb: false },
      { places: ordered, bySuburb: true },
      { places: places.filter(p => p.by === "backs"), bySuburb: true }
    ].flatMap(t => kinds.map(kind => ({ ...t, kind })));
    search: for (const { places: tried, kind, bySuburb } of tries)
      for (const place of tried) {
        const key = `${place.id}:${kind}`,
          lee = `${key}:${bySuburb}`;
        if (turnedDown.has(key) || turnedDown.has(lee)) continue;
        const { center, yard } = millAt(place, kind),
          reason = hindrance(place, center, yard, kind, bySuburb);
        if (reason) {
          why(reason);
          // Only the wind asks where the houses are.
          turnedDown.add(reason === "wind" ? lee : key);
          continue;
        }
        const way = place.by === "road" ? undefined : cartWay(place.by, center, roads, site, domain);
        if (place.by !== "road" && !way) {
          why("no-road");
          turnedDown.add(key);
          continue;
        }
        const sailLength = WINDMILL_SAIL_RADIUS_METERS[kind];
        site.claim(yard);
        if (way) site.claim(windmillWayStrip(way));
        site.claim(windmillSweep({ center, sailLength }));
        placed.push({
          id: `windmill-${placed.length}`,
          kind,
          name: `Windmill #${placed.length + 1} (${kind === "tower" ? "Tower Mill" : "Post Mill"})`,
          center,
          baseRadius: kind === "tower" ? 3.6 : 5,
          facing,
          sailAngle: rng.range(0, Math.PI / 2),
          sailLength,
          yard,
          ...(way ? { way } : {})
        });
        break search;
      }
    if (placed.length <= i) break;
  }
  return placed;
}
