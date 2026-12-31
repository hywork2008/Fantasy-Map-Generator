import type {
  CastleKitInput,
  KitBridge,
  KitBuilding,
  KitOutwork,
  KitPoint,
  KitTower
} from "@/buildings/fortresses/castleKit";
import type { FortressPlan } from "@/city-editor/generators/castleLayoutBuilder";
import { pointInPolygon, polygonCentroid } from "@/city-editor/generators/geom";
import { distance } from "@/city-editor/generators/vector/geometry/network";
import type { Point } from "@/city-editor/types/primitives";
import type { CastleGateCourt } from "./castleMasugata";
import { type CastleTierWorks, TIER_BREASTWORK, TIER_STAIR } from "./castleTierPlan";
import type { FortApproachPlan } from "./fortApproach";
import { FORT_FACILITY_CATALOG, type FortFacilityLayoutResult } from "./fortFacilities";

/** Curtain heights by style (castle overhaul §7): a bastioned citadel's rampart is as low as its bastions, and a
 * concentric castle's outer curtain stands at town-wall height (8 m) beneath its taller inner curtain. */
const CURTAIN_HEIGHT: Partial<Record<FortressPlan["style"], number>> = {
  "bastion-citadel": 6,
  concentric: 8,
  "motte-bailey": 4,
  // Dry-stone ramparts, which carry a plastered wall and turrets over this.
  "japanese-shiro": 5
};
const CURTAIN_HEIGHT_METERS = 10;
const INNER_WALL_RISE_METERS = 4;
const HONMARU_WALL_RISE_METERS = 2;
const TOWER_HEIGHT: Record<KitTower["kind"], number> = { drum: 14, square: 14, gun: 9, watch: 10 };
/** The town wall's thickness where none is given: the parapet left out over it is this and a metre more. */
const TOWN_WALL_METERS = 2.6;
const BASTION_HEIGHT_METERS = 6;
const GATE_WIDTH_METERS = 4.5;
/** Masonry under an inner gate's piers where the castle stands on a slope. */
const GATE_FOOTING_SKIRT_METERS = 3;
/** A building's height over its foot (the CE's castle pieces use the same). */
const BUILDING_HEIGHT: Record<string, number> = {
  main_keep: 24,
  small_keep: 16,
  great_hall: 12,
  palace_wing: 11,
  chapel: 14,
  barracks: 8,
  service: 7,
  watari_yagura: 9,
  tamon_yagura: 9
};
const MOTTE_KEEP_HEIGHT_METERS = 12;
const STONE_RANGE = "fort.curtain-barracks.module";

/**
 * The Blender-built part that draws a style's building (docs/plan/ce-meshless-fort-interior-facilities.md §8), by its
 * kind, and its ranges along the curtain.
 */
const STYLE_PARTS: Partial<Record<FortressPlan["style"], Partial<Record<string, string>>>> = {
  "norman-keep": {
    main_keep: "castle.great-keep",
    great_hall: "castle.great-hall",
    chapel: "fort.chapel",
    service: "castle.kitchen",
    range: STONE_RANGE
  },
  concentric: { great_hall: "castle.great-hall", chapel: "fort.chapel", range: STONE_RANGE },
  "bastion-citadel": { palace_wing: "castle.governors-house", barracks: "castle.barracks", range: STONE_RANGE },
  "japanese-shiro": {
    main_keep: "shiro.tenshu",
    small_keep: "shiro.small-tenshu",
    watari_yagura: "shiro.kura",
    tamon_yagura: "shiro.tamon-yagura",
    palace_wing: "shiro.goten",
    range: "shiro.nagaya"
  },
  "motte-bailey": {
    range: "castle.timber-stables",
    main_keep: "castle.timber-keep",
    great_hall: "castle.timber-hall",
    barracks: "castle.timber-stables"
  }
};

/** What a Japanese fort's facilities are drawn as (`FortFacilityId`), at their own plans. */
const SHIRO_FACILITY_PARTS: Partial<Record<string, string>> = {
  "fort.keep-tower.large": "shiro.tenshu",
  "fort.keep-tower.small": "shiro.small-tenshu",
  "fort.officers-hall": "shiro.goten",
  "fort.barracks.small": "shiro.nagaya",
  "fort.barracks.medium": "shiro.nagaya",
  "fort.barracks.large": "shiro.nagaya",
  "fort.curtain-barracks.module": "shiro.nagaya",
  "fort.stables": "shiro.nagaya",
  "fort.infirmary": "shiro.nagaya",
  "fort.granary": "shiro.kura",
  "fort.armory-smithy": "shiro.kura",
  "fort.chapel": "shiro.yashiro",
  "fort.well-cistern": "shiro.well",
  "fort.guard-post": "shiro.bansho"
};

/** Masonry under a gate court's walls where the castle stands on a slope. */
const GATE_COURT_SKIRT_METERS = 4;

function kitGateCourt(
  court: CastleGateCourt,
  toGround: (p: Point) => KitPoint,
  wall: Omit<CastleKitInput["walls"][number], "line" | "closed">
): NonNullable<CastleKitInput["gateCourt"]> {
  const origin = toGround([0, 0]);
  return {
    centre: toGround(polygonCentroid(court.outline)),
    walls: court.walls.map(line => ({ ...wall, line: line.map(toGround), closed: false })),
    gates: court.gates.map(({ kind, at, front, widthMeters }) => {
      const [x, z] = toGround(front),
        look: KitPoint = [x - origin[0], z - origin[1]];
      return {
        at: toGround(at),
        front: look,
        wallAngle: Math.atan2(-look[0], look[1]),
        widthMeters,
        wallHeightMeters: wall.heightMeters,
        wallThicknessMeters: wall.thicknessMeters,
        material: wall.material,
        ...(wall.baseMeters ? { baseMeters: wall.baseMeters } : {}),
        ...(kind === "yagura" ? {} : { light: true })
      };
    })
  };
}

/** The motte's summit radius as a share of its foot's (the style builder's summit palisade). */
export const MOTTE_SUMMIT_SHARE = 0.52;

/** The bridge's deck width, from the bailey up to the motte's summit. */
export const MOTTE_BRIDGE_METERS = 2.4;

/** The motte's bridge (the style's timber ramp): from its foot in the bailey to the summit's edge. */
export function motteBridge(plan: FortressPlan): { from: Point; to: Point } | undefined {
  const ramp = plan.defensiveGates.find(g => g.kind === "timber_ramp")?.approachPoints,
    mound = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon;
  if (!ramp || ramp.length < 2 || !mound) return undefined;
  const [from, centre] = ramp,
    radius = Math.max(...mound.map(p => Math.hypot(p[0] - centre[0], p[1] - centre[1]))) * MOTTE_SUMMIT_SHARE,
    d = Math.hypot(from[0] - centre[0], from[1] - centre[1]);
  if (d <= radius) return undefined;
  return {
    from,
    to: [centre[0] + ((from[0] - centre[0]) / d) * radius, centre[1] + ((from[1] - centre[1]) / d) * radius]
  };
}

const POSTERN_DOOR_WIDTH_METERS = 1.6;

export interface CastleAssemblyOptions {
  id: string;
  /** Where the castle's postern opens on the town wall's line. */
  posternPoint?: Point;
  /** Plan point to the kit's ground plane. */
  toGround: (p: Point) => KitPoint;
  /** The castle's own curtain where it is not the whole ring (a castle on the town wall: its town side alone). */
  curtainLine?: Point[];
  /** The motte's height when the mound is drawn as a solid; absent where the ground is raised for it. */
  motteHeightMeters?: number;
  /** The castle's precinct: its outworks keep within it, clear of the town's houses beyond. */
  precinct?: Point[];
  /** A point the castle's road runs towards from its gate: the gate's outwork lies along it. */
  approachTowards?: Point;
  /** Straight length of the castle's approach from the gate before it turns: the outwork ends within it. */
  approachStraightMeters?: number;
  /** The castle's approach road from the gate outward: a style outwork keeps off its course beyond the outer passage
   * (a road winding back past the gate, fort approach consistency B3, B5). */
  approachLine?: Point[];
  /** Ground the motte's summit stands above the castle's ground (its keep stands on it). */
  motteSummitMeters?: number;
  /**
   * Points on the castle's outer curtain where the town wall meets it. No tower stands there: the curtain's parapet is
   * left out over the town wall's width (`walkOpenings`), so the town wall's walk runs onto the castle's.
   */
  /** Points on the castle's outer curtain where the town wall meets it. */
  wallJunctions?: Point[];
  /** The town wall's thickness at `wallJunctions` (default `TOWN_WALL_METERS`). */
  townWallWidthMeters?: number;
  /** Elevation rise of an elevated inner ward above the outer ward floor (Phase F2). */
  innerWardRiseMeters?: number;
  /** Connecting stone ramp or flight of steps from the outer ward floor up to the inner gate (Phase F2, `FortInnerRamp`):
   * up from `from` to `to`, then level to `gate` where it runs along the inner curtain to a landing. */
  innerRamp?: { from: Point; to: Point; gate?: Point; kind?: "ramp" | "stair"; widthMeters: number };
  /** Foundation skirt depth under each stretch of the outer curtain, `a` to `b`, and so under its gate (Phase F3). */
  wallSkirtMeters?: (a: Point, b: Point) => number | undefined;
  /** Foundation skirt depth per outer tower position (Phase F3). */
  towerSkirtMeters?: (point: Point) => number | undefined;
  /** Planned gate approach structures: viaduct, drawbridge, and outer barbican (Phase F3). */
  approachPlan?: FortApproachPlan;
  /** The plan's bridge stands as one of the document's own (`FORT_GATE_BRIDGE_ID`): only its drawbridge is a part. */
  spanBuilt?: boolean;
  /** Absolute ground elevation of the assembly's base (Phase F3). */
  baseMeters?: number;
  /** Planned interior military facilities for forts (Phase F4). */
  fortFacilities?: FortFacilityLayoutResult;
  /** The walled court inside a Japanese castle's gate (`layGateCourt`). */
  gateCourt?: CastleGateCourt;
  /**
   * A stepped castle's tiers (docs/plan/ce-meshless-fort-stepped-castle.md §6.3, §7): the floor's level over the base
   * at a plan point, and each pair of touching tiers' meeting, where a breastwork runs along the upper tier's edge and a
   * flight of steps climbs to it from the lower.
   */
  tiers?: {
    levelAt: (p: Point) => number;
    /** On natural ground (`castle.footing`) the wall steps down the slope: a tower's own level, the inner curtain's,
     * and what stands under a bastion; no tower is added where the wall steps. */
    footing?: {
      towerLevelAt: (p: Point) => number;
      innerLevelAt?: (p: Point) => number;
      bastion: (outline: Point[]) => { baseMeters: number; skirtMeters: number };
    };
    /** `castleTierWorks`, its levels over the base. */
    works: CastleTierWorks;
  };
}
/** A tower where the curtain steps from one tier to the next, unless one stands this near. */
const TIER_TOWER_CLEARANCE_METERS = 6;

/**
 * The kit's input for a castle plan (castle overhaul C5, §7.2): the plan's curtain, towers, bastions, buildings, gate
 * and outworks as the kit's parts, each sized from the plan.
 */
export function castleAssemblyInput(
  plan: FortressPlan,
  ring: Point[],
  gatePoint: Point,
  options: CastleAssemblyOptions
): CastleKitInput {
  const g = options.toGround,
    // A motte-and-bailey is a timber castle; every later style is a stone one, whatever the town's own wall is built
    // of (a town of 1,000 behind a palisade still has a stone castle with stone towers).
    timber = plan.style === "motte-bailey",
    material = timber ? ("timber" as const) : ("stone" as const),
    thickness = timber ? 0.5 : (plan.wallWidthMeters ?? 4.2) * 0.7,
    inside = g(polygonCentroid(ring)),
    inner = plan.ramparts.find(r => r.kind === "inner_wall")?.polygon,
    // A concentric castle with room for one curtain alone builds that one to a single curtain's height.
    curtainHeight =
      plan.style === "concentric" && !inner
        ? CURTAIN_HEIGHT_METERS
        : (CURTAIN_HEIGHT[plan.style] ?? CURTAIN_HEIGHT_METERS),
    motte = plan.ramparts.find(r => r.kind === "motte_slope")?.polygon,
    motteCentre = motte && polygonCentroid(motte),
    motteRadius =
      motte && motteCentre ? Math.max(...motte.map(p => Math.hypot(p[0] - motteCentre[0], p[1] - motteCentre[1]))) : 0,
    summit = options.motteSummitMeters ?? options.motteHeightMeters ?? 0,
    onMotte = (p: Point) =>
      !!motteCentre && Math.hypot(p[0] - motteCentre[0], p[1] - motteCentre[1]) < motteRadius * 0.6;
  const shiro = plan.style === "japanese-shiro",
    innerWallRise = shiro ? HONMARU_WALL_RISE_METERS : INNER_WALL_RISE_METERS;
  const innerRise = options.innerWardRiseMeters ?? 0;
  const inInner = (p: Point) =>
    !!inner && (pointInPolygon(p, inner) || inner.some(v => Math.hypot(v[0] - p[0], v[1] - p[1]) < 1.5));
  const line = options.curtainLine ?? (options.tiers ? splitAtTiers(ring, options.tiers.levelAt) : ring);
  const base = options.baseMeters ?? 0;
  // Each stretch's skirt reaches as deep as its own foot falls (design doc 1 §4.3).
  const stretchSkirt = (i: number) => options.wallSkirtMeters?.(line[i], line[(i + 1) % line.length]) ?? 0,
    stretchSkirts = options.wallSkirtMeters
      ? Array.from({ length: options.curtainLine ? line.length - 1 : line.length }, (_, i) => stretchSkirt(i))
      : [],
    deepestSkirt = stretchSkirts.length ? Math.max(...stretchSkirts) : 0;
  const levelAt = options.tiers?.levelAt,
    curtainRuns = levelAt && !options.curtainLine ? tierRuns(line, levelAt) : undefined;
  const footing = options.tiers?.footing,
    steppedWalls = (
      course: readonly Point[],
      runs: { edges: number[]; level: number }[],
      skirtOf: (i: number) => number,
      heightMeters: number
    ): CastleKitInput["walls"] =>
      runs.map(run => {
        const skirts = run.edges.map(skirtOf),
          deepest = Math.max(0, ...skirts);
        return {
          line: [...run.edges.map(i => course[i]), course[(run.edges.at(-1)! + 1) % course.length]].map(g),
          closed: false,
          thicknessMeters: thickness,
          heightMeters,
          material,
          ...(run.level ? { baseMeters: run.level } : {}),
          ...(deepest > 0 ? { skirtMeters: deepest, segmentSkirtMeters: skirts } : {})
        };
      });
  const walls: CastleKitInput["walls"] =
    curtainRuns && curtainRuns.length > 1
      ? // A stepped castle's curtain stands on each tier's floor in turn (段違いの城壁, §6.3).
        steppedWalls(line, curtainRuns, i => stretchSkirts[i] ?? 0, curtainHeight)
      : [
          {
            line: line.map(g),
            closed: !options.curtainLine,
            thicknessMeters: thickness,
            heightMeters: curtainHeight,
            material,
            ...(curtainRuns?.[0]?.level ? { baseMeters: curtainRuns[0].level } : {}),
            ...(deepestSkirt > 0 ? { skirtMeters: deepestSkirt, segmentSkirtMeters: stretchSkirts } : {})
          }
        ];
  if (inner && footing?.innerLevelAt) {
    const course = splitAtTiers(inner, footing.innerLevelAt),
      runs = tierRuns(course, footing.innerLevelAt),
      skirtOf = (i: number) => options.wallSkirtMeters?.(course[i], course[(i + 1) % course.length]) ?? 0;
    walls.push(...steppedWalls(course, runs, skirtOf, curtainHeight + innerWallRise));
  } else if (inner)
    walls.push({
      line: inner.map(g),
      closed: true,
      thicknessMeters: thickness,
      heightMeters: innerRise > 0 ? curtainHeight + 2 : curtainHeight + innerWallRise,
      material,
      ...(innerRise > 0 ? { baseMeters: innerRise } : {})
    });
  const towers: KitTower[] = [],
    bastions: CastleKitInput["bastions"] = [];
  for (const t of plan.towers) {
    if (t.kind === "star_bastion" && t.polygon) {
      bastions.push({
        outline: t.polygon.map(g),
        heightMeters: BASTION_HEIGHT_METERS,
        ...footing?.bastion(t.polygon)
      });
      continue;
    }
    const kind: KitTower["kind"] =
      t.kind === "wood_watchtower"
        ? "watch"
        : t.kind === "gun_tower"
          ? "gun"
          : t.kind === "drum_tower"
            ? "drum"
            : "square";
    const onInnerTower = innerRise > 0 && inInner(t.point);
    const up =
      (onInnerTower ? innerRise : kind === "watch" && onMotte(t.point) ? summit : 0) +
      ((footing?.towerLevelAt ?? levelAt)?.(t.point) ?? 0);
    const skirt = onInnerTower ? undefined : options.towerSkirtMeters?.(t.point);
    towers.push({
      kind,
      at: g(t.point),
      radiusMeters: t.radius ?? 3.5,
      heightMeters:
        TOWER_HEIGHT[kind] +
        (onInnerTower ? 1 : inner && kind === "drum" && inner.some(p => p === t.point) ? INNER_WALL_RISE_METERS : 0),
      ...(up ? { baseMeters: up } : {}),
      ...(skirt && skirt > 0 ? { skirtMeters: skirt } : {})
    });
  }
  // A stepped castle: a tower where the curtain steps from one tier to the next, standing on the upper (§6.3); a
  // breastwork along each upper tier's edge within the curtain, open where the steps from the lower come up (§7).
  if (curtainRuns && curtainRuns.length > 1 && !timber && !footing)
    for (const [k, run] of curtainRuns.entries()) {
      const next = curtainRuns[(k + 1) % curtainRuns.length],
        at = line[next.edges[0]],
        ground = g(at);
      if (towers.some(t => Math.hypot(t.at[0] - ground[0], t.at[1] - ground[1]) < TIER_TOWER_CLEARANCE_METERS))
        continue;
      // It rises from the lower tier past the upper's wall: the step is its own height, not a plinth under it.
      const foot = Math.min(run.level, next.level),
        step = Math.abs(run.level - next.level),
        skirt = options.towerSkirtMeters?.(at) ?? 0;
      towers.push({
        kind: "square",
        at: ground,
        radiusMeters: 3.5,
        heightMeters: TOWER_HEIGHT.square + step,
        ...(foot ? { baseMeters: foot } : {}),
        ...(skirt > 0 ? { skirtMeters: skirt } : {})
      });
    }
  for (const work of options.tiers?.works.breastworks ?? [])
    walls.push({
      line: work.line.map(g),
      closed: false,
      thicknessMeters: TIER_BREASTWORK.thicknessMeters,
      heightMeters: TIER_BREASTWORK.heightMeters,
      material,
      ...(work.levelMeters ? { baseMeters: work.levelMeters } : {})
    });
  const tierStairs = options.tiers?.works.stairs ?? [];
  // Where the town wall meets the castle's outer curtain, its walk runs onto the curtain's: the curtain's parapet is
  // left out over the town wall's width, with no tower between them. A junction at a tower meets the tower instead.
  if (!timber && plan.style !== "bastion-citadel" && options.wallJunctions?.length) {
    const width = (options.townWallWidthMeters ?? TOWN_WALL_METERS) + 1,
      openings = options.wallJunctions
        .map(g)
        .filter(at => !towers.some(t => Math.hypot(t.at[0] - at[0], t.at[1] - at[1]) < t.radiusMeters + width / 2))
        .map(at => ({ at, widthMeters: width }));
    if (openings.length) walls[0] = { ...walls[0], walkOpenings: openings };
  }
  const buildings: KitBuilding[] = options.fortFacilities
    ? options.fortFacilities.facilities.map(f => {
        const outline = f.footprint.map(g);
        const spec = FORT_FACILITY_CATALOG[f.fortFacilityId];
        if (plan.style === "motte-bailey" && f.fortFacilityId === "fort.keep-tower.small" && onMotte(f.center)) {
          return {
            kind: "timber-keep",
            outline,
            heightMeters: MOTTE_KEEP_HEIGHT_METERS,
            roof: "timber-deck",
            ...(summit ? { baseMeters: summit } : {}),
            fortFacilityId: f.fortFacilityId,
            skirtMeters: f.foundationSkirtMeters
          };
        }
        const kind: KitBuilding["kind"] =
          f.fortFacilityId === "fort.officers-hall"
            ? "hall"
            : f.fortFacilityId === "fort.chapel"
              ? "chapel"
              : f.fortFacilityId.startsWith("fort.keep-tower.")
                ? "keep"
                : spec.legacyKind === "barracks"
                  ? "barracks"
                  : "service";
        const roof: KitBuilding["roof"] =
          f.roof === "chapel"
            ? "gable"
            : f.roof === "well"
              ? "well"
              : f.roof === "lean-to"
                ? "lean-to"
                : f.roof === "battlements"
                  ? "battlements"
                  : "gable";
        return {
          kind,
          outline,
          heightMeters: f.heightMeters,
          roof,
          ...(roof === "lean-to" && f.highSide ? { highSide: g(f.highSide) } : {}),
          ...(f.elevationMeters !== 0 ? { baseMeters: f.elevationMeters } : {}),
          fortFacilityId: f.fortFacilityId,
          ...(shiro && SHIRO_FACILITY_PARTS[f.fortFacilityId]
            ? { modelPart: SHIRO_FACILITY_PARTS[f.fortFacilityId] }
            : {}),
          skirtMeters: f.foundationSkirtMeters,
          bodyColor: f.bodyColor,
          roofColor: f.roofColor
        };
      })
    : plan.buildings.map(b => {
        const outline = b.polygon.map(g),
          height = BUILDING_HEIGHT[b.kind] ?? 9,
          range = b.id.startsWith("curtain-range-"),
          onInnerWard = innerRise > 0 && inInner(polygonCentroid(b.polygon)),
          modelPart = STYLE_PARTS[plan.style]?.[range ? "range" : b.kind],
          baseObj = { ...(onInnerWard ? { baseMeters: innerRise } : {}), ...(modelPart ? { modelPart } : {}) };
        if (b.kind === "main_keep" && plan.style === "motte-bailey")
          return {
            kind: "timber-keep",
            outline,
            heightMeters: MOTTE_KEEP_HEIGHT_METERS,
            roof: "timber-deck",
            ...baseObj,
            ...(onMotte(polygonCentroid(b.polygon)) && summit ? { baseMeters: summit } : {})
          };
        if (b.kind === "main_keep" || b.kind === "small_keep")
          return { kind: "keep", outline, heightMeters: height, roof: "battlements", ...baseObj };
        if (range) {
          const targetRing = onInnerWard && inner ? inner : ring;
          // Its roof rises to the curtain behind it: the ring point nearest its middle.
          const c = polygonCentroid(b.polygon),
            nearest = targetRing.reduce(
              (best, a, i) => {
                const p = nearestOnSegment(c, a, targetRing[(i + 1) % targetRing.length]);
                const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
                return d < best.d ? { p, d } : best;
              },
              { p: targetRing[0], d: Infinity }
            ).p;
          return {
            kind: b.kind === "barracks" ? "barracks" : "service",
            outline,
            heightMeters: height,
            roof: "lean-to",
            highSide: g(nearest),
            ...baseObj
          };
        }
        return {
          kind:
            b.kind === "great_hall"
              ? "hall"
              : b.kind === "chapel"
                ? "chapel"
                : b.kind === "palace_wing"
                  ? "residence"
                  : b.kind === "barracks"
                    ? "barracks"
                    : "service",
          outline,
          heightMeters: height,
          roof: "gable",
          ...baseObj
        };
      });
  // The gate on the curtain's nearest side.
  const gateIndex = line.reduce(
      (best, a, i) => {
        if (!options.curtainLine || i < line.length - 1) {
          const p = nearestOnSegment(gatePoint, a, line[(i + 1) % line.length]),
            d = Math.hypot(p[0] - gatePoint[0], p[1] - gatePoint[1]);
          if (d < best.d) return { i, d };
        }
        return best;
      },
      { i: 0, d: Infinity }
    ).i,
    ga = g(line[gateIndex]),
    gb = g(line[(gateIndex + 1) % line.length]);
  const gates: CastleKitInput["gates"] = [
    {
      at: g(gatePoint),
      wallAngle: Math.atan2(gb[1] - ga[1], gb[0] - ga[0]),
      widthMeters: GATE_WIDTH_METERS,
      wallHeightMeters: curtainHeight,
      wallThicknessMeters: thickness,
      material,
      ...(levelAt?.(gatePoint) ? { baseMeters: levelAt(gatePoint) } : {}),
      ...(stretchSkirts[gateIndex] > 0 ? { skirtMeters: stretchSkirts[gateIndex] } : {})
    }
  ];
  // The postern of a castle on the town wall, on its field side.
  const postern = options.posternPoint;
  if (postern) {
    const near = line
        .map((a, i) => {
          const b = line[(i + 1) % line.length],
            at = nearestOnSegment(postern, a, b);
          return { i, at, d: distance(at, postern) };
        })
        .sort((p, q) => p.d - q.d)[0],
      a = g(line[near.i]),
      b = g(line[(near.i + 1) % line.length]);
    gates.push({
      at: g(near.at),
      wallAngle: Math.atan2(b[1] - a[1], b[0] - a[0]),
      widthMeters: POSTERN_DOOR_WIDTH_METERS,
      postern: true,
      wallHeightMeters: curtainHeight,
      wallThicknessMeters: thickness,
      material,
      ...(levelAt?.(near.at) ? { baseMeters: levelAt(near.at) } : {})
    });
  }
  // The inner ward's own gate (a concentric castle, `castleCourt`'s `innerWardGate`), on its side facing the outer gate.
  const wardGate = plan.defensiveGates.find(d => d.kind === "simple_gate" && d.innerGate)?.innerGate;
  if (inner && wardGate) {
    const side = inner
        .map((a, i) => ({ a, b: inner[(i + 1) % inner.length] }))
        .sort((p, q) => {
          const dp = Math.hypot(
              ...(nearestOnSegment(wardGate, p.a, p.b).map((v, k) => v - wardGate[k]) as [number, number])
            ),
            dq = Math.hypot(
              ...(nearestOnSegment(wardGate, q.a, q.b).map((v, k) => v - wardGate[k]) as [number, number])
            );
          return dp - dq;
        })[0],
      a = g(side.a),
      b = g(side.b);
    gates.push({
      at: g(wardGate),
      wallAngle: Math.atan2(b[1] - a[1], b[0] - a[0]),
      widthMeters: GATE_WIDTH_METERS,
      wallHeightMeters: innerRise > 0 ? curtainHeight + 2 : curtainHeight + innerWallRise,
      wallThicknessMeters: thickness,
      material,
      ...(innerRise > 0
        ? { baseMeters: innerRise }
        : footing?.innerLevelAt
          ? { baseMeters: footing.innerLevelAt(wardGate), skirtMeters: GATE_FOOTING_SKIRT_METERS }
          : {})
    });
  }
  const court = options.gateCourt,
    gateCourt =
      court && gates[0]
        ? kitGateCourt(court, g, {
            heightMeters: curtainHeight,
            thicknessMeters: thickness,
            material,
            ...(gates[0].baseMeters ? { baseMeters: gates[0].baseMeters } : {}),
            ...(options.wallSkirtMeters ? { skirtMeters: GATE_COURT_SKIRT_METERS } : {})
          })
        : undefined;
  // The works before the gate, as the 2D view draws them too (fort approach consistency §9).
  const gateWorks = resolveFortGateWorks(plan, ring, gatePoint, options);
  const outworks: KitOutwork[] = gateWorks.outworks.map(o => ({
    kind: o.kind,
    outline: o.outline.map(g),
    passages: o.passages.map(g),
    widthMeters: o.widthMeters,
    ...(o.baseMeters !== undefined ? { baseMeters: o.baseMeters - base } : {}),
    ...(o.skirtMeters !== undefined ? { skirtMeters: o.skirtMeters } : {})
  }));

  // The motte's flying bridge, outer-to-inner ward ramp (Phase F2), and fort approach viaduct/drawbridge (Phase F3).
  const bridge = motteBridge(plan),
    bridges: KitBridge[] = [
      ...(bridge
        ? [
            {
              from: g(bridge.from),
              fromMeters: 0,
              to: g(bridge.to),
              toMeters: summit,
              widthMeters: MOTTE_BRIDGE_METERS
            }
          ]
        : []),
      ...(options.innerRamp && innerRise > 0
        ? [
            {
              ...(options.innerRamp.kind === "stair" ? { kind: "stair" as const } : {}),
              from: g(options.innerRamp.from),
              fromMeters: 0,
              to: g(options.innerRamp.to),
              toMeters: innerRise,
              widthMeters: options.innerRamp.widthMeters,
              material
            },
            ...(options.innerRamp.gate && distance(options.innerRamp.to, options.innerRamp.gate) > 0.5
              ? [
                  {
                    from: g(options.innerRamp.to),
                    fromMeters: innerRise,
                    to: g(options.innerRamp.gate),
                    toMeters: innerRise,
                    widthMeters: options.innerRamp.widthMeters,
                    material
                  }
                ]
              : [])
          ]
        : []),
      ...tierStairs.map(stair => ({
        kind: "stair" as const,
        from: g(stair.from),
        fromMeters: stair.fromMeters,
        to: g(stair.to),
        toMeters: stair.toMeters,
        widthMeters: TIER_STAIR.widthMeters,
        material
      })),
      ...gateWorks.bridges.map(span => ({
        kind: span.kind,
        from: g(span.from),
        fromMeters: span.fromMeters - base,
        to: g(span.to),
        toMeters: span.toMeters - base,
        widthMeters: span.widthMeters,
        material: span.material,
        pierFloorMeters: span.pierFloorMeters - base
      }))
    ];
  return {
    id: options.id,
    ...(shiro ? { works: "shiro" as const } : {}),
    ...(gateCourt ? { gateCourt } : {}),
    inside,
    walls,
    towers,
    bastions,
    buildings,
    gates,
    outworks,
    ...(bridges.length ? { bridges } : {}),
    ...(motte && motteCentre && options.motteHeightMeters
      ? {
          motte: {
            center: g(motteCentre),
            baseRadiusMeters: motteRadius,
            summitRadiusMeters: motteRadius * 0.52,
            heightMeters: options.motteHeightMeters
          }
        }
      : {})
  };
}

/**
 * `ring` with a point wherever it passes from one tier's floor to another's (stepped castle §6.3): each stretch of the
 * curtain then stands on one floor, and the kit steps it there (`tierRuns`). Only the kit's line: the document's curtain keeps its own points.
 */
function splitAtTiers(ring: readonly Point[], levelAt: (p: Point) => number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.ceil(distance(a, b) / 0.5)),
      at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    out.push(a);
    let last = levelAt(a),
      lastT = 0;
    for (let k = 1; k <= n; k++) {
      const t = k / n,
        level = levelAt(at(t));
      if (level !== last) {
        // Where the floor under it changes, to a centimetre.
        let lo = lastT,
          hi = t;
        while ((hi - lo) * distance(a, b) > 0.01) {
          const mid = (lo + hi) / 2;
          if (levelAt(at(mid)) === last) lo = mid;
          else hi = mid;
        }
        const cut = at((lo + hi) / 2);
        if (distance(cut, a) > 0.05 && distance(cut, b) > 0.05) out.push(cut);
        last = level;
      }
      lastT = t;
    }
  }
  return out;
}

/**
 * The closed curtain `line` cut where the tier under it changes (stepped castle §6.3): runs of its edges, each by the
 * level under its middle, the first starting where the level changes. One run where it stands on one tier.
 */
function tierRuns(line: readonly Point[], levelAt: (p: Point) => number): { edges: number[]; level: number }[] {
  const levels = line.map((a, i) => {
      const b = line[(i + 1) % line.length];
      return Math.round(levelAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) * 100) / 100;
    }),
    start = levels.findIndex((l, i) => l !== levels[(i + levels.length - 1) % levels.length]);
  if (start < 0) return [{ edges: line.map((_, i) => i), level: levels[0] ?? 0 }];
  const runs: { edges: number[]; level: number }[] = [];
  for (let k = 0; k < line.length; k++) {
    const i = (start + k) % line.length,
      last = runs.at(-1);
    if (last && last.level === levels[i]) last.edges.push(i);
    else runs.push({ edges: [i], level: levels[i] });
  }
  return runs;
}

/** An outwork before the castle's gate, in plan coordinates: its inner passage first, then the outer. */
export interface FortGateOutwork {
  kind: "barbican" | "ravelin";
  /** `plan`: the gate approach's outer barbican; `style`: the castle style's barbican or ravelin. */
  source: "plan" | "style";
  outline: Point[];
  passages: Point[];
  widthMeters: number;
  /** Its foot in absolute metres, where the approach plan sets it; absent: the castle's court. */
  baseMeters?: number;
  skirtMeters?: number;
}

/** A span of the gate approach's bridge, in plan coordinates and absolute metres: outer end first. */
export interface FortGateBridge {
  kind: "viaduct" | "stone-arch" | "drawbridge";
  from: Point;
  fromMeters: number;
  to: Point;
  toMeters: number;
  widthMeters: number;
  material: "stone" | "timber";
  pierFloorMeters: number;
}

export interface FortGateWorks {
  outworks: FortGateOutwork[];
  bridges: FortGateBridge[];
}

/**
 * The works before a castle's gate (docs/plan/ce-meshless-fort-approach-consistency.md §9): the gate approach's bridge
 * and outer barbican where its plan lays them, else the style's barbican or ravelin as a forecourt walled round from the
 * gate out along the road. The 3D kit (`castleAssemblyInput`) and the 2D view draw these and nothing else, so the two
 * views show the same works.
 */
export function resolveFortGateWorks(
  plan: FortressPlan,
  ring: Point[],
  gatePoint: Point,
  options: Pick<
    CastleAssemblyOptions,
    "approachTowards" | "approachStraightMeters" | "precinct" | "approachPlan" | "approachLine" | "spanBuilt"
  >
): FortGateWorks {
  const approach = options.approachPlan;
  const along = options.approachTowards
      ? unitTo(gatePoint, options.approachTowards)
      : unitTo(polygonCentroid(ring), gatePoint),
    across: Point = [-along[1], along[0]];
  // The approach road beyond `depth` from the gate (its course after the outer passage) keeps its strip off the outwork.
  const line = options.approachLine ?? [];
  const clearOfRoadBeyond = (outline: Point[], depth: number) => {
    let walked = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i];
      walked += distance(a, b);
      if (walked <= depth + GATE_WIDTH_METERS) continue;
      if (pointInPolygon(b, outline)) return false;
      for (let k = 0; k < outline.length; k++)
        if (
          distance(nearestOnSegment(b, outline[k], outline[(k + 1) % outline.length]), b) <
          GATE_WIDTH_METERS / 2 + 0.5
        )
          return false;
    }
    return true;
  };
  // The approach's own works take the gate: the style's barbican is not raised before them as well.
  const suppressStyleBarbican = !!approach && (!!approach.viaduct || !!approach.outerBarbican);
  const outworks: FortGateOutwork[] = suppressStyleBarbican
    ? []
    : plan.defensiveGates.flatMap(d => {
        if (!d.polygon || d.kind !== "barbican") return [];
        const reach = Math.max(
            ...d.polygon.map(p => (p[0] - gatePoint[0]) * along[0] + (p[1] - gatePoint[1]) * along[1])
          ),
          half = Math.max(
            ...d.polygon.map(p => Math.abs((p[0] - gatePoint[0]) * across[0] + (p[1] - gatePoint[1]) * across[1]))
          ),
          at = (s: number, t: number): Point => [
            gatePoint[0] + along[0] * s + across[0] * t,
            gatePoint[1] + along[1] * s + across[1] * t
          ];
        // Within the precinct, half a metre in: the forecourt stands on the castle's own ground, not over the town's.
        // Also stop short of where the approach turns so the road exits cleanly through the outer passage.
        let depth =
          options.approachStraightMeters !== undefined ? Math.min(reach, options.approachStraightMeters - 0.5) : reach;
        const fits = (s: number) =>
          (!options.precinct ||
            [at(s, half), at(s, -half), at(0, half), at(0, -half)].every(q => insideBy(q, options.precinct!, 0.5))) &&
          clearOfRoadBeyond([at(0, half), at(s, half), at(s, -half), at(0, -half)], s);
        while (depth >= 3 && !fits(depth)) depth -= 0.5;
        if (depth < 3 || half < 2 || !fits(depth)) return [];
        return [
          {
            kind: plan.style === "bastion-citadel" ? ("ravelin" as const) : ("barbican" as const),
            source: "style" as const,
            outline: [at(0, half), at(depth, half), at(depth, -half), at(0, -half)],
            passages: [gatePoint, at(depth, 0)],
            widthMeters: GATE_WIDTH_METERS
          }
        ];
      });
  if (approach?.outerBarbican) {
    const ob = approach.outerBarbican;
    outworks.push({
      kind: "barbican",
      source: "plan",
      outline: ob.outline,
      passages: ob.passages,
      widthMeters: ob.widthMeters,
      baseMeters: ob.baseMeters,
      skirtMeters: ob.skirtMeters
    });
  }
  const viaduct = approach?.viaduct,
    bridges: FortGateBridge[] = viaduct
      ? [
          ...(options.spanBuilt
            ? []
            : [
                {
                  kind: viaduct.kind,
                  from: viaduct.stoneFrom,
                  fromMeters: viaduct.fromMeters,
                  to: viaduct.stoneTo,
                  toMeters: viaduct.toMeters,
                  widthMeters: viaduct.widthMeters,
                  material: "stone" as const,
                  pierFloorMeters: viaduct.pierFloorMeters
                }
              ]),
          ...(viaduct.drawbridgeFrom && viaduct.drawbridgeTo
            ? [
                {
                  kind: "drawbridge" as const,
                  from: viaduct.drawbridgeFrom,
                  fromMeters: viaduct.toMeters,
                  to: viaduct.drawbridgeTo,
                  toMeters: viaduct.toMeters,
                  widthMeters: viaduct.widthMeters,
                  material: "timber" as const,
                  pierFloorMeters: viaduct.pierFloorMeters
                }
              ]
            : [])
        ]
      : [];
  return { outworks, bridges };
}

/** Whether `p` lies inside `ring` and at least `margin` from its edge. */
function insideBy(p: Point, ring: Point[], margin: number): boolean {
  if (!pointInPolygon(p, ring)) return false;
  return ring.every((a, i) => {
    const q = nearestOnSegment(p, a, ring[(i + 1) % ring.length]);
    return Math.hypot(q[0] - p[0], q[1] - p[1]) >= margin;
  });
}

function unitTo(from: Point, to: Point): Point {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [(to[0] - from[0]) / d, (to[1] - from[1]) / d];
}

function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    d = dx * dx + dy * dy,
    t = d ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d)) : 0;
  return [a[0] + dx * t, a[1] + dy * t];
}
