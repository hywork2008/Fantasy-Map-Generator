import { townWallMaterial } from "@/buildings/materials/townWallEstimate";
import { resolveEffectiveLayout } from "@/city-editor/generators/generation/settings";
import { bastionEra, resolveWallShape, unitWallShape } from "@/city-editor/generators/generation/skeleton/wallShapes";
import { polygonArea } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { DEFAULT_INNER_WALLED_AREA_SHARE } from "@/city-editor/generators/settlementExtent";
import { portTargets } from "@/city-editor/generators/site/siteConfig";
import { compoundCoreTarget } from "@/city-editor/generators/vector/compound/support";
import { WALL_TOWER_SPACING_RANGE, wallTowerSpacingMeters } from "@/city-editor/generators/wallTowerSpacing";
import type { GenerationSettings, WallShape } from "@/city-editor/types/generation";
import { isFortTerrainSetting } from "@/city-editor/types/generationSettings";
import type { HistoricalPeriod, Point } from "@/city-editor/types/primitives";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import { unitBastionedTownArea } from "./bastions";
import {
  CASTLE_PLACEMENT_MODES,
  CASTLE_SITE_TERRAINS,
  FORT_APPROACH_MODES,
  MAX_CASTLE_RISE_METERS,
  RESOLVED_CASTLE_PLACEMENT_MODES,
  RESOLVED_FORT_APPROACH_MODES,
  vectorCastleChoice,
  vectorFeature
} from "./castleChoice";
import {
  COMPOUND_SETTLEMENT_GROUPS,
  isFortSettlement,
  isResolvedSettlementGroup,
  isRoadsideVillagePlan,
  resolveVectorSettlementGroup,
  usesCompoundEngine,
  vectorSettlementWallLess
} from "./settlementGroup";

export const VECTOR_WALL_SHAPES: readonly WallShape[] = ["organic", "round", "oval", "square", "polygon", "bastioned"];
export const isVectorWallShape = (wall: string): wall is WallShape =>
  (VECTOR_WALL_SHAPES as readonly string[]).includes(wall);
/** Wall thickness of the mesh editor's wall styles (`edgeGroupStyle`). */
export const VECTOR_WALL_WIDTH_METERS = { stone: 4.5, wood: 2.4 } as const;
export const VECTOR_WALL_SIDES = { min: 3, max: 12 } as const;
/** Bastions a grown bastioned town may take: its fronts stay one gun range long however large the town. */
export const VECTOR_BASTION_COUNT_MAX = 48;
/** Longest front (salient to salient) of a bastioned wall: neighbouring bastions cover each other within a gun's
 * range. Palmanova was laid out from the 350 m effective range of its guns; Vauban's exterior side was 180 toises
 * (351 m). */
export const VECTOR_BASTION_FRONT_METERS = 350;
/** Least share of the town a single wall holds (`wallShare`), as the old-town wall's least share. */
export const MIN_VECTOR_WALL_SHARE = 0.1;

/**
 * The town wall the mesh editor's settings ask for (P4a). The skeleton-first shape families (`unitWallShape`) are
 * cell-free, so meshless draws the same outlines. `auto` resolves on the seed as the skeleton does: `bastioned`
 * only from the age of exploration. Material follows `resolveWallMaterial`: the choice, else stone from 1,500
 * people. Without town walls the city has none.
 */
export function vectorWallChoice(
  settings: Pick<
    GenerationSettings,
    | "config"
    | "wallShape"
    | "wallSides"
    | "wallTowerSpacingMeters"
    | "population"
    | "descriptor"
    | "townWallRings"
    | "innerWallState"
    | "walledAreaShare"
    | "townWallBuildOrder"
    | "townFortification"
    | "moats"
    | "layout"
    | "castle"
    | "plotFabric"
    | "settlementGroup"
    | "fortTerrain"
    | "mode"
  >,
  seed: string,
  period: HistoricalPeriod,
  /** The mesh editor's map extent: `auto` draws a concentric plan only on small maps (700 m or less). */
  extentMeters = 1200
): Pick<
  VectorGenerationSettings,
  | "wall"
  | "wallSides"
  | "wallMaterial"
  | "wallTowerSpacingMeters"
  | "innerWall"
  | "townMoat"
  | "layout"
  | "castle"
  | "port"
  | "wallCoast"
  | "settlement"
  | "settlementGroup"
  | "fortTerrain"
  | "wallShare"
> {
  const resolved = resolveEffectiveLayout(settings.layout ?? settings.config.layout, extentMeters, seed),
    // A fort is its castle, whatever the citadel flag (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (c)).
    fort = !isRoadsideVillagePlan(settings) && isFortSettlement(settings),
    castle = vectorCastleChoice(settings, fort),
    layout = {
      ...(resolved !== "organic" ? { layout: resolved } : {}),
      ...(castle ? { castle } : {}),
      ...(vectorFeature(settings, "port") ? { port: true } : {})
    };
  // A fort is its castle (castle overhaul §6): no town wall, the castle beside the meeting of its roads, sized for
  // the garrison its castle houses (burg-group plan §5.2.1 (b); fort-structure plan §6.1); the compound engine
  // generates it (G2).
  if (castle && fort) {
    const population = settings.population?.targetPopulation ?? settings.descriptor?.burg.population ?? 0;
    return {
      wall: "none",
      settlement: "fort",
      settlementGroup: "fort",
      castle: {
        ...castle,
        position: castle.position === "auto" ? "central" : castle.position,
        garrison: compoundCoreTarget("fort", population)
      },
      ...(settings.fortTerrain ? { fortTerrain: settings.fortTerrain } : {}),
      ...(vectorFeature(settings, "port") ? { port: true } : {})
    };
  }
  // A monastery (and the other compounds as they move to the compound engine) has its own enclosure and no castle or
  // town wall (docs/plan/ce-meshless-burg-group-generation.md §4.0): the compound engine lays it.
  const group = resolveVectorSettlementGroup(settings);
  if (group !== "fort" && usesCompoundEngine(group))
    return { wall: "none", settlementGroup: group, ...(vectorFeature(settings, "port") ? { port: true } : {}) };
  // A roadside village is unwalled whatever the wall settings say (ce-meshless-roadside-burgage-village.md §4.3), and
  // so is a group chosen without a town wall (docs/plan/ce-meshless-burg-group-generation.md §4.3 (2)).
  if (vectorSettlementWallLess(settings)) return { wall: "none", ...layout };
  // A bastioned town brings its own trace as input geometry (P4c); the skeleton keeps it.
  if (settings.townFortification?.kind === "bastioned")
    return { wall: "none", ...(vectorFeature(settings, "port") ? { port: true } : {}) };
  if (!vectorFeature(settings, "walls")) return { wall: "none", ...layout };
  const rng = makeRng(`${seed}:vector-wall:choice`),
    wall = resolveWallShape(settings.wallShape, rng, bastionEra(period)),
    sides = settings.wallSides ?? 5 + Math.floor(rng() * 4),
    choice = settings.config.wall?.material,
    population = settings.population?.targetPopulation ?? settings.descriptor?.burg.population;
  return {
    ...layout,
    wall,
    // A bastioned wall's count left to the generator follows the town's size (`vectorBastionCount`).
    ...(wall === "polygon" || (wall === "bastioned" && settings.wallSides !== undefined)
      ? { wallSides: Math.min(VECTOR_WALL_SIDES.max, Math.max(VECTOR_WALL_SIDES.min, Math.round(sides))) }
      : {}),
    wallMaterial:
      choice === "stone" || choice === "wood"
        ? choice
        : population === undefined
          ? "stone"
          : townWallMaterial(population),
    ...(settings.wallTowerSpacingMeters !== undefined
      ? { wallTowerSpacingMeters: wallTowerSpacingMeters(settings.wallTowerSpacingMeters) }
      : {}),
    ...(settings.moats?.town ? { townMoat: true } : {}),
    // The mesh editor's Wall coast: `auto` leaves a port's waterfront open and walls any other shore.
    ...(() => {
      const coast = settings.config.wall?.coast ?? "auto",
        // Only a coast port opens it: a river port alone has no quay on the sea.
        resolved =
          coast === "auto"
            ? vectorFeature(settings, "port") &&
              (settings.descriptor ? !!settings.descriptor.waterbody : portTargets(settings.config).coast)
              ? "open"
              : "seaWall"
            : coast;
      return resolved === "seaWall" ? {} : { wallCoast: resolved };
    })(),
    // A single wall the walled share asks to hold less than the whole town (P9h-3): as the mesh editor insets its
    // wall to the share (`splitUrbanCore`), the rest of the town stands outside it as residential outskirts. Only a
    // share the user chose: the mesh editor's default follows the map's width, which says nothing of the town
    // (ce-extramural-growth-without-economy.md §5.3). Circulade and Bram keep their wall at the settlement's edge.
    ...(settings.townWallRings !== "double" &&
    wall !== "bastioned" &&
    (!layout.layout || layout.layout === "classic") &&
    settings.walledAreaShare !== undefined &&
    Number.isFinite(settings.walledAreaShare) &&
    settings.walledAreaShare < 1
      ? { wallShare: Math.max(MIN_VECTOR_WALL_SHARE, settings.walledAreaShare) }
      : {}),
    // The mesh editor's old town takes the walled share, 45% by default (`innerWalledAreaShare`).
    // Circulade and Bram towns keep one wall, as in the mesh editor.
    ...(settings.townWallRings === "double" && (!layout.layout || layout.layout === "classic")
      ? {
          innerWall: {
            share: Math.max(0.1, Math.min(0.8, settings.walledAreaShare ?? DEFAULT_INNER_WALLED_AREA_SHARE)),
            state: settings.innerWallState === "razed" ? ("razed" as const) : ("standing" as const),
            ...(settings.townWallBuildOrder === "inner-first" ? { order: "inner-first" as const } : {})
          }
        }
      : {})
  };
}

/** Unit outline of a wall shape: counter-clockwise around the origin, farthest vertex at radius one. */
export function vectorUnitWallRing(seed: string, shape: WallShape, sides = 6, rotation = 0): Point[] {
  const ring = unitWallShape(shape, makeRng(`${seed}:vector-wall:ring`), sides),
    reach = Math.max(...ring.map(p => Math.hypot(p[0], p[1]))),
    cos = Math.cos(rotation),
    sin = Math.sin(rotation);
  return ring.map(([x, y]) => [(x * cos - y * sin) / reach, (x * sin + y * cos) / reach]);
}

/**
 * Bastions of a bastioned wall whose salients stand `salientRadiusMeters` from its centre. A bastion is a gun
 * platform that covers its neighbours: a larger town takes more bastions, not larger ones, so every front stays
 * within `VECTOR_BASTION_FRONT_METERS`. A small town keeps a count drawn on the seed (five to eight); a count the
 * user chose is kept as it is.
 */
export function vectorBastionCount(seed: string, salientRadiusMeters: number, chosen?: number): number {
  if (chosen !== undefined) return chosen;
  const base = 5 + Math.floor(makeRng(`${seed}:vector-wall:bastions`)() * 4);
  for (let n = base; n < VECTOR_BASTION_COUNT_MAX; n++) {
    const salients = vectorUnitWallRing(seed, "bastioned", n).filter((_, i) => i % 5 === 2),
      front = Math.max(
        ...salients.map((p, i) => Math.hypot(salients[(i + 1) % n][0] - p[0], salients[(i + 1) % n][1] - p[1]))
      );
    if (front * salientRadiusMeters <= VECTOR_BASTION_FRONT_METERS) return n;
  }
  return VECTOR_BASTION_COUNT_MAX;
}

/** Share of the inscribed circle the outline covers as town land; the site grows by its inverse square root. */
export function vectorWallAreaShare(seed: string, shape: WallShape, sides?: number): number {
  const ring = vectorUnitWallRing(seed, shape, sides);
  // A bastion is a gun platform, not town (gate-ribbon plan §3.7): only the land inside the gorges counts.
  return (shape === "bastioned" ? unitBastionedTownArea(ring) : Math.abs(polygonArea(ring))) / Math.PI;
}

/** The wall fields of saved or shared skeleton settings. */
export function vectorWallSettings(
  s: Partial<
    Pick<
      VectorGenerationSettings,
      | "wall"
      | "wallSides"
      | "wallMaterial"
      | "wallTowerSpacingMeters"
      | "innerWall"
      | "townMoat"
      | "layout"
      | "castle"
      | "port"
      | "wallCoast"
      | "settlement"
      | "settlementGroup"
      | "fortTerrain"
      | "wallShare"
    >
  >
) {
  return (
    typeof s.wall === "string" &&
    (["none", "rectangle", "ellipse"].includes(s.wall) || isVectorWallShape(s.wall)) &&
    (s.wallSides === undefined ||
      (Number.isInteger(s.wallSides) &&
        s.wallSides >= VECTOR_WALL_SIDES.min &&
        s.wallSides <= VECTOR_WALL_SIDES.max)) &&
    (s.wallMaterial === undefined || s.wallMaterial === "stone" || s.wallMaterial === "wood") &&
    (s.wallTowerSpacingMeters === undefined ||
      (Number.isInteger(s.wallTowerSpacingMeters) &&
        s.wallTowerSpacingMeters >= WALL_TOWER_SPACING_RANGE.min &&
        s.wallTowerSpacingMeters <= WALL_TOWER_SPACING_RANGE.max)) &&
    (s.layout === undefined || s.layout === "circulade" || s.layout === "bram" || s.layout === "classic") &&
    (s.castle === undefined ||
      (typeof s.castle === "object" &&
        s.castle !== null &&
        Object.keys(s.castle).every(k =>
          [
            "position",
            "size",
            "relationship",
            "placementMode",
            "siteTerrain",
            "approachMode",
            "resolvedApproach",
            "form",
            "ground",
            "groundRiseMeters",
            "footing",
            "moat",
            "style",
            "garrison",
            "placement"
          ].includes(k)
        ) &&
        (s.castle.placement === undefined ||
          (RESOLVED_CASTLE_PLACEMENT_MODES as readonly string[]).includes(s.castle.placement)) &&
        (s.castle.placementMode === undefined ||
          (CASTLE_PLACEMENT_MODES as readonly string[]).includes(s.castle.placementMode)) &&
        (s.castle.siteTerrain === undefined ||
          (CASTLE_SITE_TERRAINS as readonly string[]).includes(s.castle.siteTerrain)) &&
        (s.castle.approachMode === undefined ||
          (FORT_APPROACH_MODES as readonly string[]).includes(s.castle.approachMode)) &&
        (s.castle.resolvedApproach === undefined ||
          s.castle.resolvedApproach === "none" ||
          (RESOLVED_FORT_APPROACH_MODES as readonly string[]).includes(s.castle.resolvedApproach)) &&
        (s.castle.relationship === undefined || ["integrated", "detached"].includes(s.castle.relationship)) &&
        (s.castle.form === undefined || ["keep-bailey", "courtyard"].includes(s.castle.form)) &&
        (s.castle.ground === undefined || ["cliff", "slope"].includes(s.castle.ground)) &&
        (s.castle.footing === undefined || ["ground", "ridge"].includes(s.castle.footing)) &&
        (s.castle.groundRiseMeters === undefined ||
          (Number.isFinite(s.castle.groundRiseMeters) &&
            s.castle.groundRiseMeters >= 0 &&
            s.castle.groundRiseMeters <= MAX_CASTLE_RISE_METERS)) &&
        ["auto", "edge", "central"].includes(s.castle.position) &&
        ["auto", "small", "standard", "large"].includes(s.castle.size) &&
        (s.castle.moat === undefined || typeof s.castle.moat === "boolean") &&
        (s.castle.garrison === undefined ||
          (Number.isSafeInteger(s.castle.garrison) && s.castle.garrison >= 0 && s.castle.garrison <= 100000)) &&
        (s.castle.style === undefined || (typeof s.castle.style === "string" && s.castle.style.length <= 64)))) &&
    (s.settlement === undefined || (s.settlement === "fort" && s.wall === "none" && s.castle !== undefined)) &&
    // A group's settings (docs/plan/ce-meshless-burg-group-generation.md §4.1): a fort is the castle without a town
    // wall and says so in `settlement` too (D5); a monastery, caravanserai or trading post has an enclosure of its own,
    // never a town wall.
    (s.settlementGroup === undefined ||
      (isResolvedSettlementGroup(s.settlementGroup) &&
        (s.settlementGroup === "fort"
          ? s.settlement === "fort"
          : s.settlement === undefined &&
            (!COMPOUND_SETTLEMENT_GROUPS.has(s.settlementGroup) || s.wall === "none")))) &&
    (s.fortTerrain === undefined || (isFortTerrainSetting(s.fortTerrain) && s.settlement === "fort")) &&
    (s.townMoat === undefined || (typeof s.townMoat === "boolean" && s.wall !== "none")) &&
    (s.port === undefined || typeof s.port === "boolean") &&
    (s.wallCoast === undefined || (["seaWall", "open", "opening"].includes(s.wallCoast) && s.wall !== "none")) &&
    (s.wallShare === undefined ||
      (s.wall !== "none" &&
        s.wall !== "bastioned" &&
        s.innerWall === undefined &&
        Number.isFinite(s.wallShare) &&
        s.wallShare >= MIN_VECTOR_WALL_SHARE &&
        s.wallShare < 1)) &&
    (s.innerWall === undefined ||
      (s.wall !== "none" &&
        typeof s.innerWall === "object" &&
        s.innerWall !== null &&
        Object.keys(s.innerWall).every(k => ["share", "state", "order"].includes(k)) &&
        (s.innerWall.order === undefined ||
          s.innerWall.order === "outer-first" ||
          s.innerWall.order === "inner-first") &&
        Number.isFinite(s.innerWall.share) &&
        s.innerWall.share >= 0.1 &&
        s.innerWall.share <= 0.8 &&
        (s.innerWall.state === "standing" || s.innerWall.state === "razed")))
  );
}
