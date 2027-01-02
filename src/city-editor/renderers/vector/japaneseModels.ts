import {
  fittedJapanesePart,
  type JapaneseTownKind,
  type JapaneseTownPart,
  japaneseTownPart
} from "@/buildings/japanese/japaneseTownManifest";
import { pointInPolygon, polygonArea, polygonCentroid } from "@/city-editor/generators/geom";
import { japaneseFacilityKind, japanesePagoda } from "@/city-editor/generators/japaneseFacilities";
import { isVillageFabric, type PlotFabric, plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument, VectorPlacement } from "@/city-editor/types/vector/document";
import type { JapaneseTownSite } from "@/city3d/three/japaneseTownMeshes";
import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import { roofOutline } from "@/utils/roofOutline";
import { growthRandom } from "@/utils/urbanMorphology";
import { vectorHouseProfile } from "./houseAppearance";

/**
 * Which Blender-built model stands for each building of a Japanese town, and how it lies on its ground
 * (docs/plan/ce-japanese-town-models.md). A model is stretched to the walls of its plot's house.
 */
export type JapaneseModel = Omit<JapaneseTownSite, "id" | "elevation" | "center" | "slope"> & {
  center: Point;
  /** From end to end along its own +x, for a piece that slopes with the ground under it. */
  along?: [Point, Point];
};

/** The plot pattern of a town whose buildings take the Japanese models: one of the Japanese patterns, in the Japanese
 * style. */
export function japaneseModelFabric(
  doc: Pick<VectorCityDocument, "context" | "recipe" | "site" | "urban">
): PlotFabric | undefined {
  const fabric = doc.urban?.settings.plotFabric;
  return plotRegionOf(fabric) === "japan" && vectorHouseProfile(doc) === "japanese" ? fabric : undefined;
}

interface Lot {
  center: Point;
  /** Out of the front, a unit vector. */
  front: Point;
  width: number;
  depth: number;
}

/** A lot that fills less of its rectangle than this is no rectangle a model could stand on. */
const LEAST_FILL = 0.86;

/** The rectangle a ring fills, its front the side nearest `door`. */
function lotOf(ring: readonly Point[], door: Point): Lot | undefined {
  const outline = roofOutline([...ring]);
  if (outline.length < 3) return;
  let front: Point | undefined,
    gap = Infinity;
  const middle = polygonCentroid(outline);
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length],
      length = Math.hypot(b[0] - a[0], b[1] - a[1]),
      distance = Math.hypot((a[0] + b[0]) / 2 - door[0], (a[1] + b[1]) / 2 - door[1]);
    if (length < 1 || distance >= gap) return;
    gap = distance;
    // Out of the ring, whichever way round it is given.
    const normal: Point = [(b[1] - a[1]) / length, (a[0] - b[0]) / length],
      out = (a[0] - middle[0]) * normal[0] + (a[1] - middle[1]) * normal[1] < 0 ? -1 : 1;
    front = [normal[0] * out, normal[1] * out];
  });
  if (!front) return;
  const [fx, fy] = front,
    across = outline.map(p => -p[0] * fy + p[1] * fx),
    out = outline.map(p => p[0] * fx + p[1] * fy),
    [s0, s1, t0, t1] = [Math.min(...across), Math.max(...across), Math.min(...out), Math.max(...out)],
    fill = Math.abs(polygonArea(outline)) / ((s1 - s0) * (t1 - t0)),
    s = (s0 + s1) / 2,
    t = (t0 + t1) / 2;
  if (!(fill >= LEAST_FILL)) return;
  // A lot a little out of square keeps its area, so that the model does not stand over its neighbours'.
  const shrink = Math.sqrt(fill);
  return {
    center: [-fy * s + fx * t, fx * s + fy * t],
    front,
    width: (s1 - s0) * shrink,
    depth: (t1 - t0) * shrink
  };
}

/** The same lot with its front on a long side: of the two, the one turned more to where the front was, else south. */
function longFronted(lot: Lot): Lot {
  if (lot.width >= lot.depth) return lot;
  const [x, y] = lot.front,
    side: Point = x > 0 ? [y, -x] : [-y, x];
  return { center: lot.center, front: side, width: lot.depth, depth: lot.width };
}

/** What turns a model's front (+z, so (sin, -cos) in the plan) to `front`. */
export const angleTo = ([x, y]: Point) => Math.atan2(x, -y);

/** A part on a lot, its height and shade its own. */
function standOn(part: JapaneseTownPart, { center, front, width, depth }: Lot, key: string): JapaneseModel {
  const x = width / part.size[0],
    z = depth / part.size[2],
    height = Math.min(1.12, Math.max(0.88, (x * z) ** 0.25)) * (0.95 + 0.1 * growthRandom(`${key}:height`));
  return {
    part: part.id,
    center,
    angle: angleTo(front),
    scale: [x, height, z],
    shade: 0.84 + 0.3 * growthRandom(`${key}:shade`)
  };
}

/** A house at least this long, in a village or on a castle town's streets, is its headman's or a lord's man's. */
const HEADMAN_LENGTH_METERS = 9.8;
const MANOR_METERS = { length: 10.5, width: 6.5 };
/** The main hall of a capital's mansion, and its other halls, which house no one of their own. */
const MANSION_HALL_LENGTH_METERS = 15;

/** The storehouse in white plaster. */
const WHITE_STORE = "jp.store.earthen";
/** Earthen storehouses are known from about 1300, but their white finish came to towns at large in the Edo period. */
export const hasWhiteStores = (period: HistoricalPeriod | undefined): boolean =>
  !period || historicalPeriodIndex(period) >= historicalPeriodIndex("maritimeEra");

/** The model of a generated house: by its plot pattern, whether anyone lives in it, its size and its neighbours. */
export function japaneseHouseModel(
  fabric: PlotFabric,
  house: {
    id: string;
    ring: readonly Point[];
    door: Point;
    dwellings: number;
    partyWalls: boolean;
    /** Whether it stands in a mansion of a capital. */
    mansion?: boolean;
    /** Whether storehouses are finished in white plaster yet (`hasWhiteStores`). */
    whiteStores?: boolean;
  }
): JapaneseModel | undefined {
  const lot = lotOf(house.ring, house.door);
  if (!lot) return;
  const long = Math.max(lot.width, lot.depth),
    short = Math.min(lot.width, lot.depth),
    hall = long >= MANOR_METERS.length && short >= MANOR_METERS.width,
    village = isVillageFabric(fabric) && fabric !== "jp-road-town",
    kind: JapaneseTownKind = !house.dwellings
      ? village
        ? "farm-shed"
        : house.mansion && hall
          ? "manor"
          : "town-shed"
      : village
        ? long >= HEADMAN_LENGTH_METERS
          ? "headman-house"
          : "farmhouse"
        : house.mansion && hall && long >= MANSION_HALL_LENGTH_METERS
          ? "mansion-hall"
          : (house.mansion || fabric === "jp-castle-town") && hall
            ? "manor"
            : house.dwellings > 1
              ? "long-house"
              : house.partyWalls
                ? "row-house"
                : "town-house",
    // A town house turns its door to the street, whatever its shape; any other building its long side to its yard.
    placed = kind === "town-house" || kind === "row-house" ? lot : longFronted(lot);
  return standOn(
    fittedJapanesePart(
      kind,
      placed.width,
      placed.depth,
      house.id,
      undefined,
      house.whiteStores === false ? WHITE_STORE : undefined
    ),
    placed,
    house.id
  );
}

/** Farther than any building is deep: the side nearest a point this far off is the front. */
const FAR_METERS = 1000;

/** Trades that work in another's shop. */
const SHARED_SHOPS: Readonly<Record<string, string>> = { cooperage: "bentwood", armourLeather: "swordPolishing" };
/** Temples with a wall and a gate round their precinct. */
const WALLED: ReadonlySet<string> = new Set(["temple", "town-temple", "head-temple"]);

const isWalled = (facility: string): boolean => WALLED.has(facility) || !!japanesePagoda(facility);

export const isShrine = (facility: string | undefined): boolean => !!facility?.endsWith("shrine");

/** The model of a Japanese facility on its footprint, and the pieces that stand in its precinct: the second part of the
 * footprint, where it has one, is its pagoda's. */
export function japaneseFacilityModels(
  placement: VectorPlacement,
  [footprint, towerRing]: readonly (readonly Point[])[],
  /** The ground its precinct fills, where that is more than the placement's own site. */
  ground: readonly Point[] = placement.site.outer,
  /** Whether its stone Jizo have bibs, and its Inari stone foxes. */
  edo = false
): { building: JapaneseModel; precinct: JapaneseModel[] } | undefined {
  const facility = japaneseFacilityKind(placement.modelId),
    shrine = isShrine(facility),
    entrance = placement.building?.entrances[0],
    facing = (placement.facingDegrees * Math.PI) / 180,
    // With no entrance of its own, its front is the plan's: +Y at 0 degrees.
    door = entrance?.point ?? [
      placement.position[0] - Math.sin(facing) * FAR_METERS,
      placement.position[1] + Math.cos(facing) * FAR_METERS
    ],
    lot = lotOf(footprint, door);
  if (!lot) return;
  const trade = /workshop:(\w+)/.exec(placement.id)?.[1] ?? "",
    storeys = japanesePagoda(facility),
    kind = (
      storeys ? "town-temple" : facility === "town-shrine" ? "main-shrine" : (facility ?? "town-house")
    ) as JapaneseTownKind,
    part = fittedJapanesePart(kind, lot.width, lot.depth, placement.id, SHARED_SHOPS[trade] ?? trade),
    building = standOn(part, lot, placement.id),
    // It faces as its hall does, and keeps its own proportions.
    tower: JapaneseModel | undefined =
      storeys && towerRing
        ? {
            part: `jp.pagoda.${storeys}`,
            center: polygonCentroid([...towerRing]),
            angle: building.angle,
            scale: [1, 0.97 + 0.06 * growthRandom(`${placement.id}:pagoda`), 1],
            shade: building.shade
          }
        : undefined,
    sacred = facility && (isWalled(facility) || facility === "village-temple" || shrine);
  return {
    building,
    precinct: [
      ...(tower ? [tower] : []),
      ...(sacred ? precinct(placement.id, ground, facility, lot, entrance?.connector.at(-1), edo, tower?.center) : [])
    ]
  };
}

/** The line a precinct's wall or fence follows, within the site's edge. */
const ENCLOSURE_INSET_METERS = 0.75;
const PIECE_METERS = 2;
const GATE_METERS = 5;
const TORII_METERS = 4.6;
const FARTHEST_TORII_METERS = 22;
/** The belfry's ground, and what it keeps clear of the wall and of the hall's eaves. */
const BELFRY_METERS = 4.6;
const BELFRY_CLEAR_METERS = 1.2;
const EAVES_METERS = 2.2;
/** A guardian shrine's worship hall with its eaves and steps, how far before the sanctuary it stands, and the court
 * before it. */
const WORSHIP_HALL = { width: 11.2, depth: 5.4, gap: 2.8, court: 4.6 };

/** A pagoda's ground to its lowest eaves. */
const TOWER_METERS = 11.1;

const HEAD_TEMPLE_HALLS: readonly { part: string; size: Point; side: 1 | -1 }[] = [
  { part: "jp.temple", size: [11.4, 11.4], side: -1 },
  { part: "jp.manor.a", size: [13, 8], side: 1 }
];

/** A temple's privy (tosu), largest first, its long side along the precinct's wall; what it keeps clear of the wall, of
 * other buildings beyond their eaves, and of the way in. A village temple has a closet. */
const PRECINCT_PRIVIES: Readonly<Record<string, readonly string[]>> = {
  "head-temple": ["jp.tosu.large", "jp.tosu"],
  "village-temple": ["jp.privy.boards"]
};
/** What the Jizo of a temple keep clear of its wall and of its gate. */
const JIZO_CLEAR = { wall: 1, way: 0.9 };
/** The torii of an Inari behind its first, and how far apart they stand. */
const INARI_TORII = { more: 2, apart: 1.5 };
const TOSU = ["jp.tosu", "jp.privy.earthen"];
const PRIVY_CLEAR = { wall: 1.1, building: 0.9, way: 4.4 };

/** The gate, wall, belfry, lanterns and torii of a temple or shrine, laid in the site round its building. */
function precinct(
  id: string,
  ring: readonly Point[],
  facility: string,
  { center, front: [fx, fy], width, depth }: Lot,
  wayOut: Point | undefined,
  edo: boolean,
  /** Where its pagoda stands. */
  tower?: Point
): JapaneseModel[] {
  // In the building's frame: `s` along its front, `t` out of it.
  const local = ring.map(([x, y]): Point => {
      const dx = x - center[0],
        dy = y - center[1];
      return [-dx * fy + dy * fx, dx * fx + dy * fy];
    }),
    left = Math.max(...local.filter(p => p[0] < 0).map(p => p[0])) + ENCLOSURE_INSET_METERS,
    right = Math.min(...local.filter(p => p[0] >= 0).map(p => p[0])) - ENCLOSURE_INSET_METERS,
    back = Math.max(...local.filter(p => p[1] < 0).map(p => p[1])) + ENCLOSURE_INSET_METERS,
    edge = Math.min(...local.filter(p => p[1] >= 0).map(p => p[1])) - ENCLOSURE_INSET_METERS,
    at = (s: number, t: number): Point => [center[0] - fy * s + fx * t, center[1] + fx * s + fy * t],
    pieces: JapaneseModel[] = [],
    /** The ground the buildings take with their eaves, in the frame: from s0 to s1 and t0 to t1. */
    taken: [number, number, number, number][] = [
      [-width / 2 - EAVES_METERS, width / 2 + EAVES_METERS, -depth / 2 - EAVES_METERS, depth / 2 + EAVES_METERS]
    ],
    take = (s: number, t: number, w: number, d: number) => taken.push([s - w / 2, s + w / 2, t - d / 2, t + d / 2]),
    walled = isWalled(facility),
    shrine = isShrine(facility),
    opening = walled ? GATE_METERS : TORII_METERS;
  // The way in is where the site's path leaves it, or straight ahead of the door.
  const exit = wayOut ? -(wayOut[0] - center[0]) * fy + (wayOut[1] - center[1]) * fx : 0,
    within = (s: number, t: number) => pointInPolygon(at(s, t), [...ring]),
    enclosed =
      right - left > opening + 2 &&
      edge > depth / 2 + 2 &&
      left < -width / 2 &&
      right > width / 2 &&
      back < -depth / 2 &&
      [within(left, back), within(right, back), within(right, edge), within(left, edge)].every(Boolean);
  let near = edge,
    way = Math.max(left + opening / 2, Math.min(right - opening / 2, Math.abs(exit) < width / 2 ? exit : 0));
  if (!enclosed) {
    if (!shrine) return [];
    // On ground too uneven for a fence, a shrine still has its torii, as far before it as the ground goes.
    way = 0;
    near = depth / 2;
    while (near < FARTHEST_TORII_METERS && within(-opening / 2, near + 1.5) && within(opening / 2, near + 1.5))
      near += 0.5;
    if (near < depth / 2 + 2) return [];
  }
  /** A piece with its front along (ds, dt) of the frame. */
  const lay = (part: string, s: number, t: number, [ds, dt]: Point = [0, 1], along = 1) => {
    pieces.push({
      part,
      center: at(s, t),
      angle: angleTo([-fy * ds + fx * dt, fx * ds + fy * dt]),
      scale: [along, 1, 1],
      shade: 0.92 + 0.14 * growthRandom(`${id}:${pieces.length}`)
    });
  };
  const run = (part: string, [s0, t0]: Point, [s1, t1]: Point, out: Point) => {
    const length = Math.hypot(s1 - s0, t1 - t0),
      count = Math.max(1, Math.round(length / PIECE_METERS));
    if (length < 0.4) return;
    for (let k = 0; k < count; k++) {
      const share = (k + 0.5) / count;
      lay(part, s0 + (s1 - s0) * share, t0 + (t1 - t0) * share, out, length / count / PIECE_METERS);
    }
  };
  if (enclosed && (walled || shrine)) {
    const piece = walled ? "jp.precinct-wall" : "jp.shrine-fence";
    run(piece, [left, back], [right, back], [0, -1]);
    run(piece, [left, back], [left, near], [-1, 0]);
    run(piece, [right, back], [right, near], [1, 0]);
    run(piece, [left, near], [way - opening / 2, near], [0, 1]);
    run(piece, [way + opening / 2, near], [right, near], [0, 1]);
  }
  if (walled) {
    lay("jp.gate", way, near);
    // The belfry stands beside the way, in the front court if it has room there, else beside the hall.
    const reach = BELFRY_METERS / 2 + BELFRY_CLEAR_METERS,
      towerSide = tower ? -(tower[0] - center[0]) * fy + (tower[1] - center[1]) * fx : 0,
      s = (towerSide ? towerSide < 0 : way <= 0) ? right - reach : left + reach,
      court = near - depth / 2 - EAVES_METERS >= BELFRY_METERS + BELFRY_CLEAR_METERS,
      beside = Math.abs(s) - BELFRY_METERS / 2 >= width / 2 + EAVES_METERS;
    if ((court && Math.abs(s - way) > opening) || beside) {
      lay("jp.belfry", s, court ? near - reach : 0);
      take(s, court ? near - reach : 0, BELFRY_METERS + 1, BELFRY_METERS + 1);
    }
    if (tower) take(towerSide, (tower[0] - center[0]) * fx + (tower[1] - center[1]) * fy, TOWER_METERS, TOWER_METERS);
  }
  // The great temple of a temple town: its founder's hall, and its kitchen and lodging, on either side of the main hall
  // (Tondabayashi's Koshoji has its halls in such a row). Which stand there is a hypothesis.
  if (facility === "head-temple" && enclosed)
    for (const { part, size, side } of HEAD_TEMPLE_HALLS) {
      const s = side * (width / 2 + 2 * EAVES_METERS + 1.5 + size[0] / 2);
      if (Math.abs(s) + size[0] / 2 + EAVES_METERS < (side < 0 ? -left : right)) {
        lay(part, s, (size[1] - depth) / 2 + 2);
        take(s, (size[1] - depth) / 2 + 2, size[0] + 2 * EAVES_METERS, size[1] + 2 * EAVES_METERS);
      }
    }
  // Six Jizo by the gate, or one by a village temple's way in; none at a temple town's, of the True Pure Land school.
  if (enclosed && !shrine && facility !== "head-temple") {
    const part = `jp.jizo.${walled ? "six" : "single"}${edo ? "-bib" : ""}`,
      [w, , d] = japaneseTownPart(part)!.size,
      t = near - JIZO_CLEAR.wall - d / 2,
      s = [-1, 1]
        .map(side => way + side * (opening / 2 + JIZO_CLEAR.way + w / 2))
        .find(
          at =>
            at - w / 2 > left + 1 &&
            at + w / 2 < right - 1 &&
            taken.every(([s0, s1, t0, t1]) => at + w / 2 < s0 || at - w / 2 > s1 || t + 1 < t0 || t - 1 > t1)
        );
    if (s !== undefined) {
      // With their backs to the wall, toward the court.
      lay(part, s, t, [0, -1]);
      take(s, t - 0.4, w, d + 0.8);
    }
  }
  if (enclosed && !shrine) {
    const privy = precinctPrivy(PRECINCT_PRIVIES[facility] ?? TOSU, { left, right, back, near, way }, taken);
    if (privy) lay(privy.part, privy.s, privy.t);
  }
  if (shrine) lay("jp.torii", way, near);
  // A quarter's Inari has more of them one behind another, and its foxes before the cell.
  if (facility === "shrine" && id.includes(":hall:inari:")) {
    for (let k = 1; k <= INARI_TORII.more && near - k * INARI_TORII.apart > depth / 2 + 3; k++) {
      const share = k / (INARI_TORII.more + 1);
      lay("jp.torii", way * (1 - share), near - k * INARI_TORII.apart);
    }
    if (edo && near > depth / 2 + 3) lay("jp.foxes", 0, depth / 2 + 1.6);
  }
  // The hall the townspeople worship in stands before their guardian shrine, where its court has room.
  const hall = depth / 2 + WORSHIP_HALL.gap,
    worship =
      facility === "main-shrine" &&
      near - hall - WORSHIP_HALL.depth >= WORSHIP_HALL.court &&
      [-1, 1].every(side => [hall, hall + WORSHIP_HALL.depth].every(t => within((side * WORSHIP_HALL.width) / 2, t)));
  if (worship) lay("jp.worship-hall", 0, hall + WORSHIP_HALL.depth / 2);
  const front = worship ? hall + WORSHIP_HALL.depth : depth / 2,
    step = Math.min(front + 3.4, (front + near) / 2 + 0.5);
  for (const side of [-1, 1]) lay("jp.lantern", side * (enclosed ? Math.min(2.6, right - 1) : 2.6), step);
  return pieces;
}

/** Where the privy of a precinct stands, in its frame: along a side wall, by the gate for choice, as the privies of the
 * Zen temples stand by theirs; the largest that has room. */
function precinctPrivy(
  parts: readonly string[],
  { left, right, back, near, way }: Record<"left" | "right" | "back" | "near" | "way", number>,
  taken: readonly [number, number, number, number][]
): { part: string; s: number; t: number } | undefined {
  for (const part of parts) {
    const [width, , depth] = japaneseTownPart(part)!.size,
      [w, d] = [width / 2, depth / 2],
      { wall, building, way: clear } = PRIVY_CLEAR;
    for (let t = near - wall - d; t >= back + wall + d; t -= 0.5)
      for (const s of way > 0 ? [left + wall + w, right - wall - w] : [right - wall - w, left + wall + w])
        if (
          Math.abs(s - way) - w >= clear &&
          taken.every(
            ([s0, s1, t0, t1]) =>
              s + w + building <= s0 || s - w - building >= s1 || t + d + building <= t0 || t - d - building >= t1
          )
        )
          return { part, s, t };
  }
}
