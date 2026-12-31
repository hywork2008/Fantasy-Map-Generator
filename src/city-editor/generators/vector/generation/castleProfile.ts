/** The castle asked for by the settings: its style, size and the measures its style builds to. */

import { CASTLE_STYLE_PROFILES, resolveCastleStyle } from "@/city-editor/generators/castlePatterns";
import { makeRng } from "@/city-editor/generators/prng";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { plotRegionOf } from "@/city-editor/types/contracts/burgage";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";
import type { BurgCivilization } from "@/data/civilizationTraditions";
import { CASTLE_FEATURE_ID } from "./castleIds";

/** The mesh editor's castle moat (`circuits.ts`: 8 m). */
export const CASTLE_MOAT_METERS = 8;

export type CastleSize = "tiny" | "small" | "standard" | "large";

/** The mesh editor's target precinct per size (`castlePlacement.ts`). */
export const TARGET_AREA: Record<CastleSize, number> = { tiny: 1800, small: 4000, standard: 9000, large: 18000 };

/** Largest first: a castle that does not fit steps down. */
export const CASTLE_SIZES: CastleSize[] = ["large", "standard", "small", "tiny"];

/**
 * The castle a fort's core people ask for (docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (b), step 2): its
 * garrison is every person its castle and camp are to house. A castle that does not fit steps down (`castleSiting`).
 */
export function garrisonCastleSize(garrison: number): CastleSize {
  return garrison <= 60 ? "tiny" : garrison <= 150 ? "small" : garrison <= 350 ? "standard" : "large";
}

/** The people a castle of each size is expected to quarter, to size a fort's site before its castle is laid out (plan
 * §5.2.1 (b), step 3: tiny 20–40, small 60–120, standard 150–300, large 300–600). */
export const EXPECTED_CASTLE_QUARTERS: Readonly<Record<CastleSize, number>> = {
  tiny: 30,
  small: 90,
  standard: 225,
  large: 450
};

/** The precinct a castle of `size` reserves. */
export const castleSizeArea = (size: CastleSize) => TARGET_AREA[size];

/**
 * The castle site's terrain as it was laid: its landform's variant, or `natural` where none was raised. The landform is
 * resolved and raised once, before the castle (`applyCastleSiteLandform`); asking `resolveCastleSiteTerrain` again
 * afterwards could draw another answer (the castle's own ditches give a flat site a relief), so the approach mode and
 * the inner ward's rise would differ between the generation and the 3D view.
 */
export const CASTLE_PLATFORM_ID = `${CASTLE_FEATURE_ID}:platform`;

export const APPROACH_PLATFORM_ID = `${CASTLE_FEATURE_ID}:approach-platform`;

export const APPROACH_DITCH_ID = `${CASTLE_FEATURE_ID}:approach-ditch`;

/** A castle's curtain stands this far inside its precinct (`buildVectorFeature`, a castle without a moat). */
export const CASTLE_CURTAIN_INSET_METERS = 8;

/** A bastioned citadel's curtain stands this share of its precinct's side in, so its bastions, whose faces are 2/7 of
 * the curtain (`castleLayoutBuilder`), stand within the precinct (castle overhaul C4). */
export const BASTIONED_CURTAIN_INSET_SHARE = 0.15;

/** How far the castle's curtain stands inside its precinct `site`: further for a bastioned citadel (§5.2). */
export function castleCurtainInset(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle" | "settlement">,
  integrated: boolean,
  site: Point[]
): number {
  const works =
    vectorCastleProfile(doc, settings, integrated).profile.style === "bastion-citadel"
      ? Math.max(
          CASTLE_CURTAIN_INSET_METERS,
          Math.sqrt(Math.abs(regionArea({ outer: site, holes: [] }))) * BASTIONED_CURTAIN_INSET_SHARE
        )
      : CASTLE_CURTAIN_INSET_METERS;
  // A moat runs between the curtain and the precinct's edge (`buildVectorFeature`: its width and 6 m).
  return settings.castle?.moat ? Math.max(works, CASTLE_MOAT_METERS + 6) : works;
}

/** Open ground before a castle's precinct where no house stands (2026-11-27): a medieval castle's ditch-side ground,
 * some 20 m from its curtain with the precinct's own 8 m; a bastioned citadel's esplanade, wider with its size. */
export const CASTLE_GLACIS_METERS = 12;

/** A tower's height over its foot: a bastion is a low earthen gun platform with its parapet (4 to 6 m, §5.2), a gun
 * tower is cut down to the curtain (§5.3). Others stand 14 m. */
export const TOWER_HEIGHT: Partial<Record<string, number>> = { wood_watchtower: 10, star_bastion: 6, gun_tower: 9 };

/** The style builders' curtain thickness (`castleLayoutBuilder`'s base wall). */
export const CASTLE_WALL_METERS = 4.2;

export const BUILDING_HEIGHT: Record<string, number> = {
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

/** The ground kept open inside a stepped castle's gate, a square this wide. */
export const GATE_PASSAGE_CLEAR_METERS = 10;

/** How far past its run a ramp's line is kept. */
export const RAMP_LINE_SPARE_METERS = 10;

export const MOTTE_MIN_METERS = 5;

export const MOTTE_MAX_METERS = 9;

export const MOTTE_DITCH_METERS = 6;

export const MOTTE_DITCH_DEPTH_METERS = 2.5;

/** What stands in a bastioned citadel's place inside a town (§2.4, §5.1) until `artillery-castle` exists (C4): the late
 * medieval castle, whose towers an artillery age cut down and filled with guns. */
const INNER_CASTLE_STYLE = "concentric";

/**
 * The castle's style by its era and culture (`resolveCastleStyle`), then by where it stands (castle overhaul §2.4,
 * §5.1): a bastioned citadel must face the field with its bastions, so it stands on the town's wall line or as a fort
 * of its own. Inside a town (in its middle, within its wall, or in an unwalled town that is not a fort) it gives way to
 * a late medieval castle, its chosen style too. `replaced` says so.
 */
export function vectorCastleProfile(
  doc: VectorCityDocument,
  settings: Pick<VectorGenerationSettings, "castle" | "settlement">,
  integrated: boolean
): { profile: ReturnType<typeof resolveCastleStyle>; replaced: boolean } {
  const profile = castle(settings.castle?.style, doc);
  if (profile.style !== "bastion-citadel" || integrated || settings.settlement === "fort")
    return { profile, replaced: false };
  return { profile: CASTLE_STYLE_PROFILES[INNER_CASTLE_STYLE], replaced: true };
}

/**
 * Whether a town's castle will stand as a bastioned citadel with its esplanade, told before the town is laid out (to
 * size its wall for it): by its style for the era and culture (`resolveCastleStyle`), on the wall's edge where
 * `castleSiting` would draw it, or apart. In the town's middle it gives way to a medieval castle (`vectorCastleProfile`).
 */
export function expectedBastionedCastle(
  settings: Pick<VectorGenerationSettings, "castle" | "settlement" | "seed">,
  historicalPeriod: Parameters<typeof resolveCastleStyle>[0]["historicalPeriod"],
  civilization: Parameters<typeof resolveCastleStyle>[0]["civilization"]
): boolean {
  const castle = settings.castle;
  if (!castle) return false;
  const style = resolveCastleStyle(
    { historicalPeriod, civilization, burialProfile: undefined },
    castle.style ? ({ castleStyle: castle.style } as never) : null
  ).style;
  if (style !== "bastion-citadel") return false;
  if (settings.settlement === "fort" || castle.placement === "detached") return true;
  if (castle.placementMode && castle.placementMode !== "auto") return castle.placementMode !== "interior";
  const drawn = makeRng(`${settings.seed}:castle:placement`)() < 0.85;
  return castle.position !== "auto" ? castle.position === "edge" : castle.relationship === "integrated" || drawn;
}

export function castleStyleOf(style: string | undefined, doc: VectorCityDocument) {
  return castle(style, doc);
}

export function castle(style: string | undefined, doc: VectorCityDocument) {
  // A town of a Japanese plot pattern takes a Japanese castle, unless a style is chosen
  // (docs/plan/ce-meshless-japanese-plot-patterns.md §6.1).
  const civilization =
    plotRegionOf(doc.context.requestedSettings?.plotFabric) === "japan"
      ? ({ fortification: "japanese" } as BurgCivilization)
      : doc.site?.descriptor?.civilization;
  return resolveCastleStyle(
    { historicalPeriod: doc.context.historicalPeriod, civilization, burialProfile: undefined },
    style ? ({ castleStyle: style } as never) : null
  );
}
