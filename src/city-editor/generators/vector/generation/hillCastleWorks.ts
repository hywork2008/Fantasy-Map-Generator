/**
 * What stands on a Japanese hill castle's wards (docs/plan/ce-meshless-japanese-hill-castles.md §5): a fence or wall
 * round each, gates where the ways between them come up, turrets, and the buildings its garrison needs. Read from the
 * saved floors and ditches alone, so the plan view, the 3D view and the housing count agree.
 */
import type { CastleKitInput, KitBridge, KitGate, KitPoint, KitTower } from "@/buildings/fortresses/castleKit";
import type { FortressPlan } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonCentroid, segmentsIntersect } from "@/city-editor/generators/geom";
import { offsetRing } from "@/city-editor/generators/vector/geometry/routing";
import type { HistoricalPeriod } from "@/city-editor/types/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import {
  castleTierLevelAt,
  closestPair,
  distanceToRing,
  placeCastleComponents,
  tierStairFootprint
} from "./castleTierPlan";
import { type CastleTier, castleTiersFromEarthworks } from "./castleTiers";
import { FORT_FACILITY_CATALOG, type FortFacilityId, type FortFacilityLayoutResult } from "./fortFacilities";
import { isHillDitchId } from "./hillCastlePlan";

/** A ward's fence stands this far inside the floor's edge. */
const FENCE_INSET_METERS = 0.9;
/** Dry-stone facing stands on the edge itself and holds the floor up. */
const FACING_INSET_METERS = 0.2;
const GATE_WIDTH_METERS = 3.2;
const GREAT_GATE_METERS = 4.5;
/** At the foot of a higher ward's scarp no fence is wanted. */
const SCARP_FOOT_METERS = 9;
const PATH_WIDTH_METERS = 2.4;
/** Dry-stone facing: as high as the ward stands over the ground before it, within these. */
const FACING_METERS = [2, 6.5] as const;
const WALL_THICKNESS_METERS = { stone: 1.8, earth: 1.6 };
const BANK_METERS = 0.6;
const TOWER = { watchHalf: 2.2, watchMeters: 8.5, turretHalf: 3.6, inset: 3.4 };

/** What the castle's facilities are drawn as before 1600 (assets-src/fort-facilities/yama.py). */
const TIMBER_PARTS: Readonly<Record<string, string>> = {
  "fort.officers-hall": "yama.shuden",
  "fort.barracks.small": "yama.nagaya",
  "fort.stables": "yama.nagaya",
  "fort.armory-smithy": "yama.kura",
  "fort.granary": "yama.kura",
  "fort.guard-post": "yama.kura",
  "fort.well-cistern": "shiro.well"
};

/** Whether the castle is a Japanese hill castle, its wards levelled along a ridge. */
export const isHillCastle = (settings: Pick<VectorGenerationSettings, "castle"> | undefined) =>
  settings?.castle?.footing === "ridge";

/** Hill castles were faced with dry stone and given a keep and plastered turrets from about 1600 (§3). */
export const hillCastleInStone = (period: HistoricalPeriod | undefined) =>
  !!period && historicalPeriodIndex(period) >= historicalPeriodIndex("maritimeEra");

export interface HillCastleWard {
  tier: CastleTier;
  /** Its fence's open stretches, each gate's opening left out. */
  fences: Point[][];
}
export interface HillCastleGate {
  at: Point;
  /** Out of the ward, square to its fence. */
  front: Point;
  levelMeters: number;
  /** The castle's own first gate, or one between two wards. */
  outer: boolean;
}
export interface HillCastlePath {
  from: Point;
  to: Point;
  fromMeters: number;
  toMeters: number;
  /** Over a ditch on a timber bridge; else steps up the scarp. */
  bridged: boolean;
}
export interface HillCastleLayout {
  stone: boolean;
  wards: HillCastleWard[];
  gates: HillCastleGate[];
  paths: HillCastlePath[];
  towers: { at: Point; tier: number }[];
}

const unit = (a: Point, b: Point): Point => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};

/** The point of a closed line nearest `p`, and the line's outward normal there. */
function onRing(ring: readonly Point[], p: Point): { at: Point; front: Point; distance: number } {
  let best = { at: ring[0], front: [1, 0] as Point, distance: Infinity };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      [dx, dy] = [b[0] - a[0], b[1] - a[1]],
      t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))),
      at: Point = [a[0] + dx * t, a[1] + dy * t],
      distance = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (distance >= best.distance) return;
    const u = unit(a, b),
      n: Point = [u[1], -u[0]],
      out = pointInPolygon([at[0] + n[0] * 0.3, at[1] + n[1] * 0.3], ring as Point[]);
    best = { at, front: out ? [-n[0], -n[1]] : n, distance };
  });
  return best;
}

/** A closed line cut where `open` says so, read every half metre: its remaining stretches. */
function openStretches(ring: readonly Point[], open: (p: Point) => boolean): Point[][] {
  const samples: { p: Point; corner: boolean; open: boolean }[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let k = 0; k < n; k++) {
      const p: Point = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      samples.push({ p, corner: k === 0, open: open(p) });
    }
  });
  const start = samples.findIndex(s => s.open);
  if (start < 0) return [[...ring, ring[0]]];
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (let k = 1; k <= samples.length; k++) {
    const s = samples[(start + k) % samples.length],
      next = samples[(start + k + 1) % samples.length];
    if (s.open) {
      if (run.length > 1) runs.push(run);
      run = [];
    } else if (!run.length || s.corner || next.open) run.push(s.p);
  }
  return runs.filter(r => r.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - r[i][0], p[1] - r[i][1]), 0) > 2);
}

function insetOutline(outline: Point[], meters: number): Point[] {
  try {
    const ring = offsetRing(outline, -meters);
    return ring.length >= 3 ? ring : outline;
  } catch {
    return outline;
  }
}

/**
 * The ways between the wards (§5.2): each ward is joined to the nearest of those already joined, the main one first, so
 * none is cut off. A way leads from the lower of the two up to the higher.
 */
function waysBetween(tiers: readonly CastleTier[]) {
  const joined = [tiers[0]],
    left = new Set(tiers.slice(1)),
    ways: (Omit<HillCastlePath, "bridged"> & { lower: CastleTier; upper: CastleTier })[] = [];
  while (left.size) {
    let best: { a: CastleTier; b: CastleTier; onA: Point; onB: Point; gap: number } | undefined;
    for (const a of joined)
      for (const b of left) {
        const pair = closestPair(a.outline, b.outline);
        if (!best || pair.gap < best.gap) best = { a, b, ...pair };
      }
    const { a, b, onA, onB } = best!,
      up = a.levelMeters >= b.levelMeters;
    ways.push({
      lower: up ? b : a,
      upper: up ? a : b,
      from: up ? onB : onA,
      to: up ? onA : onB,
      fromMeters: (up ? b : a).levelMeters,
      toMeters: (up ? a : b).levelMeters
    });
    joined.push(b);
    left.delete(b);
  }
  return ways;
}

/** The castle's fences, gates, ways and turrets (§5.1, §5.2), its first gate at `gatePoint`. */
export function layHillCastle(doc: VectorCityDocument, gatePoint: Point): HillCastleLayout | undefined {
  const earthworks = doc.environment?.relief?.earthworks ?? [],
    tiers = castleTiersFromEarthworks(earthworks);
  if (!tiers.length) return undefined;
  const stone = hillCastleInStone(doc.context.historicalPeriod),
    ditches = earthworks.flatMap(w => (w.kind === "ditch" && isHillDitchId(w.id) ? [w.line] : [])),
    gateTier = tiers.reduce((a, b) =>
      distanceToRing(gatePoint, b.outline) < distanceToRing(gatePoint, a.outline) ? b : a
    ),
    fence = new Map(tiers.map(t => [t.n, insetOutline(t.outline, stone ? FACING_INSET_METERS : FENCE_INSET_METERS)])),
    paths = waysBetween(tiers).map(way => ({
      ...way,
      bridged: ditches.some(line => line.some((p, i) => i > 0 && segmentsIntersect(line[i - 1], p, way.from, way.to)))
    })),
    gateAt = (tier: CastleTier, p: Point, outer: boolean): HillCastleGate => {
      const { at, front } = onRing(fence.get(tier.n)!, p);
      return { at, front, levelMeters: tier.levelMeters, outer };
    },
    gates = [gateAt(gateTier, gatePoint, true), ...paths.map(p => gateAt(p.upper, p.to, false))],
    openings = [
      ...gates.map(g => ({ at: g.at, half: (g.outer ? GREAT_GATE_METERS : GATE_WIDTH_METERS) / 2 + 0.55 })),
      ...paths.map(p => ({ at: onRing(fence.get(p.lower.n)!, p.from).at, half: PATH_WIDTH_METERS / 2 + 0.3 }))
    ],
    wards = tiers.map(tier => {
      const higher = tiers.filter(t => t.levelMeters > tier.levelMeters + 1);
      return {
        tier,
        fences: openStretches(
          fence.get(tier.n)!,
          p =>
            openings.some(o => Math.hypot(o.at[0] - p[0], o.at[1] - p[1]) < o.half) ||
            higher.some(t => distanceToRing(p, t.outline) < SCARP_FOOT_METERS)
        )
      };
    });
  // A lookout on the main ward's corner farthest from its own gate, and one over the castle's first gate.
  const corner = (tier: CastleTier, score: (p: Point) => number): Point => {
      const ring = insetOutline(tier.outline, TOWER.inset);
      return ring.reduce((a, b) => (score(b) > score(a) ? b : a));
    },
    clear = (p: Point) => Math.min(...gates.map(g => Math.hypot(g.at[0] - p[0], g.at[1] - p[1]))),
    towers = [{ at: corner(tiers[0], clear), tier: 0 }];
  if (gateTier !== tiers[0])
    towers.push({
      at: corner(gateTier, p => {
        const d = Math.hypot(p[0] - gates[0].at[0], p[1] - gates[0].at[1]);
        return d < 6 || clear(p) < 5 ? -d - 100 : -d;
      }),
      tier: gateTier.n
    });
  return {
    stone,
    wards,
    gates,
    paths: paths.map(({ lower: _l, upper: _u, ...path }) => path),
    towers
  };
}

/** Long houses fill the wards until the garrison is housed or this share of a ward is built on. */
const BUILT_SHARE = 0.42;
const MOST_LONG_HOUSES = 14;

/** The castle's buildings (§5.3): the lord's hall, storehouses, stable, well and guardhouse, then long houses. */
export function hillCastleFacilities(
  layout: HillCastleLayout,
  gatePoint: Point,
  garrison: number
): FortFacilityLayoutResult {
  const tiers = layout.wards.map(w => w.tier),
    base = castleTierLevelAt(tiers, gatePoint),
    floor = tiers.reduce((n, t) => n + areaOf(t.outline), 0),
    wanted: FortFacilityId[] = [
      ...(layout.stone ? (["fort.keep-tower.small"] as const) : []),
      "fort.officers-hall",
      "fort.granary",
      ...(floor > 2200 ? (["fort.armory-smithy"] as const) : []),
      ...(floor > 3200 ? (["fort.stables"] as const) : []),
      "fort.well-cistern",
      "fort.guard-post"
    ],
    capacityOf = (id: FortFacilityId) => FORT_FACILITY_CATALOG[id].baseCapacity;
  let housed = wanted.reduce((n, id) => n + capacityOf(id), 0),
    built = wanted.reduce(
      (n, id) => n + FORT_FACILITY_CATALOG[id].widthMeters * FORT_FACILITY_CATALOG[id].depthMeters,
      0
    );
  for (let i = 0; i < MOST_LONG_HOUSES && housed < garrison && built < floor * BUILT_SHARE; i++) {
    wanted.push("fort.barracks.small");
    housed += capacityOf("fort.barracks.small");
    built +=
      FORT_FACILITY_CATALOG["fort.barracks.small"].widthMeters *
      FORT_FACILITY_CATALOG["fort.barracks.small"].depthMeters;
  }
  const { placed, unplaced } = placeCastleComponents(
      tiers,
      wanted.map((id, i) => ({
        id: `hill:${i}`,
        kind: id,
        widthMeters: FORT_FACILITY_CATALOG[id].widthMeters,
        depthMeters: FORT_FACILITY_CATALOG[id].depthMeters
      })),
      {
        insetMeters: FENCE_INSET_METERS + 0.9,
        gapMeters: 1.2,
        spine: [polygonCentroid(tiers[0].outline), polygonCentroid(tiers.at(-1)!.outline)],
        keepClear: [
          ...layout.paths.map(tierStairFootprint),
          ...layout.gates.map(g => gateYard(g)),
          ...layout.towers.map(t => squareAt(t.at, TOWER.turretHalf + 0.6))
        ]
      }
    ),
    facilities = placed.map(p => {
      const id = wanted[Number(p.id.split(":")[1])],
        spec = FORT_FACILITY_CATALOG[id],
        [a, b] = p.footprint,
        tier = tiers.find(t => t.n === p.tier)!;
      return {
        id: `fort:fac:${p.id}`,
        fortFacilityId: id,
        wardId: p.tier === 0 ? ("inner" as const) : ("outer" as const),
        center: polygonCentroid(p.footprint),
        facingRadians: Math.atan2(b[1] - a[1], b[0] - a[0]),
        widthMeters: spec.widthMeters,
        depthMeters: spec.depthMeters,
        heightMeters: spec.heightMeters,
        storeys: spec.storeys,
        elevationMeters: Math.round((tier.levelMeters - base) * 100) / 100,
        footprint: p.footprint,
        capacity: spec.baseCapacity,
        roof: spec.roof === "lean-to" ? ("gable" as const) : spec.roof,
        bodyColor: spec.bodyColor,
        roofColor: spec.roofColor,
        foundationSkirtMeters: 1
      };
    }),
    castleHoused = facilities.reduce((n, f) => n + f.capacity, 0);
  return {
    facilities,
    gatehouseCapacity: 0,
    castleHoused,
    overflowPopulation: Math.max(0, garrison - castleHoused),
    circulation: [],
    ...(unplaced.length ? { unplacedOnTiers: unplaced.map(id => wanted[Number(id.split(":")[1])]) } : {})
  };
}

const areaOf = (ring: readonly Point[]) =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0)
  ) / 2;

const squareAt = ([x, y]: Point, half: number): Point[] => [
  [x - half, y - half],
  [x + half, y - half],
  [x + half, y + half],
  [x - half, y + half]
];

/** The ground inside a gate no building takes. */
function gateYard({ at, front, outer }: HillCastleGate): Point[] {
  const half = outer ? 3 : 2.2,
    depth = outer ? 9 : 5,
    side: Point = [-front[1], front[0]],
    to = (d: number, w: number): Point => [at[0] - front[0] * d + side[0] * w, at[1] - front[1] * d + side[1] * w];
  return [to(-1, -half), to(-1, half), to(depth, half), to(depth, -half)];
}

/** The style's plan emptied of what its own curtain would carry: the wards take its place. */
export function hillCastleFortressPlan(styled: FortressPlan, layout: HillCastleLayout): FortressPlan {
  return {
    ...styled,
    ramparts: [],
    buildings: [],
    defensiveGates: [],
    courtyards: layout.wards.map(w => ({ polygon: w.tier.outline, texture: "packed_dirt" })),
    props: [],
    towers: layout.towers.map(t => ({
      kind: layout.stone ? ("yagura_corner" as const) : ("wood_watchtower" as const),
      point: t.at,
      radius: layout.stone ? TOWER.turretHalf : TOWER.watchHalf,
      polygon: squareAt(t.at, layout.stone ? TOWER.turretHalf : TOWER.watchHalf)
    }))
  };
}

/**
 * The castle as the kit's parts (§5.1): `base` is the style's own input for the same plan, whose buildings are kept.
 * Levels are over `baseMeters`. After 1600 each floor is faced with dry stone, level with it, a plastered wall along
 * its head; before, a low bank carries a wall round the main ward and board fences round the others.
 */
export function hillCastleKit(
  base: CastleKitInput,
  layout: HillCastleLayout,
  baseMeters: number,
  toGround: (p: Point) => KitPoint,
  /** The ground as it lies round the castle, its floors and scarps in it. */
  heightAt: (p: Point) => number
): CastleKitInput {
  const walls: CastleKitInput["walls"] = [],
    { stone } = layout,
    facing = new Map<number, number>();
  for (const { tier, fences } of layout.wards) {
    const level = tier.levelMeters - baseMeters,
      // How far the ground falls just outside the floor, where it does.
      falls = tier.outline
        .map(p => {
          const { front } = onRing(tier.outline, p);
          return tier.levelMeters - heightAt([p[0] + front[0] * 4, p[1] + front[1] * 4]);
        })
        .sort((a, b) => a - b),
      height = Math.max(FACING_METERS[0], Math.min(FACING_METERS[1], falls[Math.floor(falls.length * 0.75)]));
    facing.set(tier.n, height);
    const inside = toGround(polygonCentroid(tier.outline));
    for (const line of fences)
      walls.push({
        line: line.map(toGround),
        inside,
        closed: false,
        thicknessMeters: WALL_THICKNESS_METERS[stone ? "stone" : "earth"],
        heightMeters: stone ? height : BANK_METERS,
        material: "stone",
        baseMeters: stone ? level - height : level,
        skirtMeters: stone ? 2.5 : 1.2,
        ...(stone ? {} : { bank: true }),
        ...(stone || tier.n === 0 ? {} : { boards: true })
      });
  }
  const gates: KitGate[] = layout.gates.map(g => {
      const a = toGround(g.at),
        b = toGround([g.at[0] + g.front[0], g.at[1] + g.front[1]]),
        front: KitPoint = [b[0] - a[0], b[1] - a[1]],
        great = stone && g.outer;
      return {
        at: a,
        front,
        wallAngle: Math.atan2(-front[0], front[1]),
        widthMeters: g.outer ? GREAT_GATE_METERS : GATE_WIDTH_METERS,
        wallHeightMeters: great ? 4 : BANK_METERS,
        wallThicknessMeters: WALL_THICKNESS_METERS[stone ? "stone" : "earth"],
        material: "stone",
        baseMeters: g.levelMeters - baseMeters,
        ...(great ? {} : { light: true }),
        ...(stone ? {} : { modelPart: "yama.gate" })
      };
    }),
    bridges: KitBridge[] = layout.paths.map(p => ({
      ...(p.bridged ? {} : { kind: "stair" as const }),
      from: toGround(p.from),
      fromMeters: p.fromMeters - baseMeters,
      to: toGround(p.to),
      toMeters: p.toMeters - baseMeters,
      widthMeters: PATH_WIDTH_METERS,
      material: "timber" as const
    })),
    towers: KitTower[] = layout.towers.map(t => {
      const tier = layout.wards.find(w => w.tier.n === t.tier)!.tier,
        level = tier.levelMeters - baseMeters,
        height = facing.get(tier.n)!;
      return stone
        ? {
            kind: "square",
            at: toGround(t.at),
            radiusMeters: TOWER.turretHalf,
            heightMeters: height + 8,
            baseMeters: level - height,
            skirtMeters: 2.5
          }
        : {
            kind: "watch",
            at: toGround(t.at),
            radiusMeters: TOWER.watchHalf,
            heightMeters: TOWER.watchMeters,
            baseMeters: level,
            modelPart: "yama.seiro-yagura"
          };
    });
  const { gateCourt: _court, ...rest } = base,
    // Before 1600 the houses on the mountain were of timber under boards, not of plaster under tiles.
    buildings = stone
      ? base.buildings
      : base.buildings.map(b => ({ ...b, modelPart: TIMBER_PARTS[b.fortFacilityId ?? ""] ?? b.modelPart }));
  return { ...rest, buildings, walls, gates, towers, bastions: [], outworks: [], bridges };
}
