import type { PerennialCropProfile } from "@/data/perennialCrops";
import type { StapleCropKind, StapleCropProfile, StapleSoilType } from "@/data/stapleCrops";
import type { CultureType } from "@/extensions/hostTypes";
import type { BiomeTag } from "@/types/biome";
import type { TradeHeadingId } from "./tradeHeadings";

export type WarEconomyType = "military" | "essential" | "strategic" | "luxury";
export type TradeScale = 1 | 2 | 3 | 4 | 5;
export type TradeTrend = -2 | -1 | 0 | 1 | 2 | 3;
export type CargoHandlingClass = "loose" | "barreled" | "crated" | "fragile" | "live";

/** Physical hold occupancy, expressed in abstract cargo slots rather than real-world cubic metres. */
export interface GoodCargoProfile {
  cargoSlotsPerUnit: number;
  handlingClass: CargoHandlingClass;
}

export interface GoodTradeProfile {
  /** Low values are easier to transport. */
  weight: TradeScale;
  /** Low values fit more units into a cart, ship hold, or warehouse. */
  bulk: TradeScale;
  /** How constrained the good is by rare origin, skill, or materials. */
  rarity: TradeScale;
  /** Value change from moving the good away from its origin. Negative means local sale is usually better. */
  distancePremium: TradeTrend;
  /** Value change while cargo waits in transit or storage. Negative means rapid spoilage. */
  timeValueTrend: TradeTrend;
  /** Resistance to spoilage, breakage, escape, theft-prone handling loss, and similar cargo damage. */
  durability: TradeScale;
  /** Expected loss rate in normal carriage. High values are worse. */
  lossRisk: TradeScale;
}

export type CropKind = StapleCropKind;
export type SoilType = StapleSoilType;

/**
 * Environmental requirements and field role for a staple crop. Temperature and precipitation
 * use the map's existing annual climate proxy units, not real-world millimetres.
 */
export type CropProfile = StapleCropProfile;

export const DEMAND_PRIORITY = [
  "food",
  "utilities",
  "clothing",
  "construction",
  "military",
  "hunting",
  "luxury"
] as const;
export type DemandCategory = (typeof DEMAND_PRIORITY)[number];

export interface Good {
  warEconomyType?: WarEconomyType;
  /** This cargo can only travel over water-only trade routes. */
  seaOnly?: boolean;
  i: number;

  // generation
  chance?: number;
  distribution?: string;
  /** Explicit production by catalog-local code (legacy / fine-grained). */
  biomeOutput?: Partial<Record<number, number>>;
  /**
   * Production by BiomeTag — applies to all biomes carrying that tag, including
   * Phase-1 additions (great forest, mangrove, cloud forest, …).
   */
  biomeOutputByTag?: Partial<Record<BiomeTag, number>>;
  recipes?: Record<number, number>[];
  /** Optional state-technology gate for the recipe at the same index. */
  recipeTechnologies?: (string | undefined)[];
  /** Outputs produced alongside the recipe at the matching array index. */
  byproducts?: (Record<number, number> | undefined)[];

  // multipliers; absent or 1 = no effect; 0 = fully suppressed
  multipliers?: {
    cultureType?: Partial<Record<CultureType, number>>;
    culture?: Partial<Record<number, number>>;
    state?: Partial<Record<number, number>>;
    religion?: Partial<Record<number, number>>;
    biome?: Partial<Record<number, number>>;
    zone?: Partial<Record<number, number>>; // keyed by zone.i; rare, resolved via cell membership
  };

  // effects
  demandCoverage?: Partial<Record<DemandCategory, number>>;
  trade?: GoodTradeProfile;
  /** Present for field crops whose local output is allocated from active farmland. */
  crop?: CropProfile;
  /** Present for orchards and vines allocated from perennial horticultural land. */
  perennialCrop?: PerennialCropProfile;
  /**
   * Cell-local handling rules for foods that cannot safely enter the general market as raw stock.
   * Rates use the map's population-point unit (normally one point = 1,000 residents).
   */
  freshFood?: {
    /** Fresh units a cell's residents normally consume in one production month. */
    householdDemandPerPopulationMonth: number;
    /** Fixed population basis of the rate above; absent means legacy map-point semantics. */
    householdDemandReferencePeoplePerPoint?: number;
    /** Maximum share of the cell's actual harvest that may be consumed unprocessed. */
    maxFreshHouseholdShare?: number;
    /** Cell-resident work required to preserve one raw unit after household distribution. */
    preservationLaborPerUnit: number;
  };
  /** Missing only on legacy or user-created catalogue entries; callers must use the migration fallback. */
  cargo?: GoodCargoProfile;

  /**
   * Host technology graph id that must be demonstrated somewhere (world-known)
   * and adopted in the producing state (manufacturable).
   */
  requiredTechnology?: string;

  /**
   * Own-price elasticity of market demand. 0 = inelastic (legacy). Negative values cut
   * demand when price is above `value` and raise it when cheap.
   * Unset goods fall back to tag defaults in `getPriceElasticity` (food ≈ -0.2, luxury ≈ -1.2).
   * docs/plan/economy-coupling-audit.md L1.
   */
  priceElasticity?: number;

  // lore
  name: string;
  /** Simulation tags. A good may carry several. Trade charts do not split a shipment across them. */
  tags: string[];
  /**
   * One customs-style heading for trade statistics. Absent on older saves; the catalogue name
   * still resolves it. Does not replace `tags`.
   */
  tradeHeading?: TradeHeadingId;
  value: number;
  unit: string;
  /** Smallest amount a Character may buy or sell over a retail counter. Defaults by cargo type. */
  retailLotSize?: number;

  // ui
  icon: string;
  color: string;
}

/** A row of the shipped catalogue: ids come from its place, and recipes name their ingredients. */
export type GoodData = Omit<Good, "i" | "recipes" | "byproducts"> & {
  recipes?: Record<string, number>[];
  byproducts?: (Record<string, number> | undefined)[];
};
