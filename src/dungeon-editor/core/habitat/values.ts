/**
 * Numbers behind the closed-habitat programme. "BVAD" is NASA/TP-2015-218570 Rev2 (2022); "B2" is
 * Nelson & Dempster 1996 on the first Biosphere 2 closure. Values marked "assumption" are design
 * choices without a source and are listed as such in docs/plan/closed-habitat-life-support.md.
 */

/** BVAD table 3-31, one 82 kg crew member at 12.778 MJ (3,054 kcal) a day; scaled by energy intake. */
export const REFERENCE_KCAL = 3054;
export const REFERENCE_OXYGEN_KG = 0.895;
export const REFERENCE_CARBON_DIOXIDE_KG = 1.085;
export const REFERENCE_FOOD_DRY_KG = 0.8;
export const REFERENCE_HEAT_KILOWATTS = 12.426 / 86.4;

export interface Crop {
  id: string;
  /** Share of the food energy. The mix is an assumption; it gives about 95 g protein and 45 g fat. */
  energyShare: number;
  /** BVAD table 4-90, g dry matter per m2 and day. */
  edibleDry: number;
  inedibleDry: number;
  /** Food composition, kcal per g dry matter (rounded). */
  kcalPerGram: number;
  /** BVAD table 4-91, g per m2 and day. */
  oxygen: number;
  /** BVAD table 4-91, kg per m2 and day. */
  transpiration: number;
  /** BVAD table 4-89, mol per m2 and day. */
  light: number;
}

export const CROPS: readonly Crop[] = [
  crop("wheat", 0.27, 20, 30, 3.86, 56, 11.79, 115),
  crop("potato", 0.15, 21.06, 9.03, 3.7, 32.23, 4, 28),
  // The table's dry (24.7) and fresh (51.72 at 71 % water) figures disagree; the lower one is used.
  crop("sweetPotato", 0.15, 15, 10, 3.8, 27.4, 2.88, 28),
  crop("rice", 0.08, 9.07, 21.16, 4.1, 36.55, 3.43, 33),
  crop("soybean", 0.07, 4.54, 6.8, 4.87, 13.91, 4.7, 28),
  crop("peanut", 0.15, 5.63, 16.88, 6.06, 35.84, 2.77, 27),
  crop("dryBean", 0.08, 10, 15, 3.8, 30.67, 2.53, 24),
  crop("vegetables", 0.05, 8, 4, 3, 15, 2.2, 24)
];

function crop(
  id: string,
  energyShare: number,
  edibleDry: number,
  inedibleDry: number,
  kcalPerGram: number,
  oxygen: number,
  transpiration: number,
  light: number
): Crop {
  return { id, energyShare, edibleDry, inedibleDry, kcalPerGram, oxygen, transpiration, light };
}

/** Harvest lost in storage, milling and on plates (assumption; BVAD §4.5.4 reports up to 42 % in one test). */
export const FOOD_LOSS = 0.1;
/** Fixture efficacy in micromol per J (assumption inside the 1.81-3.69 range of listed 2022 fixtures). */
export const LED_EFFICACY = 2.8;
/** BVAD table 4-86, share of emitted light reaching the canopy. */
export const LIGHT_DELIVERY = 0.8;

/** B2: 2,000 m2 gave about 80 % of an eight-person diet of 2,200 kcal. */
export const SUNLIT_KCAL_PER_SQUARE_METER = (0.8 * 2200 * 8) / 2000;
/** B2 footprint, 3.15 acres. */
export const BIOSPHERE2_FOOTPRINT = 12748;
/** Energy Center, 5 million kWh a year in later operation, spread over the footprint. */
export const SUNLIT_KILOWATTS_PER_SQUARE_METER = 5_000_000 / 8760 / BIOSPHERE2_FOOTPRINT;

/** Mol of gas in 1 m3 at 25 C and sea-level pressure. */
export const MOLES_PER_CUBIC_METER = 101325 / (8.314 * 298.15);
/** B2: oxygen fell from 20.9 % to about 14 % of 180,000 m3 in 16 months; 88 kPa at the site is an assumption. */
export const BIOSPHERE2_OXYGEN_DEFICIT_KG_PER_DAY =
  (((88000 * 180000) / (8.314 * 298.15)) * (0.209 - 0.14) * 0.032) / 487;
/** The same loss per m2 of footprint: what rich soil takes from the air beyond the crops' own cycle. */
export const RICH_SOIL_OXYGEN_KG_PER_SQUARE_METER = BIOSPHERE2_OXYGEN_DEFICIT_KG_PER_DAY / BIOSPHERE2_FOOTPRINT;

/** Air limits: carbon dioxide from 1,000 to 5,000 ppm, oxygen from 20.9 % to 19.5 %. */
export const CARBON_DIOXIDE_BUFFER_FRACTION = 0.004;
export const OXYGEN_BUFFER_FRACTION = 0.014;
/** Outside air for one person in normal ventilation, 12.5 cfm. */
export const FRESH_AIR_CUBIC_METERS_PER_HOUR = 21;

/** BVAD §4.14: 90-100 kg of fertilizer salts feed one person for a year. */
export const NUTRIENT_KG_PER_DAY = 95 / 365;
/** ISS total water recovery. */
export const BEST_WATER_RECOVERY = 0.98;
/** ISS Sabatier: about half of the oxygen in carbon dioxide comes back. */
export const SABATIER_OXYGEN_RECOVERY = 0.5;
/** Water split for 1 kg of oxygen (18 / 16). */
export const WATER_PER_OXYGEN = 1.125;

/** Assumptions from here on. */
export const LIVING_HEIGHT = 2.7;
export const LIVING_KILOWATTS_PER_PERSON = 1;
export const COOLING_COP = 4;
export const FUEL_KWH_PER_LITER = 3.3;
export const CIRCULATION_FACTOR = 1.2;
/** Pressure swing taken by the expansion chambers: 10 K and 3 kPa underground; B2's lungs held about 21 %. */
export const EXPANSION_SHARE_UNDERGROUND = 10 / 298 + 3 / 101.3;
export const EXPANSION_SHARE_SUNLIT = 0.21;
