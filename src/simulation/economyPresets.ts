/**
 * Historical and regional economy presets (docs/plan/sheep-target-setting.md §7, §11, §18).
 *
 * Each preset bundles the calibrated MarketSettings values for a region and era (e.g. England c.1300:
 * export flocks, wool/by-product barter export, c.1300 livestock weights and wardrobe fibre shares) so
 * selecting a preset switches every related knob at once. A preset is the whole of the market settings: those
 * it does not list are the defaults of its economy region (docs/plan/economy-region-profile.md §3.4).
 */
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { getEconomyRegionProfile } from "./economyRegion";
import { getDefaultMarketSettings, type MarketSettings, setMarketSettings } from "./marketSettings";

export const ECONOMY_PRESET_IDS = [
  "standard",
  "england_1300",
  "england_1600",
  "closed_market",
  "japan_sengoku"
] as const;
export type EconomyPresetId = (typeof ECONOMY_PRESET_IDS)[number];
export type EconomyPresetSelection = EconomyPresetId | "custom";

export interface EconomyPreset {
  readonly id: EconomyPresetId;
  /** The economy region whose maps offer it. */
  readonly region: EconomyRegionProfile;
  /** What it changes from the region's defaults (getDefaultMarketSettings). */
  readonly settings: Partial<MarketSettings>;
}

const MEDIEVAL_1300_BASE: Partial<MarketSettings> = {
  sheepTargetRange: "province",
  woolExportPriceShare: 1,
  woolExportDomesticMonths: 12,
  livestockEraScaling: "hybrid",
  livestockEraFloor: "byPeriod",
  grazingDryMatterIntakeShare: 0.025,
  sheepLiveWeightKg: 20,
  goatLiveWeightKg: 25,
  cattleLiveWeightKg: 177,
  horseLiveWeightKg: 300,
  horsePastureFeedShare: 0.6,
  camelLiveWeightKg: 657,
  woolWardrobesPerAdultYear: 0.625,
  linenWardrobesPerAdultYear: 0.46,
  undyedWoolWardrobeShare: 0.45,
  woadHectaresPerThousandPeople: 0.03,
  fodderValue: "historical",
  grainTownRelief: "off",
  grainChurchAlms: "parish",
  harvestTithe: "on",
  ruralTallowCandles: "homeDip"
};

export const ECONOMY_PRESETS: Readonly<Record<EconomyPresetId, EconomyPreset>> = {
  standard: {
    id: "standard",
    region: "europe1300",
    settings: {
      ...MEDIEVAL_1300_BASE,
      sheepPerRuralPerson: 3.5,
      woolExport: "barterAndCoin",
      byproductExport: "staple"
    }
  },
  england_1300: {
    id: "england_1300",
    region: "europe1300",
    settings: {
      ...MEDIEVAL_1300_BASE,
      // Broadberry et al. (2010): ~3.17 sheep per total inhabitant with export flocks (~3.06-3.09 at k=2.8 on Britain maps).
      sheepPerRuralPerson: 2.8,
      woolExport: "barterAndCoin",
      byproductExport: "staple"
    }
  },
  england_1600: {
    id: "england_1600",
    region: "europe1300",
    settings: {
      ...MEDIEVAL_1300_BASE,
      // Keep Tier 0 baseline weights and raise the starting era floor to earlyModern (Tier 1)
      // so hybrid scaling never double-applies era multipliers (docs/plan/economy/livestock-era-and-tech-hybrid.md §5.3).
      livestockEraFloor: "earlyModern",
      sheepPerRuralPerson: 2.5,
      woolExport: "barterAndCoin",
      byproductExport: "staple"
    }
  },
  closed_market: {
    id: "closed_market",
    region: "europe1300",
    settings: {
      ...MEDIEVAL_1300_BASE,
      sheepPerRuralPerson: 3.5,
      woolExport: "off",
      byproductExport: "off"
    }
  },
  // The region's own defaults; they are still the European ones (economy-region-profile.md §5).
  japan_sengoku: { id: "japan_sengoku", region: "japanSengoku", settings: {} }
};

function matchesValue(actual: unknown, expected: unknown): boolean {
  if (typeof actual === "number" && typeof expected === "number") return Math.abs(actual - expected) <= 1e-9;
  return actual === expected;
}

/** The presets a map of the region can take, in the order they are offered. */
export function getEconomyPresetIds(region: EconomyRegionProfile = getEconomyRegionProfile()): EconomyPresetId[] {
  return ECONOMY_PRESET_IDS.filter(id => ECONOMY_PRESETS[id].region === region);
}

/** Every market setting of a preset. */
function getPresetMarketSettings({ region, settings }: EconomyPreset): MarketSettings {
  return { ...getDefaultMarketSettings(region), ...settings };
}

/**
 * Identifies the preset of the map's region that matches all the current MarketSettings, or "custom" when
 * any of them differs, so the name never stands for settings it does not have.
 */
export function detectEconomyPreset(
  settings: Readonly<MarketSettings>,
  region: EconomyRegionProfile = getEconomyRegionProfile()
): EconomyPresetSelection {
  for (const id of getEconomyPresetIds(region)) {
    const entries = Object.entries(getPresetMarketSettings(ECONOMY_PRESETS[id])) as [keyof MarketSettings, unknown][];
    if (entries.every(([key, value]) => matchesValue(settings[key], value))) return id;
  }
  return "custom";
}

/** Replaces all the MarketSettings with a preset's and returns them: nothing set before it stays. */
export function applyEconomyPreset(id: EconomyPresetId): MarketSettings {
  return setMarketSettings(getPresetMarketSettings(ECONOMY_PRESETS[id]));
}
