import { japaneseTownPart } from "@/buildings/japanese/japaneseTownManifest";
import { nearestOnPolyline, pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { japaneseFacilityKind } from "@/city-editor/generators/japaneseFacilities";
import { cellHouseCount, cellHouseRing, unpackPoints } from "@/city-editor/generators/vector/fabric/pack";
import { HOMESTEAD_DITCH_METERS } from "@/city-editor/generators/vector/generation/homestead";
import { CAPITAL_VERGE_METERS } from "@/city-editor/generators/vector/generation/mansion";
import { isVillageFabric, type PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPlacement } from "@/city-editor/types/vector/document";
import type { VectorFabricCell } from "@/city-editor/types/vector/fabric";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import { growthRandom } from "@/utils/urbanMorphology";
import { angleTo, type JapaneseModel } from "./japaneseModels";
import { COMPOUND_LEAST_METERS } from "./plotSurfaces";
import type { VectorRenderSurface } from "./renderDataTypes";

/**
 * The privies in the yards of a Japanese town or village (docs/plan/ce-meshless-japanese-privies.md): one in a corner of
 * a homestead, as at Ichijodani, and rows of stalls that tenants and the neighbours of narrow houses share. Derived from the plots and
 * houses when drawn, never saved. A temple's stands in its precinct (`japaneseFacilityModels`).
 */
export const PRIVY_ROLE = "privy";
export const PRIVY_COLOR = "#8a7460";

/** Households to one stall of a long house's privy: Edo's ten to two. */
const HOUSEHOLDS_PER_STALL = 5;
/**
 * A town house's plot with a front this wide is a homestead of its own, like the dyer's of some 6 m at Ichijodani, with a
 * privy behind the house. Narrower houses in a row there had some without, and the capital's townspeople shared theirs
 * behind their houses: both go to one that neighbours share, as tenants do.
 */
const OWN_FRONT_METERS = 5.5;
/** Share of such plots, of those whose house stands wall to wall with the next, and of a village's homesteads, with a
 * privy. Hypotheses. */
const OWN_SHARE = { village: 0.9, town: 0.7, row: 0.4 };
/** Houses no farther apart stand in a row. */
const ROW_GAP_METERS = 0.2;

/** How far a privy's walls keep from the edge of its plot, by what bounds it; from a house; and from a house's way in. */
const EDGE_METERS = {
  ditch: HOMESTEAD_DITCH_METERS + 0.5,
  compound: 1.3,
  mansion: CAPITAL_VERGE_METERS + 1.5,
  plain: 0.45
};
/** Under the eaves of a town's houses there is headroom over it; under a farmhouse's thatch or a hall's eaves none. */
const HOUSE_GAP_METERS: Readonly<Record<Yard, number>> = {
  town: 0.4,
  compound: 0.4,
  village: 1.5,
  shared: 0.4,
  hall: 1.05
};
const WAY_METERS = 1.8;
/** Open ground before its doors. */
const DOOR_METERS = 0.7;
/** How far from its house it stands: a walk in the yard, and off the living rooms. */
const FROM_HOUSE_METERS: Readonly<Record<Yard, readonly [number, number]>> = {
  town: [2.5, 7],
  compound: [4, 9],
  village: [1.8, 4],
  shared: [1, 1.8],
  hall: [1.05, 1.1]
};
const STEP_METERS = 0.5;
/** Which way its doors turn, in the plot's frame: to the street, to either side, away from the street. */
const TURNS: readonly Point[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1]
];
/** From s0 to s1 and from t0 to t1. */
type Rect = readonly [number, number, number, number];

type Yard = "town" | "compound" | "village" | "shared" | "hall";

export interface Privies {
  models: JapaneseModel[];
  /** The ground each covers, which its yard's trees keep off. */
  rings: Point[][];
}

interface House {
  ring: Point[];
  box: Rect;
  middle: Point;
  dwellings: number;
}

/** The privies of a street block's built plots. */
export function cellPrivies(
  cell: VectorFabricCell,
  fabric: PlotFabric,
  period: HistoricalPeriod | undefined,
  facilitySites: readonly Point[][]
): Privies {
  const out: Privies = { models: [], rings: [] },
    packed = cell.plots;
  if (!packed || packed.venelles?.widths.length) return out;
  const houses = Array.from({ length: cellHouseCount(cell) }, (_, i): House => {
      const ring = cellHouseRing(cell, i);
      return { ring, box: boxOf(ring), middle: polygonCentroid(ring), dwellings: cell.houses.dwellings[i] };
    }),
    sites = facilitySites.map(ring => ({ ring, box: boxOf(ring) })),
    village = isVillageFabric(fabric) && fabric !== "jp-road-town",
    sharing = fabric === "jp-capital-town" && !isMaritime(period);
  // Stalls owed to those who share: the first long house of a block has a privy, and the next ones as more are owed.
  let owed = 1.4;
  packed.offsets.forEach((start, i) => {
    const ring = unpackPoints(packed.coords, cell.origin, start, packed.offsets[i + 1] ?? packed.coords.length / 2),
      front = unpackPoints(packed.fronts, cell.origin, i * 2, i * 2 + 2) as [Point, Point],
      own = houses.filter(h => pointInPolygon(h.middle, ring)),
      homes = own.filter(h => h.dwellings > 0);
    if (!homes.length) return;
    const key = `${cell.id}:privy:${i}`,
      tenements = homes.filter(h => h.dwellings > 1),
      box = boxOf(ring),
      near = [...sites, ...houses].flatMap(o => (overlaps(o.box, box) ? [o.ring] : [])),
      take = (yard: Yard, part: string, by: readonly House[], edge: number) => {
        const found = stand(ring, front, by[0].ring, near, yard, part, key, edge);
        if (!found) return false;
        out.models.push(found.model);
        out.rings.push(found.ring);
        return true;
      };
    if (tenements.length) {
      owed += tenements.reduce((n, h) => n + h.dwellings, 0) / HOUSEHOLDS_PER_STALL;
      const stalls = [3, 2].find(
        n => owed >= n && take("shared", `jp.shared-privy.s${n}`, tenements, EDGE_METERS.plain)
      );
      owed -= stalls ?? 0;
      return;
    }
    const frontage = Math.hypot(front[1][0] - front[0][0], front[1][1] - front[0][1]),
      compound = (fabric === "jp-castle-town" || fabric === "jp-capital-town") && frontage >= COMPOUND_LEAST_METERS;
    if (compound)
      take("compound", "jp.privy.earthen", homes, EDGE_METERS[fabric === "jp-capital-town" ? "mansion" : "compound"]);
    else if (village) {
      if (growthRandom(key) < OWN_SHARE.village)
        take(
          "village",
          "jp.privy.thatched",
          homes,
          fabric === "jp-clustered-village" ? EDGE_METERS.ditch : EDGE_METERS.plain
        );
    } else if (sharing || frontage < OWN_FRONT_METERS) {
      owed += homes.length / HOUSEHOLDS_PER_STALL;
      if (owed >= 2 && take("town", "jp.shared-privy.s2", homes, EDGE_METERS.plain)) owed -= 2;
    } else if (growthRandom(key) < OWN_SHARE[inRow(homes[0], houses) ? "row" : "town"])
      take("town", "jp.privy.boards", homes, EDGE_METERS.plain);
  });
  return out;
}

/** Whether a house stands wall to wall with another. */
const inRow = (house: House, houses: readonly House[]): boolean =>
  houses.some(
    o =>
      o !== house &&
      overlaps(o.box, house.box) &&
      o.ring.some(p => nearestOnPolyline(p, [...house.ring, house.ring[0]]).dist < ROW_GAP_METERS)
  );

const isMaritime = (period: HistoricalPeriod | undefined) =>
  !!period && historicalPeriodIndex(period) >= historicalPeriodIndex("maritimeEra");

/** Facilities with guests or a gathering, and ground behind them. */
const FACILITY_PRIVIES: Readonly<Record<string, string>> = {
  inn: "jp.shared-privy.s2",
  "meeting-hall": "jp.privy.boards"
};

/** The privy behind an inn or a meeting hall, on its site. */
export function facilityPrivies(placement: VectorPlacement): Privies {
  const part = FACILITY_PRIVIES[japaneseFacilityKind(placement.modelId) ?? ""],
    building = placement.building,
    door = building?.entrances[0]?.point;
  if (!part || !building || !door) return { models: [], rings: [] };
  const house = building.footprint[0].outer,
    middle = polygonCentroid(house),
    // Its front: a line across its door.
    across: Point = [-(door[1] - middle[1]), door[0] - middle[0]],
    l = Math.hypot(...across) || 1,
    at = (k: number): Point => [door[0] + (across[0] / l) * k, door[1] + (across[1] / l) * k],
    found = stand(placement.site.outer, [at(-3), at(3)], house, [house], "hall", part, placement.id, 0.1);
  return found ? { models: [found.model], rings: [found.ring] } : { models: [], rings: [] };
}

/** Those no road crosses: one laid after the plots may run over a yard. */
export function offRoads({ models, rings }: Privies, roads: readonly VectorPolygon[]): Privies {
  const boxes = roads.map(({ outer }) => boxOf(outer)),
    clear = rings.map(ring => {
      const [x0, x1, y0, y1] = boxOf(ring);
      return !roads.some(({ outer, holes }, i) => {
        const [a0, a1, b0, b1] = boxes[i];
        if (x0 > a1 || x1 < a0 || y0 > b1 || y1 < b0) return false;
        return ring.some(p => pointInPolygon(p, outer) && !holes.some(h => pointInPolygon(p, h)));
      });
    });
  return { models: models.filter((_, i) => clear[i]), rings: rings.filter((_, i) => clear[i]) };
}

/** The privies as a plan draws them: their roofs. */
export const privySurface = (id: string, rings: readonly Point[][]): VectorRenderSurface => ({
  id: `${id}~privies`,
  kind: "feature",
  featureKind: "burgage",
  pieceRole: PRIVY_ROLE,
  polygons: rings.map(outer => ({ outer, holes: [] })),
  color: PRIVY_COLOR,
  heightMeters: 2.2,
  elevationMeters: 0.03
});

/** The best place for a privy in a yard: near its house but off it, against the plot's edge, and behind the house rather
 * than before it; undefined where none has room. */
function stand(
  plot: readonly Point[],
  [a, b]: readonly [Point, Point],
  house: readonly Point[],
  blocked: readonly (readonly Point[])[],
  yard: Yard,
  partId: string,
  key: string,
  edgeMeters: number
): { model: JapaneseModel; ring: Point[] } | undefined {
  const [width, , depth] = japaneseTownPart(partId)!.size,
    l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l < 1) return;
  const u: Point = [(b[0] - a[0]) / l, (b[1] - a[1]) / l],
    left: Point = [-u[1], u[0]],
    centre = polygonCentroid([...plot]),
    sign = (centre[0] - a[0]) * left[0] + (centre[1] - a[1]) * left[1] < 0 ? -1 : 1,
    v: Point = [left[0] * sign, left[1] * sign],
    at = (s: number, t: number): Point => [a[0] + u[0] * s + v[0] * t, a[1] + u[1] * s + v[1] * t],
    local = ([x, y]: Point): Point => [(x - a[0]) * u[0] + (y - a[1]) * u[1], (x - a[0]) * v[0] + (y - a[1]) * v[1]],
    [housed, bounds] = [house.map(local), plot.map(local)],
    [hs0, hs1, ht0, ht1] = boxOf(housed),
    [ps0, ps1, pt0, pt1] = boxOf(bounds),
    edge = [...bounds, bounds[0]],
    others = blocked.map(r => {
      const ring = r.map(local);
      return { ring, closed: [...ring, ring[0]], box: boxOf(ring) };
    }),
    way: Point[] = [
      [l / 2, 0],
      [(hs0 + hs1) / 2, ht0]
    ],
    gap = HOUSE_GAP_METERS[yard],
    [nearest, farthest] = FROM_HOUSE_METERS[yard],
    wanted = nearest + (farthest - nearest) * growthRandom(`${key}:off`),
    // Against one side or the other, as the plot draws it.
    side = growthRandom(`${key}:side`) < 0.5 ? -1 : 1;
  const places: { score: number; s: number; t: number; half: number; deep: number; os: number; ot: number }[] = [];
  for (const [os, ot] of TURNS) {
    const across = os !== 0,
      [half, deep] = across ? [depth / 2, width / 2] : [width / 2, depth / 2];
    // From just inside the edges, so that it stands against one.
    for (const s of stops(
      Math.max(ps0 + edgeMeters, hs0 - farthest - width) + half,
      Math.min(ps1 - edgeMeters, hs1 + farthest + width) - half
    ))
      for (const t of [
        ...stops(
          Math.max(pt0 + edgeMeters, ht0 - farthest - depth) + deep,
          Math.min(pt1 - edgeMeters, ht1 + farthest + depth) - deep
        ),
        // Between two long houses there is hardly more room than it takes: close behind the one.
        ...(yard === "shared" ? others.map(o => o.box[3] + gap + deep + 0.01) : [])
      ]) {
        const off = Math.hypot(
            Math.max(0, hs0 - s - half, s - half - hs1),
            Math.max(0, ht0 - t - deep, t - deep - ht1)
          ),
          toSide = Math.min(s - half - ps0, ps1 - s - half),
          before = t + deep < ht1 ? (t < ht0 ? 9 : 2.5) : 0;
        if (off < gap) continue;
        places.push({
          score:
            Math.abs(off - wanted) +
            toSide * 0.6 +
            before +
            ((s - (ps0 + ps1) / 2) * side < 0 ? 0.8 : 0) +
            // Its doors towards the house, or along the yard; not to the neighbours.
            (ot > 0 ? 2.5 : across && (os > 0 ? ps1 - s : s - ps0) < half + 1.5 ? 2 : 0),
          s,
          t,
          half,
          deep,
          os,
          ot
        });
      }
  }
  places.sort((p, q) => p.score - q.score);
  for (const { s, t, half, deep, os, ot } of places) {
    const walls: Rect = [s - half, s + half, t - deep, t + deep],
      ground: Rect = [
        walls[0] + Math.min(0, os) * DOOR_METERS,
        walls[1] + Math.max(0, os) * DOOR_METERS,
        walls[2] + Math.min(0, ot) * DOOR_METERS,
        walls[3] + Math.max(0, ot) * DOOR_METERS
      ];
    if (
      // The tenants' way runs down the passage beside their long houses.
      (yard !== "shared" && yard !== "hall" && nearestOnPolyline([s, t], way).dist < WAY_METERS) ||
      others.some(o => within(walls, o, gap) || within(ground, o, 0.1)) ||
      !cornersOf(ground).every(p => pointInPolygon(p, bounds)) ||
      !cornersOf(walls).every(p => nearestOnPolyline(p, edge).dist >= edgeMeters - 0.01)
    )
      continue;
    return {
      ring: cornersOf(walls).map(([x, y]) => at(x, y)),
      model: {
        part: partId,
        center: at(s, t),
        angle: angleTo([u[0] * os + v[0] * ot, u[1] * os + v[1] * ot]),
        scale: [1, 0.96 + 0.08 * growthRandom(`${key}:height`), 1],
        shade: 0.86 + 0.28 * growthRandom(`${key}:shade`)
      }
    };
  }
}

/** From one end to the other by steps, both ends among them. */
function stops(from: number, to: number): number[] {
  if (to < from) return [];
  const count = Math.ceil((to - from) / STEP_METERS);
  return Array.from({ length: count + 1 }, (_, k) => (count ? from + ((to - from) * k) / count : from));
}

const cornersOf = ([s0, s1, t0, t1]: Rect): Point[] => [
  [s0, t0],
  [s1, t0],
  [s1, t1],
  [s0, t1]
];

/** Whether a rectangle comes within `gap` of a building or a site, or either holds the other. */
function within(
  rect: Rect,
  { ring, closed, box }: { ring: readonly Point[]; closed: readonly Point[]; box: Rect },
  gap: number
): boolean {
  const [s0, s1, t0, t1] = rect;
  if (box[0] > s1 + gap || box[1] < s0 - gap || box[2] > t1 + gap || box[3] < t0 - gap) return false;
  return (
    cornersOf(rect).some(p => pointInPolygon(p, [...ring]) || nearestOnPolyline(p, [...closed]).dist < gap) ||
    ring.some(([x, y]) => Math.hypot(Math.max(0, s0 - x, x - s1), Math.max(0, t0 - y, y - t1)) < gap)
  );
}

const boxOf = (ring: readonly Point[]): Rect => [
  Math.min(...ring.map(p => p[0])),
  Math.max(...ring.map(p => p[0])),
  Math.min(...ring.map(p => p[1])),
  Math.max(...ring.map(p => p[1]))
];
const overlaps = (a: Rect, b: Rect): boolean => a[0] <= b[1] && b[0] <= a[1] && a[2] <= b[3] && b[2] <= a[3];
