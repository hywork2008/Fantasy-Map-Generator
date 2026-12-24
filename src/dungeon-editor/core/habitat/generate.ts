import { makeRng } from "@/dungeon-editor/core/gen/prng";
import { equip } from "./equipment";
import { waterRecovery } from "./evaluate";
import { habitatRequirements } from "./requirements";
import { type EquipmentItem, HABITAT_GRADES, type HabitatGrade, type HabitatPlan, type HabitatSettings } from "./types";
import {
  CIRCULATION_FACTOR,
  COOLING_COP,
  EXPANSION_SHARE_SUNLIT,
  EXPANSION_SHARE_UNDERGROUND,
  FRESH_AIR_CUBIC_METERS_PER_HOUR,
  FUEL_KWH_PER_LITER,
  LIVING_HEIGHT,
  LIVING_KILOWATTS_PER_PERSON,
  RICH_SOIL_OXYGEN_KG_PER_SQUARE_METER,
  SABATIER_OXYGEN_RECOVERY,
  WATER_PER_OXYGEN
} from "./values";

export const DEFAULT_HABITAT_SETTINGS: HabitatSettings = {
  seed: "habitat-1",
  grade: "biosphere",
  occupants: 8,
  missionDays: 730,
  energyKcalPerDay: 2500,
  domesticWaterLitersPerDay: 50,
  livingAreaSquareMeters: 35
};

type Range = readonly [number, number];
export const HABITAT_LIMITS = {
  occupants: [1, 1000],
  missionDays: [1, 36500],
  energyKcalPerDay: [1500, 4000],
  domesticWaterLitersPerDay: [5, 300],
  livingAreaSquareMeters: [5, 200]
} as const satisfies Partial<Record<keyof HabitatSettings, Range>>;

interface GradeProfile {
  /** Installed growing capacity over the area that feeds everyone. */
  crops: Range;
  /** Stores, as a share of what the mission would use up. */
  foodStock: Range;
  waterStock: Range;
  fuelStock: Range;
  /** Lasting power over the load. */
  generation: Range;
  /** Days of oxygen cylinders and soda lime with the hull closed. */
  sealedDays: Range;
  regeneratesAir: boolean;
  recyclesWater: boolean;
  /** Processes brine and crop waste. */
  closesResidue: boolean;
  wellChance: number;
}

/** Each lower grade is the full biosphere with loops taken out and stores put in their place. */
export const GRADE_PROFILES: Record<HabitatGrade, GradeProfile> = {
  stockpile: {
    crops: [0, 0.03],
    foodStock: [0.8, 1.2],
    waterStock: [0.05, 0.4],
    fuelStock: [0.05, 0.3],
    generation: [0, 0],
    sealedDays: [1, 14],
    regeneratesAir: false,
    recyclesWater: false,
    closesResidue: false,
    wellChance: 0.7
  },
  recycling: {
    crops: [0.02, 0.1],
    foodStock: [0.9, 1.2],
    waterStock: [0.7, 1.2],
    fuelStock: [0.3, 1],
    generation: [0.4, 1.1],
    sealedDays: [14, 60],
    regeneratesAir: true,
    recyclesWater: true,
    closesResidue: false,
    wellChance: 0.5
  },
  hybrid: {
    crops: [0.3, 0.75],
    foodStock: [0.9, 1.2],
    waterStock: [1, 1.5],
    fuelStock: [0.5, 1],
    generation: [0.8, 1.2],
    sealedDays: [30, 90],
    regeneratesAir: true,
    recyclesWater: true,
    closesResidue: true,
    wellChance: 0.3
  },
  biosphere: {
    crops: [1.15, 1.35],
    foodStock: [0, 0],
    waterStock: [1.2, 1.5],
    fuelStock: [0, 0],
    generation: [1.15, 1.4],
    sealedDays: [60, 120],
    regeneratesAir: true,
    recyclesWater: true,
    closesResidue: true,
    wellChance: 0
  }
};

export function validateHabitatSettings(settings: HabitatSettings): Array<keyof HabitatSettings> {
  const bad: Array<keyof HabitatSettings> = [];
  if (!settings.seed || settings.seed.length > 128) bad.push("seed");
  if (!HABITAT_GRADES.includes(settings.grade)) bad.push("grade");
  for (const [key, [min, max]] of Object.entries(HABITAT_LIMITS) as Array<[keyof typeof HABITAT_LIMITS, Range]>) {
    const value = settings[key];
    if (!Number.isFinite(value) || value < min || value > max) bad.push(key);
  }
  if (!Number.isInteger(settings.occupants) && !bad.includes("occupants")) bad.push("occupants");
  return bad;
}

/** A random equipment list for the grade: technologies, spare units and store sizes vary with the seed. */
export function generateHabitat(settings: HabitatSettings): HabitatPlan {
  const invalid = validateHabitatSettings(settings);
  if (invalid.length) throw new Error(`Invalid habitat settings: ${invalid.join(", ")}`);
  const profile = GRADE_PROFILES[settings.grade];
  const full = settings.grade === "biosphere";
  // A stream per topic: changing one choice does not reshuffle the others.
  const stream = (topic: string) => makeRng(`${settings.seed}:habitat:${topic}`);
  const between = (topic: string, [min, max]: Range) => min + stream(topic)() * (max - min);
  const chance = (topic: string, probability: number) => stream(topic)() < probability;
  const need = habitatRequirements(settings);
  const people = settings.occupants;
  const spare = full || chance("spares", 0.4) ? 1 : 0;

  const equipment: EquipmentItem[] = [];
  const add = (...groups: EquipmentItem[][]) => equipment.push(...groups.flat());

  const livingArea = people * settings.livingAreaSquareMeters;
  add([
    {
      ...equip("living-quarters", people)[0],
      floorAreaSquareMeters: livingArea,
      volumeCubicMeters: livingArea * LIVING_HEIGHT,
      powerKilowatts: people * LIVING_KILOWATTS_PER_PERSON
    }
  ]);

  // Food: lamps in stacked beds, or soil under glass (never in a bunker) that needs far more ground.
  const crops = between("crops", profile.crops);
  const sunlit = full && chance("sunlit", 0.35);
  const cropArea = crops * (sunlit ? need.sunlitCropArea : need.ledCropArea);
  const farm = equip(sunlit ? "sunlit-greenhouse" : "led-farm", crops < 0.01 ? 0 : cropArea);
  if (farm.length && !sunlit) {
    const planted = farm[0].quantity * farm[0].unitCapacity;
    // Lamps run for the area that is eaten; bays beyond it stay in reserve.
    farm[0].powerKilowatts = need.cropLightKilowatts * Math.min(1, planted / need.ledCropArea);
  }
  add(farm);
  const planted = farm.length ? farm[0].quantity * farm[0].unitCapacity : 0;
  const foodShare = Math.min(1, planted / (sunlit ? need.sunlitCropArea : need.ledCropArea));
  const reserveDays = full ? between("foodReserve", [180, 365]) : 0;
  add(
    equip(
      "dry-food-store",
      people * (reserveDays + settings.missionDays * (1 - foodShare) * between("foodStock", profile.foodStock))
    )
  );
  if (foodShare >= 0.25) {
    add(equip("food-processing", people * foodShare), equip("seed-bank", 1));
    if (full || chance("aquaculture", 0.5)) add(equip("aquaculture", people));
  }

  // Air: crops first, machines for the rest and as a full backup.
  const soilOxygen = sunlit ? planted * RICH_SOIL_OXYGEN_KG_PER_SQUARE_METER : 0;
  if (!full) add(equip("filtered-intake", people * FRESH_AIR_CUBIC_METERS_PER_HOUR, spare));
  const oxygenRate = need.oxygenKg + soilOxygen;
  if (profile.regeneratesAir) {
    const carbonDioxideRate = need.carbonDioxideKg + (soilOxygen * 44) / 32;
    add(
      equip(chance("scrubber", 0.5) ? "amine-scrubber" : "zeolite-scrubber", carbonDioxideRate, spare),
      equip("electrolyser", oxygenRate, spare)
    );
    if (full || chance("sabatier", 0.6)) add(equip("sabatier-reactor", oxygenRate));
  }
  const sealedDays = between("sealedDays", profile.sealedDays);
  add(
    equip("oxygen-cylinders", need.oxygenKg * sealedDays),
    equip("soda-lime-bank", need.carbonDioxideKg * (profile.regeneratesAir ? Math.min(sealedDays, 14) : sealedDays))
  );
  if (profile.regeneratesAir) add(equip(chance("trace", 0.5) ? "catalytic-oxidizer" : "biofilter", people, spare));

  // Water.
  const used = need.domesticWaterLiters;
  if (profile.recyclesWater) {
    add(
      equip(full && chance("wetland", 0.5) ? "constructed-wetland" : "membrane-bioreactor", used, spare),
      equip("reverse-osmosis", used, spare)
    );
    if (profile.closesResidue) add(equip("brine-processor", used, spare));
  }
  if (planted) add(equip("condensate-recovery", need.transpirationLiters * foodShare, spare));
  if (chance("well", profile.wellChance)) add(equip("well", used));
  const splitOxygen = profile.regeneratesAir ? Math.max(0, oxygenRate - need.oxygenKg * foodShare) : 0;
  const hasSabatier = equipment.some(item => item.id === "sabatier-reactor");
  const waterDraw =
    used * (1 - waterRecovery(equipment, used)) +
    splitOxygen * WATER_PER_OXYGEN * (hasSabatier ? 1 - SABATIER_OXYGEN_RECOVERY : 1);
  add(
    equip(
      "water-tank",
      // Two weeks without treatment, three days of crop water, and the loss over the mission.
      waterDraw * settings.missionDays * between("waterStock", profile.waterStock) +
        (profile.recyclesWater ? used * 14 + need.transpirationLiters * foodShare * 3 : 0)
    )
  );

  // Residue.
  if (planted && profile.closesResidue) {
    const wasteRate = need.cropWasteDryKg * foodShare * 1.1;
    add(equip(chance("waste", 0.5) ? "composter" : "wet-oxidation", wasteRate, spare));
  }
  if (!profile.closesResidue) add(equip("sealed-waste-store", people * settings.missionDays));
  if (planted) {
    const recovery = profile.closesResidue ? 0.9 : 0;
    add(equip("nutrient-store", need.nutrientKg * foodShare * (1 - recovery) * settings.missionDays * 1.2));
  }

  add(equip("control-room", 1), equip("workshop", people), equip("clinic", people));

  // The hull breathes with weather and temperature; Biosphere 2 needed two "lungs" for that.
  const roomVolume = () => equipment.reduce((sum, item) => sum + item.volumeCubicMeters, 0);
  if (profile.regeneratesAir)
    add(equip("expansion-chamber", roomVolume() * (sunlit ? EXPANSION_SHARE_SUNLIT : EXPANSION_SHARE_UNDERGROUND)));

  // Energy last: it carries everything above and its own cooling.
  const load = equipment.reduce((sum, item) => sum + item.powerKilowatts, 0);
  const cooling = (load + need.bodyHeatKilowatts) / COOLING_COP;
  const power = load + cooling;
  const generation = between("generation", profile.generation) * power;
  if (generation > 0) {
    const reactor = generation >= 700 && chance("reactor", 0.5);
    add(equip(reactor ? "small-reactor" : "geothermal-plant", generation, spare));
  }
  add(equip("battery-bank", power * between("battery", full ? [24, 72] : [6, 24])));
  if (!full) {
    const lacking = Math.max(0, power - generation);
    add(
      equip("diesel-generator", power, 1),
      equip(
        "fuel-tank",
        ((lacking || power * 0.05) * 24 * settings.missionDays * between("fuelStock", profile.fuelStock)) /
          FUEL_KWH_PER_LITER
      )
    );
  }
  const heatLoop = equip("ground-heat-loop", power + need.bodyHeatKilowatts, spare);
  heatLoop[0].powerKilowatts = cooling;
  add(heatLoop);

  return {
    version: 1,
    settings: { ...settings },
    equipment,
    floorAreaSquareMeters: equipment.reduce((sum, item) => sum + item.floorAreaSquareMeters, 0) * CIRCULATION_FACTOR,
    airVolumeCubicMeters: roomVolume(),
    powerKilowatts: power
  };
}
