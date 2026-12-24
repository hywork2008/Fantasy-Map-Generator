import { capacityOf } from "./equipment";
import { carbonDioxideBufferKg, habitatRequirements, oxygenBufferKg } from "./requirements";
import type {
  EquipmentId,
  HabitatEvaluation,
  HabitatMode,
  HabitatPlan,
  HabitatResource,
  ResourceBalance
} from "./types";
import {
  BEST_WATER_RECOVERY,
  FRESH_AIR_CUBIC_METERS_PER_HOUR,
  FUEL_KWH_PER_LITER,
  RICH_SOIL_OXYGEN_KG_PER_SQUARE_METER,
  SABATIER_OXYGEN_RECOVERY,
  WATER_PER_OXYGEN
} from "./values";

/** Purification steps in order; each one present lifts the share of used water that comes back (assumption up to ISS). */
export function waterRecovery(equipment: HabitatPlan["equipment"], usedLiters: number): number {
  const biological = capacityOf(equipment, "membrane-bioreactor", "constructed-wetland");
  const polishing = capacityOf(equipment, "reverse-osmosis");
  const treated = Math.min(biological, polishing, usedLiters);
  if (treated <= 0) return 0;
  const efficiency = capacityOf(equipment, "brine-processor") >= usedLiters ? BEST_WATER_RECOVERY : 0.85;
  return (treated / usedLiters) * efficiency;
}

/** How long each resource lasts, from the installed equipment alone. */
export function evaluateHabitat(plan: HabitatPlan, mode: HabitatMode): HabitatEvaluation {
  const { settings, equipment } = plan;
  const need = habitatRequirements(settings);
  const capacity = (...ids: EquipmentId[]) => capacityOf(equipment, ...ids);
  const outside = mode === "supported";

  const soilArea = capacity("sunlit-greenhouse");
  const foodShare = Math.min(1, capacity("led-farm") / need.ledCropArea + soilArea / need.sunlitCropArea);
  const wasteShare = need.cropWasteDryKg
    ? Math.min(1, capacity("composter", "wet-oxidation") / (need.cropWasteDryKg * Math.max(foodShare, 1e-9)))
    : 1;

  const freshAir =
    outside && capacity("filtered-intake") >= settings.occupants * FRESH_AIR_CUBIC_METERS_PER_HOUR - 1e-6;
  const soilOxygen = soilArea * RICH_SOIL_OXYGEN_KG_PER_SQUARE_METER;
  const oxygenDemand = need.oxygenKg + soilOxygen;
  const cropOxygen = need.oxygenKg * Math.min(1, foodShare * Math.max(1, need.cropOxygenShare));
  const electrolysed = Math.min(capacity("electrolyser"), oxygenDemand - cropOxygen);
  const oxygenSupply = freshAir ? oxygenDemand : cropOxygen + electrolysed;

  const carbonDioxideDemand = need.carbonDioxideKg + (soilOxygen * 44) / 32;
  const cropUptake = need.carbonDioxideKg * foodShare;
  const scrubbed = capacity("amine-scrubber", "zeolite-scrubber");
  const carbonDioxideSupply = freshAir ? carbonDioxideDemand : cropUptake + scrubbed;

  const recovery = waterRecovery(equipment, need.domesticWaterLiters);
  const splitOxygen = freshAir ? 0 : electrolysed;
  // Sabatier returns water for the part of the oxygen it wins back from carbon dioxide.
  const reduced = Math.min(splitOxygen, capacity("sabatier-reactor")) * SABATIER_OXYGEN_RECOVERY;
  const splitWater = (splitOxygen - reduced) * WATER_PER_OXYGEN;
  const waterDemand = need.domesticWaterLiters + splitWater;
  const waterSupply = need.domesticWaterLiters * recovery + (outside ? capacity("well") : 0);

  const nutrientDemand = need.nutrientKg * foodShare;
  // Fertilizer comes back from crop waste (over half, BVAD) and, with full water recovery, from urine.
  const nutrientRecovery = wasteShare * (recovery >= 0.95 ? 0.9 : 0.5);

  const generated = capacity("geothermal-plant", "small-reactor");
  const energyDemand = plan.powerKilowatts * 24;
  // Diesel engines breathe outside air, so a sealed hull is left with its batteries.
  const burnable =
    outside && capacity("diesel-generator") >= plan.powerKilowatts - generated
      ? capacity("fuel-tank") * FUEL_KWH_PER_LITER
      : 0;

  // All electricity ends as heat. Sunlit houses shed the sun's heat with their own coolers.
  const heatLoad = plan.powerKilowatts + need.bodyHeatKilowatts;

  const balance = (
    resource: HabitatResource,
    unit: string,
    demand: number,
    supply: number,
    stock: number
  ): ResourceBalance => {
    const covered = demand > 0 ? Math.min(1, supply / demand) : 1;
    const draw = demand * (1 - covered);
    return { resource, unit, demand, covered, stock, enduranceDays: draw > demand * 1e-9 ? stock / draw : null };
  };
  const balances = [
    balance(
      "oxygen",
      "kg",
      oxygenDemand,
      oxygenSupply,
      capacity("oxygen-cylinders") + oxygenBufferKg(plan.airVolumeCubicMeters)
    ),
    balance(
      "carbonDioxide",
      "kg",
      carbonDioxideDemand,
      carbonDioxideSupply,
      capacity("soda-lime-bank") + carbonDioxideBufferKg(plan.airVolumeCubicMeters)
    ),
    balance("water", "L", waterDemand, waterSupply, capacity("water-tank")),
    balance("food", "person-day", settings.occupants, settings.occupants * foodShare, capacity("dry-food-store")),
    balance("nutrients", "kg", nutrientDemand, nutrientDemand * nutrientRecovery, capacity("nutrient-store")),
    balance("energy", "kWh", energyDemand, generated * 24, capacity("battery-bank") + burnable),
    balance("heat", "kW", heatLoad, capacity("ground-heat-loop"), 0)
  ];
  const limited = balances.filter(item => item.enduranceDays !== null);
  const weakest = limited.reduce<ResourceBalance | null>(
    (worst, item) => (!worst || item.enduranceDays! < worst.enduranceDays! ? item : worst),
    null
  );
  const loop = (resource: HabitatResource) => {
    // A habitat without crops has no nutrient loop to close.
    if (resource === "nutrients" && foodShare === 0) return 0;
    return balances.find(item => item.resource === resource)!.covered;
  };
  return {
    mode,
    balances,
    enduranceDays: weakest?.enduranceDays ?? null,
    bottleneck: weakest?.resource ?? null,
    meetsMission: !weakest || weakest.enduranceDays! >= settings.missionDays,
    materialClosure: (loop("oxygen") + loop("carbonDioxide") + loop("water") + loop("food") + loop("nutrients")) / 5
  };
}
