import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import type { GenerationSettings } from "@/city-editor/types/generation";

/** How meshless treats each mesh-editor generation setting. Mirrors the setting rows of the parity table
 * (docs/plan/data/ce-meshless-parity.json); a test keeps the two equal. */
export type MeshlessSettingState =
  | "equivalent"
  | "partial"
  | "authored-only"
  | "converted-only"
  | "missing"
  | "not-applicable";
export const MESHLESS_SETTING_SUPPORT: Record<string, { state: MeshlessSettingState; stage: string }> = {
  seed: { state: "equivalent", stage: "-" },
  "population.targetPopulation": { state: "equivalent", stage: "-" },
  historicalPeriod: { state: "partial", stage: "P3" },
  descriptor: { state: "partial", stage: "P1" },
  generationMethod: { state: "not-applicable", stage: "-" },
  "config.coast": { state: "equivalent", stage: "P5" },
  "config.rivers": { state: "equivalent", stage: "P5" },
  "config.relief": { state: "equivalent", stage: "P8" },
  "config.features.walls": { state: "equivalent", stage: "P4" },
  "config.features.citadel": { state: "equivalent", stage: "P4" },
  "config.features.plaza": { state: "equivalent", stage: "P9" },
  "config.features.temple": { state: "equivalent", stage: "P9i" },
  "config.features.port": { state: "partial", stage: "P5" },
  "config.features.shanty": { state: "partial", stage: "P6" },
  "config.wall.envelope": { state: "not-applicable", stage: "P4" },
  "config.wall.coast": { state: "partial", stage: "P5" },
  "config.wall.line": { state: "not-applicable", stage: "P4" },
  "config.wall.material": { state: "equivalent", stage: "P4" },
  layout: { state: "equivalent", stage: "P9h" },
  wallShape: { state: "equivalent", stage: "P4" },
  wallSides: { state: "equivalent", stage: "P4" },
  townWallRings: { state: "equivalent", stage: "P4" },
  townWallBuildOrder: { state: "equivalent", stage: "P4" },
  innerWallState: { state: "equivalent", stage: "P4" },
  townWallDefensePolicy: { state: "not-applicable", stage: "P4" },
  walledAreaShare: { state: "equivalent", stage: "P9h" },
  wallTowerSpacingMeters: { state: "equivalent", stage: "P4" },
  townFortification: { state: "equivalent", stage: "P9h" },
  moats: { state: "partial", stage: "P4" },
  castle: { state: "equivalent", stage: "P9h" },
  castleStreetLinks: { state: "not-applicable", stage: "P4" },
  castleOutward: { state: "not-applicable", stage: "P4" },
  legacyCastles: { state: "not-applicable", stage: "P4" },
  riverPlacement: { state: "not-applicable", stage: "P5" },
  elevationPreset: { state: "equivalent", stage: "P8" },
  elevationRelief: { state: "equivalent", stage: "P8" },
  elevationRotation: { state: "equivalent", stage: "P8" },
  terrainField: { state: "partial", stage: "P8" },
  riverDropMeters: { state: "not-applicable", stage: "P8" },
  terraces: { state: "not-applicable", stage: "P8" },
  buildingPattern: { state: "equivalent", stage: "P3" },
  buildingHeightPolicy: { state: "equivalent", stage: "P9" },
  buildingHeightLimit: { state: "equivalent", stage: "P3" },
  housingAreaScale: { state: "not-applicable", stage: "-" },
  forestSettings: { state: "partial", stage: "P7" },
  burialProfile: { state: "partial", stage: "P6" },
  streets: { state: "equivalent", stage: "P9" },
  approachGrowthSource: { state: "equivalent", stage: "P9" },
  approachCommerce: { state: "partial", stage: "P9f" },
  urbanCoreMode: { state: "not-applicable", stage: "P9" },
  urbanNPatches: { state: "not-applicable", stage: "P9" },
  facilityLayout: { state: "equivalent", stage: "P9i" },
  settlementGroup: { state: "equivalent", stage: "G1" },
  mode: { state: "equivalent", stage: "T4" }
};

const valueAt = (settings: unknown, id: string): unknown =>
  id
    .split(".")
    .reduce<unknown>(
      (v, key) => (v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined),
      settings
    );

/**
 * Requested settings that meshless does not generate as the mesh editor would, in table order. A city feature
 * counts when it is switched on; any other setting when it is present and differs from the editor default.
 * Equivalent and cell-specific settings are never listed.
 */
export function meshlessSettingGaps(
  settings: GenerationSettings
): { id: string; state: MeshlessSettingState; stage: string }[] {
  const defaults = defaultGenerationSettings();
  return Object.entries(MESHLESS_SETTING_SUPPORT)
    .filter(([id, row]) => {
      if (row.state === "equivalent" || row.state === "not-applicable") return false;
      const value = valueAt(settings, id);
      if (id.startsWith("config.features.")) return value === true;
      return value !== undefined && JSON.stringify(value) !== JSON.stringify(valueAt(defaults, id));
    })
    .map(([id, row]) => ({ id, ...row }));
}
