/**
 * Historical and regional economy presets (docs/plan/sheep-target-setting.md §7, §11, §18).
 *
 * Each preset bundles the calibrated MarketSettings values for a region and era (e.g. England c.1300:
 * export flocks, wool/by-product barter export, c.1300 livestock weights and wardrobe fibre shares) so
 * selecting a preset switches every related knob at once. Adding a new era or region is one entry in
 * ECONOMY_PRESETS.
 */
import { type MarketSettings, setMarketSettings } from "./marketSettings";

export const ECONOMY_PRESET_IDS = ["standard", "england_1300", "england_1600", "closed_market"] as const;
export type EconomyPresetId = (typeof ECONOMY_PRESET_IDS)[number];
export type EconomyPresetSelection = EconomyPresetId | "custom";

export interface EconomyPreset {
  readonly id: EconomyPresetId;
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
  clothingWoolKgPerPersonYear: 0.45,
  clothingLinenKgPerPersonYear: 0.15,
  undyedWoolWardrobeShare: 0.45,
  woadHectaresPerThousandPeople: 0.1,
  fodderValue: "historical",
  grainTownRelief: "off",
  grainChurchAlms: "parish",
  harvestTithe: "on",
  ruralTallowCandles: "homeDip"
};

export const ECONOMY_PRESETS: Readonly<Record<EconomyPresetId, EconomyPreset>> = {
  standard: {
    id: "standard",
    settings: {
      ...MEDIEVAL_1300_BASE,
      sheepPerRuralPerson: 1.3,
      woolExport: "barterAndCoin",
      byproductExport: "staple"
    }
  },
  england_1300: {
    id: "england_1300",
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
    settings: {
      ...MEDIEVAL_1300_BASE,
      sheepPerRuralPerson: 1.3,
      woolExport: "off",
      byproductExport: "off"
    }
  }
};

function matchesValue(actual: unknown, expected: unknown): boolean {
  if (typeof actual === "number" && typeof expected === "number") return Math.abs(actual - expected) <= 1e-9;
  return actual === expected;
}

/** Identifies the preset matching the current MarketSettings, or "custom" when any preset knob differs. */
export function detectEconomyPreset(settings: Readonly<MarketSettings>): EconomyPresetSelection {
  for (const id of ECONOMY_PRESET_IDS) {
    const entries = Object.entries(ECONOMY_PRESETS[id].settings) as [keyof MarketSettings, unknown][];
    if (entries.every(([key, value]) => matchesValue(settings[key], value))) return id;
  }
  return "custom";
}

/** Applies a named economy preset to the active MarketSettings and returns the updated settings. */
export function applyEconomyPreset(id: EconomyPresetId): MarketSettings {
  return setMarketSettings(ECONOMY_PRESETS[id].settings);
}
