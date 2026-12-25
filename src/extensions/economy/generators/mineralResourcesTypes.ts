import type { RightOwner } from "./rightsOwnershipTypes";
/** Metals extracted as ore; a later smelter operation turns them into ingots. */
export const ORE_COMMODITIES = [
  "iron",
  "copper",
  "tin",
  "lead",
  "silver",
  "gold",
  "chromium",
  "nickel",
  "molybdenum",
  "silicon"
] as const;

export type OreCommodity = (typeof ORE_COMMODITIES)[number];

/**
 * Mineral goods that bypass smelting and remain directly mine-supplied. Not literally all
 * "fuel" (Saltpeter/Sulfur aren't either) — the name predates Phosphate Rock; kept as-is rather
 * than renamed (docs/plan/phosphate-fertilizer-vertical-slice.md §3.2). "bauxite" follows the
 * same convention (docs/plan/electrolytic-industry-vertical-slice.md §3.2), as does "cinnabar"
 * (docs/plan/cinnabar-mercury-vertical-slice.md §3.2) and "crude oil"
 * (docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.2). "natural gas" rides along
 * as crude oil's associated-commodity sibling in the same oilField district
 * (docs/plan/natural-gas-lng-power-generation.md §3.2).
 */
export const FUEL_MINERAL_COMMODITIES = [
  "coal",
  "saltpeter",
  "sulfur",
  "phosphate rock",
  "bauxite",
  "cinnabar",
  "crude oil",
  "natural gas"
] as const;

export type FuelMineralCommodity = (typeof FUEL_MINERAL_COMMODITIES)[number];
export type MineralCommodity = OreCommodity | FuelMineralCommodity;

// Re-exported from core (docs/plan/underground-realm-and-supernatural-areas.md §3.2): the
// underground-realm generator (cave systems / SubterraneanDomain) shares the same geology
// classification, and core generators cannot import from this extension, so the definition lives
// in `generators/geologicalProvinces.ts` and this module re-exports it for existing callers.
import type { GeologicalProvinceKind } from "@/generators/geologicalProvinces";

export type { GeologicalProvinceKind };
export type MineralDistrictType =
  | "bandedIron"
  | "ironSand"
  | "bogIron"
  | "porphyry"
  | "skarn"
  | "polymetallicVein"
  | "mvt"
  | "sedex"
  | "graniteTin"
  | "lodeGold"
  | "placer"
  | "chromite"
  | "nickelLaterite"
  | "molybdenumPorphyry"
  | "quartzVein"
  | "coalSeam"
  | "evaporite"
  | "phosphorite"
  | "laterite"
  | "cinnabarVein"
  | "volcanicSulfur"
  | "oilField";

/**
 * A field sign used by State prospecting. Evidence is generated with the deposit
 * but remains hidden until the survey succeeds; it is not a player-facing map layer.
 */
/**
 * `workedIronSand`: a district known for its iron sand for centuries (docs/plan/iron-production-japan.md §3).
 * `copperOxideOutcrop`: the green and blue oxidised cap (malachite, azurite, gossan) over a shallow copper
 * deposit (docs/plan/mineral-earth-composition.md §4.2).
 */
export type MineralSurveyEvidence =
  | "ironOxideOutcrop"
  | "copperOxideOutcrop"
  | "riverIronSand"
  | "workedIronSand"
  | "bogIron"
  | "magneticAnomaly";

export interface MineralYield {
  /** Recoverable ore reserve; MineOperation maps one tonne to one Economy Good unit. */
  commodity: MineralCommodity;
  reserveTons: number;
  annualCapacityTons: number;
  /** Natural replenishment for renewable deposits such as bog iron. */
  annualRechargeTons?: number;
  /** Maximum standing reserve after natural replenishment. */
  reserveCeilingTons?: number;
}

export interface MineralGeologicalProvince {
  i: number;
  kind: GeologicalProvinceKind;
  /** Pack cell ids classified into this broad, deterministic pseudo-geology. */
  cells: number[];
}

export interface MineralDistrict {
  i: number;
  type: MineralDistrictType;
  provinceId: number;
  cell: number;
  depositIds: number[];
  richness: number;
}

export interface MineralDeposit {
  i: number;
  districtId: number;
  cell: number;
  type: MineralDistrictType;
  primaryCommodity: MineralCommodity;
  commodities: MineralCommodity[];
  yields: MineralYield[];
  richness: number;
  depth: "surface" | "shallow" | "deep";
  /**
   * Persistent 0..1 groundwater ingress pressure derived at generation from annual
   * precipitation and a river on the mine cell. Higher pressure increases the
   * drainage needed to keep a deeper mine productive. Undefined legacy deposits
   * retain the former no-hydrology behaviour until regenerated.
   */
  groundwaterPressure?: number;
  /** Historical field signs which determine how a survey party can find this deposit. */
  surveyEvidence?: MineralSurveyEvidence[];
  /** Primary iron deposit whose weathering or groundwater supplied this secondary site. */
  secondarySourceDepositId?: number;
  accessibility: number;
  discovered: boolean;
  exhausted: boolean;
}

export interface MineOperation {
  i: number;
  depositId: number;
  burgId: number;
  marketId: number;
  workers: number;
  technology: number;
  drainage: number;
  /** Kept in saves and settable by debug commands; no longer scales the mine's output (docs/plan/iron-supply.md §16.5 option I1). */
  fuelAccess: number;
  /**
   * 0..1 EWMA of annual Tools investment coverage, independent of the prospect()-derived
   * `technology` baseline (docs/plan/rural-agtech-investment.md §6.2). Undefined (pre-Phase-2
   * saves, or test fixtures that construct MineOperation directly) is treated as 0.
   */
  toolsInvestmentStock?: number;
  annualOutputTons: Partial<Record<MineralCommodity, number>>;
  /**
   * Price ÷ base value of each good it hires its crew for, by Good id, one entry a production month, the
   * latest last and at most `extractionHiringPriceMonths` long. The annual crew review hires at their mean
   * (`getHiringPriceRatio()`, docs/plan/iron-supply.md §26.11). Undefined is no month yet: the current price.
   */
  priceRatioMonths?: Record<number, number[]>;
  /**
   * Its market's stock and pricing demand (`market.rawGoodDemand`) of each ore it digs, by Good id, one
   * [stock, demand] a production month, the latest last and at most `extractionHiringPriceMonths` long. With
   * `mineHiringBasis` `stockMonths` the annual crew review hires at their months of demand (`getStockMonths()`,
   * docs/plan/iron-supply.md §26.15).
   */
  stockDemandMonths?: Record<number, Array<[number, number]>>;
  active: boolean;
  /**
   * Owner of the mining right, paid the royalty (docs/plan/lords-domain.md §4.3). Undefined until first
   * read, when the state-form default is set (rightsOwnership.ts `getMineOwner`).
   */
  owner?: RightOwner;
  /**
   * Values a debug command pinned (docs/plan/simulation-debug-commands.md §3.3, §5.4). Absent on
   * every mine no debug command touched, so such worlds run and save as before.
   */
  debugPin?: MineDebugPin;
}

export interface MineDebugPin {
  /** Crew kept as is: the annual employment reconcile and re-anchoring leave `workers` alone. */
  workers?: boolean;
  /** Extraction goes on when the market sits at its price floor (`EXTRACTION_UNSOLD_PRICE_RATIO`). */
  ignoreMarketPrice?: boolean;
  /** The town and market `debug.mines.open` was given; re-anchoring leaves them alone. */
  anchor?: boolean;
}
