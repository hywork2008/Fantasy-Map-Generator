import type {
  BuildingGoodKey,
  BuildingMaterialPrices,
  FmgMaterialBill,
  MaterialValuationResult,
  ModelMaterialSpec,
  ModelMaterialValuationResult,
  PhysicalMaterialBill,
  ValuationOptions,
  ValuationProfile,
  ValuationProfileId
} from "./types";

/**
 * English pence of c.1300 to a SP, by the price of wheat (docs/plan/ship-value.md): the rate behind the goods' values,
 * so wages and carting are counted at it too (docs/plan/town-house-valuation-1300.md §4.4, Decision 5A). £1 ≈ 1.95 SP.
 */
export const PENCE_PER_SP = 123;

/**
 * Default daily construction wage in SP per person-day (1300 English mixed mason/laborer average ~2.7d/day).
 * Configurable via `ValuationOptions.laborDailyWageSp`.
 */
export const DEFAULT_LABOR_DAILY_WAGE_SP = 2.7 / PENCE_PER_SP;

/** Default FMG catalog `value` (SP per unit) from `src/extensions/economy/generators/goods-generator.ts`. */
export const DEFAULT_FMG_BUILDING_PRICES: Readonly<BuildingMaterialPrices> = {
  // Bulky building materials at their c.1300 pit and kiln prices (docs/plan/bulk-building-materials-1300.md §4.1).
  stone: 0.08,
  marble: 8,
  lime: 0.02,
  wood: 1,
  timber: 3,
  brick: 0.07,
  firebrick: 6,
  nails: 3,
  ironIngot: 8,
  leadIngot: 7,
  reeds: 0.01,
  ceramics: 3,
  // Roof tiles are not an economy good: a wain of tiles is priced as a wain of Brick (same fired clay, 465 kg).
  roofTile: 0.07,
  glass: 6,
  cloth: 98,
  copperIngot: 8.5,
  tools: 14
};

/**
 * Physical quantity represented by 1 FMG catalog unit (docs/plan/castle-valuation-from-materials.md §2.3).
 * Units match the corresponding field in `PhysicalMaterialBill`.
 */
export const FMG_PHYSICAL_PER_UNIT: Readonly<Record<BuildingGoodKey, number>> = {
  stone: 1_000, // kg per pallet (1 t)
  marble: 1_000, // kg per pallet (1 t)
  lime: 50, // kg per sack
  wood: 10, // m3 per pile (~6.5 t)
  timber: 7.5, // m3 per beam
  brick: 465 / 1_440, // ~0.32 m3 of brickwork per 465 kg wain: 1.44 t of brick a m3 (1.8 t/m3, a fifth of it joints)
  firebrick: 465 / 1_440, // as brick
  nails: 100, // kg per keg
  ironIngot: 1_000, // kg per wagon (1 t)
  leadIngot: 1_000, // kg per wagon (1 t ≈ 1 fother)
  reeds: 25 / 35, // ~0.7143 m2 thatch per 25 kg bundle at 35 kg/m2
  ceramics: 465, // kg of household pottery per wain
  roofTile: 465 / 70, // ~6.6429 m2 of roof tile per 465 kg Brick wain at 70 kg/m2
  glass: 10, // provisional m2 window glass per wain
  cloth: 4_000, // kg per wardrobe bolt
  copperIngot: 1_000, // kg per wagon (1 t)
  tools: 500 // kg per set
};

/** Goods a building site can win for itself instead of buying them. */
export type SiteProcurableGood = "stone" | "lime" | "wood" | "timber" | "brick";

/**
 * Person-days to win one FMG unit on site (docs/plan/castle-valuation-from-materials.md §9.2, Decision 11A):
 * - stone: quarriers were about 12% of Harlech's hands in 1286, 3.2 of the 26 days a m3 of masonry (2.2 t) took;
 * - lime: about 2 days a tonne burned (craftDemandCalibration.ts Lime);
 * - wood: a day a m3 felled, lopped and cross-cut (model, no source found);
 * - timber: its felling and half a month of a pair of sawyers a 7.5 m3 beam (craftDemandCalibration.ts Timber);
 * - brick: the clay's half day and a day of moulding and firing a wain (clayPits.ts, craftDemandCalibration.ts Brick).
 * A good not listed is always bought, whatever its site-sourced share.
 */
export const SITE_PROCUREMENT_DAYS_PER_UNIT: Readonly<Record<SiteProcurableGood, number>> = {
  stone: 3.2 / 2.2,
  lime: 0.05 * 2,
  wood: 10 * 1,
  timber: 7.5 * 1 + 0.5 * (250 / 12),
  brick: 1.5
};

/**
 * Carting a tonne of site-won stone to the walls, in SP: Vale Royal paid 347 pounds in 1278-80 for the carriage of
 * some 35,000 loads (about a tonne each) from a quarry four or five miles off, about 2.35 d a load.
 */
export const SITE_STONE_HAULAGE_SP_PER_TONNE = 2.35 / PENCE_PER_SP;

/**
 * Labor's share of a castle's cost: 60-70% of the cash spent on Edward I's Welsh castles was wages (A. J. Taylor;
 * docs/plan/castle-valuation-from-materials.md §4.2, §9.5 Decision 23A).
 */
export const CASTLE_LABOR_SHARE_OF_TOTAL = 0.65;

function siteProcurementDays(good: BuildingGoodKey): number {
  return SITE_PROCUREMENT_DAYS_PER_UNIT[good as SiteProcurableGood] ?? 0;
}

/**
 * Site-sourced shares of a place from the share (0-1) of its nearby ground that yields building stone and that is
 * wooded. Lime comes with the stone: it is burned from it.
 */
export function getSiteSourcedShare(place: {
  stone: number;
  forest: number;
}): Partial<Record<BuildingGoodKey, number>> {
  const stone = clamp01(place.stone);
  return { stone, lime: stone, wood: clamp01(place.forest) };
}

export const VALUATION_PROFILES: Readonly<Record<ValuationProfileId, ValuationProfile>> = {
  "castle-site-sourced": {
    id: "castle-site-sourced",
    siteSourcedShare: {
      stone: 0.9,
      lime: 0.9,
      wood: 0.8
    },
    laborDailyWageSp: DEFAULT_LABOR_DAILY_WAGE_SP,
    laborShareOfTotal: CASTLE_LABOR_SHARE_OF_TOTAL
  },
  "urban-market": {
    id: "urban-market",
    siteSourcedShare: {},
    laborDailyWageSp: DEFAULT_LABOR_DAILY_WAGE_SP
  }
};

const PHYSICAL_KEYS: readonly (keyof PhysicalMaterialBill)[] = [
  "stoneKg",
  "marbleKg",
  "limeKg",
  "woodM3",
  "timberM3",
  "brickM3",
  "firebrickM3",
  "nailsKg",
  "ironKg",
  "leadKg",
  "reedsM2",
  "ceramicsKg",
  "roofTileM2",
  "glassM2",
  "clothKg",
  "copperKg",
  "toolsKg",
  "earthworkM3",
  "laborPersonDays"
];

const PHYSICAL_TO_GOOD: readonly (readonly [keyof PhysicalMaterialBill, BuildingGoodKey])[] = [
  ["stoneKg", "stone"],
  ["marbleKg", "marble"],
  ["limeKg", "lime"],
  ["woodM3", "wood"],
  ["timberM3", "timber"],
  ["brickM3", "brick"],
  ["firebrickM3", "firebrick"],
  ["nailsKg", "nails"],
  ["ironKg", "ironIngot"],
  ["leadKg", "leadIngot"],
  ["reedsM2", "reeds"],
  ["ceramicsKg", "ceramics"],
  ["roofTileM2", "roofTile"],
  ["glassM2", "glass"],
  ["clothKg", "cloth"],
  ["copperKg", "copperIngot"],
  ["toolsKg", "tools"]
];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function cleanPositive(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function cleanNonNegative(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Sums any number of Layer 1 physical bills into a new bill, omitting zero entries. */
export function addPhysicalBills(...bills: readonly (PhysicalMaterialBill | undefined)[]): PhysicalMaterialBill {
  const out: PhysicalMaterialBill = {};
  for (const key of PHYSICAL_KEYS) {
    let sum = 0;
    for (const bill of bills) {
      if (!bill) continue;
      sum += cleanPositive(bill[key]);
    }
    if (sum > 0) out[key] = sum;
  }
  return out;
}

/** Scales every entry in a Layer 1 physical bill by a non-negative factor. */
export function scalePhysicalBill(bill: PhysicalMaterialBill, factor: number): PhysicalMaterialBill {
  if (!Number.isFinite(factor) || factor <= 0) return {};
  const out: PhysicalMaterialBill = {};
  for (const key of PHYSICAL_KEYS) {
    const value = cleanPositive(bill[key]) * factor;
    if (value > 0) out[key] = value;
  }
  return out;
}

/** Layer 1 -> Layer 2 pure physical conversion into FMG catalog trade units. */
export function physicalToFmgUnits(bill: PhysicalMaterialBill): FmgMaterialBill {
  const out: FmgMaterialBill = {};
  for (const [physicalKey, goodKey] of PHYSICAL_TO_GOOD) {
    const quantity = cleanPositive(bill[physicalKey]);
    if (quantity <= 0) continue;
    out[goodKey] = quantity / FMG_PHYSICAL_PER_UNIT[goodKey];
  }
  return out;
}

function resolveProfile(
  profileOption: ValuationOptions["profile"],
  defaultProfileId: ValuationProfileId
): ValuationProfile {
  if (!profileOption) return VALUATION_PROFILES[defaultProfileId];
  if (typeof profileOption === "string") return VALUATION_PROFILES[profileOption];
  return profileOption;
}

/**
 * Evaluates a Layer 1 physical material bill into Layer 2 FMG units and SP value.
 * What the site wins itself is worth its labour and carting; what it buys, the price and the freight
 * (docs/plan/castle-valuation-from-materials.md §9.2, Decision 11A). `bill.laborPersonDays` is the building alone.
 * Re-calling with a different `laborDailyWageSp` or `prices` recalculates SP directly without geometry work.
 */
export function evaluatePhysicalBill(
  bill: PhysicalMaterialBill,
  options: ValuationOptions = {},
  defaultProfileId: ValuationProfileId = "castle-site-sourced"
): MaterialValuationResult {
  const profile = resolveProfile(options.profile, defaultProfileId);
  const laborDailyWageSp =
    typeof options.laborDailyWageSp === "number" &&
    Number.isFinite(options.laborDailyWageSp) &&
    options.laborDailyWageSp >= 0
      ? options.laborDailyWageSp
      : profile.laborDailyWageSp;

  const totalFmgUnits = physicalToFmgUnits(bill);
  const purchasedFmgUnits: FmgMaterialBill = {};
  let materialsValueSp = 0;
  let siteProcurementPersonDays = 0;
  let siteHaulageValueSp = 0;

  for (const [, goodKey] of PHYSICAL_TO_GOOD) {
    const totalUnits = totalFmgUnits[goodKey];
    if (totalUnits === undefined || totalUnits <= 0) continue;
    const shareOverride = options.siteSourcedShare?.[goodKey];
    const daysPerUnit = siteProcurementDays(goodKey);
    const siteShare = daysPerUnit > 0 ? clamp01(shareOverride ?? profile.siteSourcedShare[goodKey] ?? 0) : 0;
    siteProcurementPersonDays += totalUnits * siteShare * daysPerUnit;
    if (goodKey === "stone")
      siteHaulageValueSp +=
        totalUnits * siteShare * cleanNonNegative(options.siteStoneHaulageSpPerTonne, SITE_STONE_HAULAGE_SP_PER_TONNE);
    const purchasedUnits = totalUnits * (1 - siteShare);
    if (purchasedUnits > 0) purchasedFmgUnits[goodKey] = purchasedUnits;
    const price =
      options.prices?.[goodKey] ??
      (goodKey === "roofTile" ? options.prices?.brick : undefined) ??
      DEFAULT_FMG_BUILDING_PRICES[goodKey];
    const freight =
      options.freightSpPerUnit?.[goodKey] ?? (goodKey === "roofTile" ? options.freightSpPerUnit?.brick : undefined);
    materialsValueSp += purchasedUnits * (cleanPositive(price) + cleanPositive(freight));
  }

  const constructionPersonDays = cleanPositive(bill.laborPersonDays);
  const laborPersonDays = constructionPersonDays + siteProcurementPersonDays;
  const laborValueSp = laborPersonDays * laborDailyWageSp;
  const listedValueSp = materialsValueSp + siteHaulageValueSp + laborValueSp;
  const laborShare = options.laborShareOfTotal ?? profile.laborShareOfTotal ?? 1;
  const siteOverheadValueSp =
    laborShare > 0 && laborShare < 1 ? Math.max(0, laborValueSp / laborShare - listedValueSp) : 0;

  return {
    physical: addPhysicalBills(bill),
    totalFmgUnits,
    purchasedFmgUnits,
    materialsValueSp,
    siteHaulageValueSp,
    siteOverheadValueSp,
    constructionPersonDays,
    siteProcurementPersonDays,
    laborPersonDays,
    laborDailyWageSp,
    laborValueSp,
    totalValueSp: listedValueSp + siteOverheadValueSp
  };
}

/**
 * Evaluates an MV `ModelMaterialSpec`, keeping `structure` and `furnishings` strictly separate.
 */
export function evaluateModelMaterialSpec(
  spec: ModelMaterialSpec,
  options: ValuationOptions = {}
): ModelMaterialValuationResult {
  const structure = evaluatePhysicalBill(spec.structure, options, "urban-market");
  const furnishings = evaluatePhysicalBill(spec.furnishings ?? {}, options, "urban-market");
  return {
    source: "declared",
    structure,
    furnishings,
    combinedValueSp: structure.totalValueSp + furnishings.totalValueSp,
    structureMeta: spec.structureMeta
  };
}

/**
 * Validates a declared `ModelMaterialSpec` for unit tests (docs/model-viewer-materials-guide.md §6).
 * Returns an empty array when valid, or human-readable problem descriptions.
 */
export function validateModelMaterialSpec(spec: ModelMaterialSpec, expectedFootprintM2?: number): string[] {
  const problems: string[] = [];

  const checkBill = (label: string, bill: PhysicalMaterialBill | undefined) => {
    if (!bill) return;
    for (const [key, raw] of Object.entries(bill)) {
      if (raw === undefined) continue;
      if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
        problems.push(`${label}.${key} must be a finite non-negative number (got ${String(raw)})`);
      }
    }
  };

  checkBill("structure", spec.structure);
  checkBill("furnishings", spec.furnishings);

  const meta = spec.structureMeta;
  if (!Number.isFinite(meta.storeys) || meta.storeys < 1) {
    problems.push(`structureMeta.storeys must be >= 1 (got ${String(meta.storeys)})`);
  }
  if (!Number.isFinite(meta.footprintM2) || meta.footprintM2 <= 0) {
    problems.push(`structureMeta.footprintM2 must be > 0 (got ${String(meta.footprintM2)})`);
  }
  if (
    expectedFootprintM2 !== undefined &&
    Number.isFinite(expectedFootprintM2) &&
    expectedFootprintM2 > 0 &&
    Number.isFinite(meta.footprintM2) &&
    meta.footprintM2 > 0
  ) {
    const ratio = meta.footprintM2 / expectedFootprintM2;
    if (ratio < 0.7 || ratio > 1.3) {
      problems.push(
        `structureMeta.footprintM2 (${meta.footprintM2}) diverges from expected envelope area (${expectedFootprintM2})`
      );
    }
  }

  return problems;
}
