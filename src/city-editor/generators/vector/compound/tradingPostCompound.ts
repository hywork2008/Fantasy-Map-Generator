import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorFeature } from "@/city-editor/types/vector/environment";
import type { VectorUrbanCompoundEntry } from "@/city-editor/types/vector/urban";
import { evaluateAnchor } from "../geometry/curves";
import { allVectorWater } from "../geometry/water";
import type { VectorCompoundContext, VectorCompoundPlan } from "./pipeline";
import { campGround, placeInCamp, type RoadsideSite, rectangle, siteBesideRoad, takeIntoSite } from "./siting";
import { compoundAsset, compoundSupportDistrict, placeCompoundBuilding, placeSupportHuts } from "./supportHuts";

/** The palisaded court's feature (docs/plan/ce-meshless-burg-group-generation.md §5.2.4, D9). */
export const STOCKADE_FEATURE_ID = "feature:stockade";
/** The factor's house and a bunkhouse, with whom each houses (plan §5.2.4 (b) 2). */
export const FACTOR_HOUSE_CAPACITY = 20;
export const BUNKHOUSE_CAPACITY = 24;
/** The bunkhouses a court may want; a 70 m palisade holds four down its sides, the rest of its people camp outside. */
const MAX_BUNKHOUSES = 6;
/** A seasonal traders' tent and trading hut (plan §5.2.4 (b) 3). */
export const TRADER_TENT_CAPACITY = 8;
export const TRADING_HUT_CAPACITY = 16;
/** The palisade's side, 35 to 70 m (plan §5.2.4 (b)), its stakes' depth and the corner blockhouses' side. */
const STOCKADE_SIDES = [35, 40, 45, 50, 55, 60, 65, 70];
const PALISADE_METERS = 0.6;
const BLOCKHOUSE_METERS = 5;
const GATE_METERS = 5;
/** Ground kept clear inside the palisade, past the blockhouses, and between buildings. */
const INSET_METERS = 6.5;
const GAP_METERS = 2;
/** The open yard behind the gate, either side of its opening. */
const GATE_YARD_METERS = 3;

const TENT = compoundAsset("compound-facility.trader-tent", "Traders' tent", 6, 4, 3, 1.5, 1.5);
const TRADING_HUT = compoundAsset("compound-facility.trading-hut", "Trading hut", 10, 6, 4.5, 2, 1.5);
const LANDING = compoundAsset("compound-facility.landing", "Landing stage", 12, 6, 1, 1.5, 3);

interface Building {
  name: string;
  /** Along its strip, and across it. */
  length: number;
  width: number;
  height: number;
  color: string;
  capacity: number;
}
const FACTOR_HOUSE: Building = {
  name: "factor",
  length: 16,
  width: 10,
  height: 7,
  color: "#8a6a4a",
  capacity: FACTOR_HOUSE_CAPACITY
};
const STOREHOUSE: Building = { name: "store", length: 16, width: 10, height: 6, color: "#7d6448", capacity: 0 };
const BUNKHOUSE: Building = {
  name: "bunkhouse",
  length: 16,
  width: 8,
  height: 5,
  color: "#8f714f",
  capacity: BUNKHOUSE_CAPACITY
};
const SMITHY: Building = { name: "smithy", length: 8, width: 6, height: 4.5, color: "#6f5a44", capacity: 0 };
const COOPERAGE: Building = { name: "cooperage", length: 8, width: 6, height: 4.5, color: "#7a6448", capacity: 0 };

/** The court's buildings for a palisade of `side` (local metres: x along the road, y away from it, the gate at
 * y = −side/2): the factor's house and stores along the back, bunkhouses down the sides, a smithy and a cooperage in
 * the front row either side of the gate's yard, a store that finds no room at the back where any strip has it.
 * Undefined unless every building finds room. */
function stockadeLayout(side: number, bunkhouses: number, stores: number) {
  const h = side / 2,
    lo = -h + INSET_METERS,
    hi = h - INSET_METERS,
    depth = 10,
    // Strips: [start x, start y, direction along the strip, length], buildings set across them `depth` deep.
    back = { origin: [lo, hi] as Point, along: [1, 0] as Point, across: [0, -1] as Point, length: hi - lo },
    sideTop = hi - depth - GAP_METERS,
    sides = [
      { origin: [lo, sideTop] as Point, along: [0, -1] as Point, across: [1, 0] as Point, length: sideTop - lo },
      { origin: [hi, sideTop] as Point, along: [0, -1] as Point, across: [-1, 0] as Point, length: sideTop - lo }
    ],
    yard = GATE_YARD_METERS + GATE_METERS / 2,
    front = [
      {
        origin: [lo + depth + GAP_METERS, lo] as Point,
        along: [1, 0] as Point,
        across: [0, 1] as Point,
        length: -yard - (lo + depth + GAP_METERS)
      },
      {
        origin: [hi - depth - GAP_METERS, lo] as Point,
        along: [-1, 0] as Point,
        across: [0, 1] as Point,
        length: hi - depth - GAP_METERS - yard
      }
    ],
    strips = [back, ...sides, ...front].map(strip => ({ ...strip, used: 0 })),
    rects: { item: Building; box: [number, number, number, number] }[] = [];
  const put = (item: Building, allowed: typeof strips) => {
    const strip = allowed.find(s => s.used + item.length <= s.length + 1e-9 && item.width <= depth);
    if (!strip) return false;
    const a: Point = [strip.origin[0] + strip.along[0] * strip.used, strip.origin[1] + strip.along[1] * strip.used],
      b: Point = [
        a[0] + strip.along[0] * item.length + strip.across[0] * item.width,
        a[1] + strip.along[1] * item.length + strip.across[1] * item.width
      ];
    rects.push({
      item,
      box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
    });
    strip.used += item.length + GAP_METERS;
    return true;
  };
  const [backStrip, left, right, frontLeft, frontRight] = strips;
  if (!put(FACTOR_HOUSE, [backStrip])) return undefined;
  for (let n = 0; n < stores; n++)
    if (!put(STOREHOUSE, [backStrip, right, left, frontRight, frontLeft])) return undefined;
  for (let n = 0; n < bunkhouses; n++) if (!put(BUNKHOUSE, n % 2 ? [right, left] : [left, right])) return undefined;
  if (!put(SMITHY, [frontLeft, frontRight, left, right])) return undefined;
  if (!put(COOPERAGE, [frontRight, frontLeft, right, left])) return undefined;
  return rects;
}

/** The pieces of the palisade, its corner blockhouses and its court's buildings, in world metres. */
function stockadePieces(site: RoadsideSite, side: number, rects: NonNullable<ReturnType<typeof stockadeLayout>>) {
  const h = side / 2,
    world = ([x0, y0, x1, y1]: [number, number, number, number]): Point[] =>
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1]
      ].map(([x, y]) => [
        site.center[0] + site.along[0] * x + site.away[0] * y,
        site.center[1] + site.along[1] * x + site.away[1] * y
      ]),
    p = PALISADE_METERS,
    b = BLOCKHOUSE_METERS,
    g = GATE_METERS / 2,
    pieces: VectorFeature["pieces"] = [];
  // Each piece is named by its part (`…:piece:<n>:<part>`), so the 3D view lays the court out again with the castle
  // kit (`vectorStockadeAssembly`); a building's outline starts along its length.
  const add = (
    part: string,
    role: VectorFeature["pieces"][number]["role"],
    box: [number, number, number, number],
    height: number,
    color: string
  ) => {
    const ring = world(box),
      along = box[3] - box[1] > box[2] - box[0] ? [...ring.slice(1), ring[0]] : ring;
    pieces.push({
      id: `${STOCKADE_FEATURE_ID}:piece:${pieces.length + 1}:${part}`,
      role,
      polygon: { outer: along, holes: [] },
      heightMeters: height,
      color
    });
  };
  add("ground", "ground", [-h, -h, h, h], 0.05, "#c8b893");
  // The palisade: its front open at the gate, facing the road.
  for (const box of [
    [-h, -h, -g, -h + p],
    [g, -h, h, -h + p],
    [-h, h - p, h, h],
    [-h, -h + p, -h + p, h - p],
    [h - p, -h + p, h, h - p]
  ] as [number, number, number, number][])
    add("palisade", "structure", box, 4, "#6e5536");
  for (const [x, y] of [
    [-h, -h],
    [h - b, -h],
    [h - b, h - b],
    [-h, h - b]
  ])
    add("blockhouse", "structure", [x, y, x + b, y + b], 7, "#5f4a31");
  for (const { item, box } of rects) add(item.name, "structure", box, item.height, item.color);
  return pieces;
}

/**
 * A trading post (plan §5.2.4): a palisaded court beside its road — by the water where it has some — holding the
 * factor's house, stores, bunkhouses, a smithy and a cooperage, a landing stage on the shore, the seasonal traders'
 * tents and huts outside, and a few log huts. No street blocks, houses, plaza, church or market cross. People the court
 * and the camp could not take stay unplaced (`compound-capacity`).
 */
export function planVectorTradingPost(doc: VectorCityDocument, context: VectorCompoundContext): VectorCompoundPlan {
  const entries: VectorUrbanCompoundEntry[] = [],
    reasons: string[] = [],
    core = context.coreTargetPopulation,
    water = allVectorWater(doc).length > 0,
    stores = 1 + Number(core > 200) + Number(core > 500),
    wanted = Math.max(1, Math.min(MAX_BUNKHOUSES, Math.ceil((core - FACTOR_HOUSE_CAPACITY) / BUNKHOUSE_CAPACITY)));
  // Step 2: the smallest palisade that holds the court's buildings, fewer bunkhouses where none does.
  let plan: { side: number; rects: NonNullable<ReturnType<typeof stockadeLayout>>; site: RoadsideSite } | undefined;
  for (let bunkhouses = wanted; bunkhouses >= 1 && !plan; bunkhouses--)
    for (const side of STOCKADE_SIDES) {
      const rects = stockadeLayout(side, bunkhouses, stores);
      if (!rects) continue;
      const site =
        siteBesideRoad(doc, side, side, { water }) ?? siteBesideRoad(doc, side, side, { water, beyond: true });
      if (site) {
        plan = { side, rects, site };
        break;
      }
    }
  if (!plan) {
    reasons.push("trading-post-unplaced");
    return { placementIds: [], pathIds: [], entries, districts: [compoundSupportDistrict(doc)], reasons };
  }
  const { side, rects, site } = plan,
    mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    boundary = rectangle(site.center, site.along, site.away, side / 2, side / 2),
    entrance = mid(boundary[0], boundary[1]),
    target = evaluateAnchor(site.road, site.anchor);
  takeIntoSite(doc, boundary);
  doc.environment ??= { features: {}, hidden: [] };
  doc.environment.features[STOCKADE_FEATURE_ID] = {
    id: STOCKADE_FEATURE_ID,
    kind: "stockade",
    boundary: { outer: boundary, holes: [] },
    access: site.anchor,
    entrance,
    connector: [entrance, target],
    pathIds: [],
    placementIds: [],
    pieces: stockadePieces(site, side, rects),
    settings: { density: 0.7, heightMeters: 4, activity: "closed", culture: "timber", moatWidthMeters: 0 },
    editPolicy: "editable"
  };
  const capacity = rects.reduce((n, r) => n + r.item.capacity, 0);
  let left = core;
  const housed = Math.min(left, capacity);
  entries.push({ id: STOCKADE_FEATURE_ID, role: "stockade", capacity, housed });
  left -= housed;
  // Step 3: the seasonal traders' camp outside the gate, a trading hut for every sixteen and a tent for the rest.
  const ground = campGround(doc, entrance),
    placementIds: string[] = [];
  for (let n = 0; left > 0; n++) {
    const placed = placeInCamp(doc, context.settings, ground, [
      ...(left > TRADER_TENT_CAPACITY ? [{ id: `compound:camp:trading-hut:${n}`, asset: TRADING_HUT }] : []),
      { id: `compound:camp:tent:${n}`, asset: TENT }
    ]);
    if (!placed) break;
    const room = placed.id.includes(":trading-hut:") ? TRADING_HUT_CAPACITY : TRADER_TENT_CAPACITY,
      inCamp = Math.min(left, room);
    entries.push({ id: placed.id, role: "seasonalCamp", capacity: room, housed: inCamp });
    placementIds.push(placed.id);
    left -= inCamp;
  }
  if (left > 0) reasons.push("compound-camp-room");
  // The landing stage on the nearest shore, where the post has water.
  if (water) {
    const landing = placeCompoundBuilding(
      doc,
      context.settings,
      { id: "compound:landing", asset: LANDING, riverbankMaxDistanceMeters: 30 },
      entrance,
      ground.land
    );
    if (landing) placementIds.push(landing.id);
    else reasons.push("trading-post-landing-unplaced");
  }
  // Step 1: the log huts outside the palisade.
  const huts = placeSupportHuts(doc, context.settings, context.supportDwellings, entrance, ground.land);
  return {
    placementIds: [...placementIds, ...huts],
    pathIds: ground.streets,
    entries,
    districts: [compoundSupportDistrict(doc)],
    reasons
  };
}
