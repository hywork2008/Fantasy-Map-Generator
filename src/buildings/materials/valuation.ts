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
 * Default daily construction wage in SP per person-day (1300 English mixed mason/laborer
 * average ~2.7d/day at £1 ≈ 1.62 SP). Configurable via `ValuationOptions.laborDailyWageSp`.
 */
export const DEFAULT_LABOR_DAILY_WAGE_SP = 0.018;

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
  brick: 1.5, // provisional m3 masonry per wain
  firebrick: 1.5, // provisional m3 masonry per wain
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

export const VALUATION_PROFILES: Readonly<Record<ValuationProfileId, ValuationProfile>> = {
  "castle-site-sourced": {
    id: "castle-site-sourced",
    siteSourcedShare: {
      stone: 0.9,
      lime: 0.9,
      wood: 0.8
    },
    laborDailyWageSp: DEFAULT_LABOR_DAILY_WAGE_SP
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

  for (const [, goodKey] of PHYSICAL_TO_GOOD) {
    const totalUnits = totalFmgUnits[goodKey];
    if (totalUnits === undefined || totalUnits <= 0) continue;
    const shareOverride = options.siteSourcedShare?.[goodKey];
    const siteShare = clamp01(shareOverride ?? profile.siteSourcedShare[goodKey] ?? 0);
    const purchasedUnits = totalUnits * (1 - siteShare);
    if (purchasedUnits > 0) purchasedFmgUnits[goodKey] = purchasedUnits;
    const price =
      options.prices?.[goodKey] ??
      (goodKey === "roofTile" ? options.prices?.brick : undefined) ??
      DEFAULT_FMG_BUILDING_PRICES[goodKey];
    materialsValueSp += purchasedUnits * (Number.isFinite(price) && price > 0 ? price : 0);
  }

  const laborPersonDays = cleanPositive(bill.laborPersonDays);
  const laborValueSp = laborPersonDays * laborDailyWageSp;

  return {
    physical: addPhysicalBills(bill),
    totalFmgUnits,
    purchasedFmgUnits,
    materialsValueSp,
    laborPersonDays,
    laborDailyWageSp,
    laborValueSp,
    totalValueSp: materialsValueSp + laborValueSp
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
