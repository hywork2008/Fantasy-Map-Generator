import type { HabitatSettings } from "./types";
import {
  CARBON_DIOXIDE_BUFFER_FRACTION,
  CROPS,
  FOOD_LOSS,
  LED_EFFICACY,
  LIGHT_DELIVERY,
  MOLES_PER_CUBIC_METER,
  NUTRIENT_KG_PER_DAY,
  OXYGEN_BUFFER_FRACTION,
  REFERENCE_CARBON_DIOXIDE_KG,
  REFERENCE_FOOD_DRY_KG,
  REFERENCE_HEAT_KILOWATTS,
  REFERENCE_KCAL,
  REFERENCE_OXYGEN_KG,
  SUNLIT_KCAL_PER_SQUARE_METER
} from "./values";

export interface HabitatRequirements {
  oxygenKg: number;
  carbonDioxideKg: number;
  foodDryKg: number;
  foodKcal: number;
  domesticWaterLiters: number;
  bodyHeatKilowatts: number;
  nutrientKg: number;
  /** Growing area that feeds everyone, before spare bays. */
  ledCropArea: number;
  sunlitCropArea: number;
  cropLightKilowatts: number;
  /** Water the crops breathe out and the condensers return. */
  transpirationLiters: number;
  /** Straw, leaves and lost food that must be oxidized for carbon and nutrients to come back. */
  cropWasteDryKg: number;
  /** Oxygen left after that oxidation, as a share of what people breathe. */
  cropOxygenShare: number;
}

/** Per-day needs of the whole group; every value grows in proportion to the number of people. */
export function habitatRequirements(settings: HabitatSettings): HabitatRequirements {
  const people = settings.occupants;
  const scale = (people * settings.energyKcalPerDay) / REFERENCE_KCAL;
  const foodKcal = people * settings.energyKcalPerDay;
  const oxygenKg = scale * REFERENCE_OXYGEN_KG;
  let ledCropArea = 0;
  let light = 0;
  let transpirationLiters = 0;
  let wasteGrams = 0;
  let netOxygenGrams = 0;
  for (const crop of CROPS) {
    const harvested = (crop.energyShare * foodKcal) / (1 - FOOD_LOSS);
    const area = harvested / (crop.edibleDry * crop.kcalPerGram);
    ledCropArea += area;
    light += area * crop.light;
    transpirationLiters += area * crop.transpiration;
    wasteGrams += area * (crop.inedibleDry + crop.edibleDry * FOOD_LOSS);
    netOxygenGrams += (area * crop.oxygen * crop.edibleDry * (1 - FOOD_LOSS)) / (crop.edibleDry + crop.inedibleDry);
  }
  return {
    oxygenKg,
    carbonDioxideKg: scale * REFERENCE_CARBON_DIOXIDE_KG,
    foodDryKg: scale * REFERENCE_FOOD_DRY_KG,
    foodKcal,
    domesticWaterLiters: people * settings.domesticWaterLitersPerDay,
    bodyHeatKilowatts: scale * REFERENCE_HEAT_KILOWATTS,
    nutrientKg: (people * settings.energyKcalPerDay * NUTRIENT_KG_PER_DAY) / 2500,
    ledCropArea,
    // Biosphere 2's yield is food eaten, so its losses are already inside.
    sunlitCropArea: foodKcal / SUNLIT_KCAL_PER_SQUARE_METER,
    cropLightKilowatts: (light * 1e6) / 86400 / LED_EFFICACY / LIGHT_DELIVERY / 1000,
    transpirationLiters,
    cropWasteDryKg: wasteGrams / 1000,
    cropOxygenShare: netOxygenGrams / 1000 / oxygenKg
  };
}

/** Carbon dioxide the air can take from 1,000 to 5,000 ppm with every scrubber and crop stopped. */
export function carbonDioxideBufferKg(airVolume: number): number {
  return airVolume * MOLES_PER_CUBIC_METER * CARBON_DIOXIDE_BUFFER_FRACTION * 0.044;
}
/** Oxygen that can be breathed before the air falls from 20.9 % to 19.5 %. */
export function oxygenBufferKg(airVolume: number): number {
  return airVolume * MOLES_PER_CUBIC_METER * OXYGEN_BUFFER_FRACTION * 0.032;
}
