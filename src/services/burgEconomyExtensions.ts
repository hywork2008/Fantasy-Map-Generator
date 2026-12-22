export interface BurgEconomySummary {
  production: string;
  wealth: string;
  treasury: string;
  /** Current annual Grain output from the burg's own cell. */
  cellGrainProduction: string;
  /** Current quarter's total Grain production across the burg's Market territory. */
  marketGrainProduction: string;
  /** Food physically delivered from other markets this quarter, as a share of market need. */
  marketFoodImports: string;
  /** Undelivered part of the Market's requested food reserve replenishment. */
  marketFoodReserveGap: string;
  /** Food held by the Market, expressed in ledger units and months of demand. */
  marketFoodStock: string;
  /**
   * Basic (administration + mining + smelting + trade) and derived service employment demand,
   * in adult-worker points (docs/plan/urban-employment-demand.md §3.1/§3.5). "—" when the
   * economy extension has not yet computed this burg's basicEmploymentSummary (e.g. no basic
   * industry present, or before the first annual reconciliation).
   */
  basicEmploymentDemand: string;
  serviceEmploymentDemand: string;
  /**
   * Housing ledger (docs/plan/urban-housing-system.md): built dwellings / required, gap %.
   * "—" when the burg has no ConstructionOperation (fort, no market, economy disabled).
   */
  dwellings: string;
  housingGap: string;
  /**
   * Estimated new dwellings in the construction pipeline (labor-limited annual throughput).
   * "—" without a construction operation.
   */
  underConstruction: string;
  /** Mason + carpenter workers assigned to this burg (population points). */
  constructionWorkers: string;
  /**
   * Pregnancy observability (PR-P1): pregnant headcount and expected births lower bound / year.
   * "—" when no stock or economy disabled. Does not yet change demography (PR-P2).
   */
  pregnant: string;
  expectedBirths: string;
  /** Settlement value: replacement cost of the houses, walls and citadel, or of a fort. "—" without a construction op. */
  settlementValue: string;
  /**
   * Adult labor ledger (display-only): adults, household care, market residual, focus hint.
   * Multi-line English string for Burg Editor.
   */
  employmentComposition: string;
  /** Market-facing residual adults (points) after care + assigned work. */
  laborResidual: string;
  /** Market unemployment estimate 0–100%. */
  marketUnemployment: string;
  /** Suggested sector to expand when residual is high. */
  employmentFocus: string;
  /**
   * Construction hire-board openings (seats reserved from anonymous macro hire).
   * "—" when no construction operation or no open postings.
   */
  constructionJobs: string;
  /** Commercial short-stay lodging totals. "—" when Economy is disabled, "None" when no facility exists. */
  inns: string;
  /**
   * Urban water / sanitation one-liner (tier, burden, flood, odor).
   * "—" when Economy is disabled or no UrbanWaterSystem exists for the burg.
   */
  waterSanitation: string;
  /** Host civic sanitation score 0–100 derived from UrbanWaterSystem, or "—". */
  sanitationScore: string;
}

export const burgEconomyExtensions: {
  getBurgEconomySummary?: (burgId: number) => BurgEconomySummary | null;
  getBurgSiteEconomy?: (burgId: number) => import("./burgSiteEconomy").BurgSiteEconomy | null;
  /** Approach ledger rows of one burg (Economy `approachTraffic`); kept even under urban morphology. */
  getBurgApproachTraffic?: (burgId: number) => BurgApproachTrafficRow[];
  /** Gate profiles of one burg keyed by approach id (approach-commerce-quarters.md C0). */
  getBurgApproachProfiles?: (burgId: number) => Record<string, import("./approachProfile").ApproachProfile>;
} = {};

export interface BurgApproachTrafficRow {
  approachId: string;
  routeId: number | null;
  cargoSlots: number;
  through: number;
}
