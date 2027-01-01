import type {
  CastlePlacementMode,
  CastleSiteTerrain,
  FortApproachMode,
  ResolvedCastlePlacementMode,
  ResolvedFortApproachMode
} from "@/city-editor/types/castle";
import { isJapaneseTown, isVillageFabric } from "@/city-editor/types/contracts/burgage";
import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorGenerationSettings, VectorSite } from "@/city-editor/types/vector/generation";

export const RESOLVED_CASTLE_PLACEMENT_MODES: readonly ResolvedCastlePlacementMode[] = [
  "inner-wall",
  "detached",
  "outer-wall",
  "straddling",
  "interior"
];
export const CASTLE_PLACEMENT_MODES: readonly CastlePlacementMode[] = ["auto", ...RESOLVED_CASTLE_PLACEMENT_MODES];
export const CASTLE_SITE_TERRAINS: readonly CastleSiteTerrain[] = [
  "auto",
  "natural",
  "low-hill",
  "steep-hill",
  "cliff-crag"
];
export const RESOLVED_FORT_APPROACH_MODES: readonly ResolvedFortApproachMode[] = [
  "crag-viaduct",
  "drawbridge-moat",
  "stone-bridge-moat",
  "barbican-moat",
  "barbican-flat",
  "graded-ramp"
];
export const FORT_APPROACH_MODES: readonly FortApproachMode[] = ["auto", ...RESOLVED_FORT_APPROACH_MODES];

/**
 * A feature an FMG city has by its burg's flags, as the mesh editor's programme reads them (`siteToProgram`); a
 * standalone town by its settings. An FMG city's site settings are the editor's defaults, not its own (P9e).
 */
export function vectorFeature(
  settings: Pick<GenerationSettings, "config" | "descriptor">,
  key: "walls" | "citadel" | "plaza" | "temple" | "port" | "shanty"
): boolean {
  return settings.descriptor ? !!settings.descriptor.burg[key] : !!settings.config.features[key];
}

/** The highest castle platform a document holds (P9h-2): the mesh editor sets no bound; this keeps it a castle mound. */
export const MAX_CASTLE_RISE_METERS = 40;

/** The settlement group chosen in the panels, or none for `auto` (docs/plan/ce-meshless-burg-group-generation.md §4.2). */
export const chosenSettlementGroup = (settings: Pick<GenerationSettings, "settlementGroup">) =>
  settings.settlementGroup && settings.settlementGroup !== "auto" ? settings.settlementGroup : undefined;

/** Whether the castle has a moat: as chosen, else one on level ground does in a Japanese town on its own, where
 * castles of the plain stood within water. */
export const hasCastleMoat = (settings: Pick<GenerationSettings, "moats" | "descriptor" | "plotFabric">): boolean =>
  settings.moats?.castle ?? (!settings.descriptor && isJapaneseTown(settings.plotFabric));

/** The castle the mesh editor's settings ask for (P4e), or none. A fort chosen as the settlement group is its castle,
 * whatever the citadel flag (plan §5.2.1 (c)). */
export function vectorCastleChoice(
  settings: Pick<GenerationSettings, "config" | "descriptor" | "castle" | "moats" | "settlementGroup" | "plotFabric">,
  /** The settings make a fort (`isFortSettlement`): its castle stands whatever the citadel flag. */
  fort = false
): VectorGenerationSettings["castle"] {
  const wanted = fort || vectorFeature(settings, "citadel") || chosenSettlementGroup(settings) === "fort";
  if (!wanted) return undefined;
  const c = settings.castle ?? {};
  return {
    position: c.position ?? "auto",
    size: c.size ?? "auto",
    ...(c.relationship && c.relationship !== "auto" ? { relationship: c.relationship } : {}),
    ...(c.placementMode && c.placementMode !== "auto" ? { placementMode: c.placementMode } : {}),
    ...(c.siteTerrain && c.siteTerrain !== "auto" ? { siteTerrain: c.siteTerrain } : {}),
    ...(c.approachMode && c.approachMode !== "auto" ? { approachMode: c.approachMode } : {}),
    ...(c.form && c.form !== "auto" ? { form: c.form } : {}),
    ...(c.ground === "cliff" || c.ground === "slope" ? { ground: c.ground } : {}),
    ...(c.groundRiseMeters !== undefined && Number.isFinite(c.groundRiseMeters)
      ? { groundRiseMeters: Math.max(0, Math.min(MAX_CASTLE_RISE_METERS, c.groundRiseMeters)) }
      : {}),
    ...(hasCastleMoat(settings) ? { moat: true } : {}),
    ...(c.style && c.style !== "auto" ? { style: c.style } : {})
  };
}

/** The largest fort `auto` makes of a standalone town (FMG's `fort` burg group holds at most 1,000 people: `max: 1`
 * in thousands). A fort chosen or handed over by FMG may hold more (docs/plan/ce-meshless-burg-group-generation.md D1):
 * its people live in its castle, its camp and a few huts before its gate (`generateVectorCompound`). */
export const FORT_MAX_POPULATION = 1000;

/**
 * Whether the settings ask for a fort (castle overhaul §6.1): the fort chosen as the settlement group, an FMG city of
 * the `fort` burg group, or a standalone town with its castle, no town wall and at most `FORT_MAX_POPULATION` people.
 * Another group chosen is never a fort.
 */
export function vectorFortChoice(
  settings: Pick<GenerationSettings, "config" | "descriptor" | "population" | "plotFabric" | "settlementGroup">
): boolean {
  if (isVillageFabric(settings.plotFabric)) return false;
  const chosen = chosenSettlementGroup(settings);
  if (chosen) return chosen === "fort";
  if (settings.descriptor) return settings.descriptor.burg.group === "fort";
  const population = settings.population?.targetPopulation;
  return (
    settings.config.features.citadel &&
    !settings.config.features.walls &&
    population !== undefined &&
    population <= FORT_MAX_POPULATION
  );
}

/**
 * Whether a fort keeps to its own bank (the user's decision 2026-12-05): an FMG fort with no crossing and no port. Its
 * site, widened to hold its castle and camp, takes no land across a river FMG never bridged, and it builds no bridge of
 * its own. A standalone fort's skeleton bridges its own approaches; without a bridge its camp keeps to the castle's bank
 * (`planVectorFort`, docs/plan/ce-meshless-burg-group-generation.md §5.2.1 (c)).
 */
export const fortKeepsToItsBank = (fort: boolean, site: Pick<VectorSite, "crossings" | "descriptor"> | undefined) =>
  fort && !!site?.descriptor && !site.crossings.length && !site.descriptor.burg.port;
