/**
 * Shared types for Layer 1 (physical material & labor bills) and Layer 2 (FMG unit & SP valuation)
 * across CE castles, MV single models, and FMG economy (docs/plan/castle-valuation-from-materials.md).
 */

export type BuildingGoodKey =
  | "stone"
  | "marble"
  | "lime"
  | "wood"
  | "timber"
  | "brick"
  | "firebrick"
  | "nails"
  | "ironIngot"
  | "leadIngot"
  | "reeds"
  | "ceramics"
  | "roofTile"
  | "glass"
  | "cloth"
  | "copperIngot"
  | "tools";

/**
 * Layer 1: Physical quantities and construction labor.
 * Independent of FMG trade unit conversions, site-sourcing shares, or market prices.
 */
export interface PhysicalMaterialBill {
  stoneKg?: number;
  marbleKg?: number;
  limeKg?: number;
  woodM3?: number;
  timberM3?: number;
  brickM3?: number;
  firebrickM3?: number;
  nailsKg?: number;
  ironKg?: number;
  leadKg?: number;
  reedsM2?: number;
  /** Household pottery by mass (furnishings), the `Ceramics` good. */
  ceramicsKg?: number;
  /** Fired-clay roof tiles by roof area; priced from `Brick` by mass (castle-valuation-from-materials.md §9.3, Decision 8A). */
  roofTileM2?: number;
  glassM2?: number;
  clothKg?: number;
  copperKg?: number;
  toolsKg?: number;
  earthworkM3?: number;
  /** Labour of the building alone; winning the materials is counted in Layer 2, by where they come from. */
  laborPersonDays?: number;
}

/** Layer 2: FMG catalog trade units (unified across CE and MV). */
export type FmgMaterialBill = Partial<Record<BuildingGoodKey, number>>;

export type BuildingMaterialPrices = Record<BuildingGoodKey, number>;

export type ValuationProfileId = "castle-site-sourced" | "urban-market";

/**
 * Configurable Layer 2 valuation profile.
 * `laborDailyWageSp` is exposed as a standalone setting so future UI controls can update it
 * and re-evaluate Layer 2 without recomputing Layer 1 geometry.
 */
export interface ValuationProfile {
  readonly id: ValuationProfileId | string;
  readonly siteSourcedShare: Partial<Record<BuildingGoodKey, number>>;
  readonly laborDailyWageSp: number;
  /**
   * Labor's share of the whole cost of a work of this kind, or undefined to count nothing beyond the bill. Where the
   * bill's materials and carting leave labor above it, the difference is the site's overhead (`siteOverheadValueSp`).
   */
  readonly laborShareOfTotal?: number;
}

export interface ValuationOptions {
  /** Named profile or custom profile object. Defaults to `"castle-site-sourced"` for castles, `"urban-market"` for models. */
  profile?: ValuationProfileId | ValuationProfile;
  /** Optional FMG good price overrides (e.g., local market prices). Defaults to `DEFAULT_FMG_BUILDING_PRICES`. */
  prices?: Partial<BuildingMaterialPrices>;
  /** Configurable daily wage in SP per person-day (overrides profile default when provided). */
  laborDailyWageSp?: number;
  /** Optional per-good site-sourcing share overrides (0 = fully market-purchased, 1 = fully site-sourced). */
  siteSourcedShare?: Partial<Record<BuildingGoodKey, number>>;
  /** Freight in SP per FMG unit from the nearest source to the site, added to the price of what is bought. Defaults to 0. */
  freightSpPerUnit?: Partial<Record<BuildingGoodKey, number>>;
  /** Carting of site-won stone in SP per tonne (0 for stone dug on the spot). Defaults to `SITE_STONE_HAULAGE_SP_PER_TONNE`. */
  siteStoneHaulageSpPerTonne?: number;
  /** Overrides the profile's `laborShareOfTotal` (1 = no overhead). */
  laborShareOfTotal?: number;
}

export interface MaterialValuationResult {
  /** Layer 1 physical bill. */
  physical: PhysicalMaterialBill;
  /** Layer 2 total FMG catalog units converted directly from physical quantities. */
  totalFmgUnits: FmgMaterialBill;
  /** Layer 2 market-purchased FMG units after subtracting `siteSourcedShare`. */
  purchasedFmgUnits: FmgMaterialBill;
  /** Purchased materials value in SP, freight included. */
  materialsValueSp: number;
  /** Carting of the site-won stone in SP. */
  siteHaulageValueSp: number;
  /** Tools and smithies, boats and carts, lodges, tackle and supervision the bill does not list, in SP. */
  siteOverheadValueSp: number;
  /** Labor of the building alone in person-days. */
  constructionPersonDays: number;
  /** Labor of quarrying, lime burning, felling and the like on site in person-days. */
  siteProcurementPersonDays: number;
  /** Total labor in person-days (`constructionPersonDays + siteProcurementPersonDays`). */
  laborPersonDays: number;
  /** Applied daily wage setting in SP per person-day. */
  laborDailyWageSp: number;
  /** Labor value in SP (`laborPersonDays * laborDailyWageSp`). */
  laborValueSp: number;
  /** Total replacement value in SP (`materialsValueSp + siteHaulageValueSp + laborValueSp + siteOverheadValueSp`). */
  totalValueSp: number;
}

export interface ModelStructureMeta {
  storeys: number;
  atticFloor?: boolean;
  footprintM2: number;
  wallMaterial?: string;
  roofKind?: string;
  basisNote?: string;
}

/**
 * Declared physical material specification for an MV model (docs/model-viewer-materials-guide.md).
 * Kept in physical units so unit-conversion or price calibration never requires editing individual models.
 */
export interface ModelMaterialSpec {
  /** Building shell & fixed internal structure (including floors/stairs/trusses omitted in 3D). */
  structure: PhysicalMaterialBill;
  /** Furniture, fixtures, and artisan tools — tracked separately from `structure`. */
  furnishings?: PhysicalMaterialBill;
  /** Architectural basis recorded during model research. */
  structureMeta: ModelStructureMeta;
}

export type ModelMaterialResolver = (
  variantId: string,
  presentationValues?: Readonly<Record<string, string>>
) => ModelMaterialSpec;

export interface ModelMaterialValuationResult {
  source: "declared" | "estimated";
  structure: MaterialValuationResult;
  furnishings: MaterialValuationResult;
  /** Convenience sum (`structure.totalValueSp + furnishings.totalValueSp`); asset valuation uses `structure` by default. */
  combinedValueSp: number;
  structureMeta?: ModelStructureMeta;
}
