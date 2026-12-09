import type { GenerationSettings } from "@/city-editor/types/generation";
import type { VectorGenerationSettings, VectorSite } from "@/city-editor/types/vector/generation";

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

/** The castle the mesh editor's settings ask for (P4e), or none. A fort chosen as the settlement group is its castle,
 * whatever the citadel flag (plan §5.2.1 (c)). */
export function vectorCastleChoice(
  settings: Pick<GenerationSettings, "config" | "descriptor" | "castle" | "moats" | "settlementGroup">
): VectorGenerationSettings["castle"] {
  const wanted = vectorFeature(settings, "citadel") || chosenSettlementGroup(settings) === "fort";
  if (!wanted) return undefined;
  const c = settings.castle ?? {};
  return {
    position: c.position ?? "auto",
    size: c.size ?? "auto",
    ...(c.relationship && c.relationship !== "auto" ? { relationship: c.relationship } : {}),
    ...(c.form && c.form !== "auto" ? { form: c.form } : {}),
    ...(c.ground === "cliff" || c.ground === "slope" ? { ground: c.ground } : {}),
    ...(c.groundRiseMeters !== undefined && Number.isFinite(c.groundRiseMeters)
      ? { groundRiseMeters: Math.max(0, Math.min(MAX_CASTLE_RISE_METERS, c.groundRiseMeters)) }
      : {}),
    ...(settings.moats?.castle ? { moat: true } : {}),
    ...(c.style && c.style !== "auto" ? { style: c.style } : {})
  };
}

/** The largest fort (FMG's `fort` burg group holds at most 1,000 people: `max: 1` in thousands). */
export const FORT_MAX_POPULATION = 1000;
/**
 * The share of a fort's people living in the castle (castle overhaul §6.2, C0): FMG's fort is a garrison of no
 * children, 72% men, 18% women and 10% elders (`burgDemographics.ts`). The single men (72 − 18 = 54%) live in the
 * castle's barracks; the couples and the old live in the houses before its gate.
 */
export const FORT_GARRISON_SHARE = 0.54;

/**
 * Whether the settings ask for a fort (castle overhaul §6.1): the fort chosen as the settlement group, an FMG city of
 * the `fort` burg group, or a standalone town with its castle, no town wall and at most `FORT_MAX_POPULATION` people.
 * Another group chosen is never a fort.
 */
export function vectorFortChoice(
  settings: Pick<GenerationSettings, "config" | "descriptor" | "population" | "plotFabric" | "settlementGroup">
): boolean {
  if (settings.plotFabric === "burgage-village") return false;
  const chosen = chosenSettlementGroup(settings);
  if (chosen) return chosen === "fort";
  if (settings.descriptor) return settings.descriptor.burg.group === "fort" && settings.descriptor.burg.citadel;
  const population = settings.population?.targetPopulation;
  return (
    settings.config.features.citadel &&
    !settings.config.features.walls &&
    population !== undefined &&
    population <= FORT_MAX_POPULATION
  );
}

/** The fort's people in the castle. */
export const fortGarrison = (population: number) => Math.round(population * FORT_GARRISON_SHARE);
/** The fort's people in the houses before its gate: the people the houses are built for. */
export const fortHousehold = (population: number) => population - fortGarrison(population);

/**
 * Whether a fort keeps to its own bank (the user's decision 2026-12-05): an FMG fort with no crossing and no port. Its
 * site, widened to hold its castle, takes no land across a river FMG never bridged, and it builds no bridge of its own.
 */
export const fortKeepsToItsBank = (fort: boolean, site: Pick<VectorSite, "crossings" | "descriptor"> | undefined) =>
  fort && !!site?.descriptor && !site.crossings.length && !site.descriptor.burg.port;
