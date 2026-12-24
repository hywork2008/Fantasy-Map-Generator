/** Closed-habitat programme: what a sealed facility needs before any floor plan is drawn (docs/plan/closed-habitat-life-support.md). */

/** Ordered from single-use stores to full material closure. */
export const HABITAT_GRADES = ["stockpile", "recycling", "hybrid", "biosphere"] as const;
export type HabitatGrade = (typeof HABITAT_GRADES)[number];

/** "sealed": nothing crosses the hull. "supported": filtered outside air and a well may be used. */
export type HabitatMode = "sealed" | "supported";

export interface HabitatSettings {
  seed: string;
  grade: HabitatGrade;
  occupants: number;
  missionDays: number;
  energyKcalPerDay: number;
  domesticWaterLitersPerDay: number;
  livingAreaSquareMeters: number;
}

export type EquipmentSystem = "living" | "air" | "water" | "food" | "waste" | "energy" | "support";

export type EquipmentId =
  | "living-quarters"
  | "filtered-intake"
  | "soda-lime-bank"
  | "amine-scrubber"
  | "zeolite-scrubber"
  | "oxygen-cylinders"
  | "electrolyser"
  | "sabatier-reactor"
  | "catalytic-oxidizer"
  | "biofilter"
  | "expansion-chamber"
  | "water-tank"
  | "well"
  | "membrane-bioreactor"
  | "constructed-wetland"
  | "reverse-osmosis"
  | "brine-processor"
  | "condensate-recovery"
  | "dry-food-store"
  | "led-farm"
  | "sunlit-greenhouse"
  | "aquaculture"
  | "food-processing"
  | "seed-bank"
  | "nutrient-store"
  | "composter"
  | "wet-oxidation"
  | "sealed-waste-store"
  | "diesel-generator"
  | "fuel-tank"
  | "battery-bank"
  | "geothermal-plant"
  | "small-reactor"
  | "ground-heat-loop"
  | "workshop"
  | "clinic"
  | "control-room";

export interface EquipmentItem {
  id: EquipmentId;
  system: EquipmentSystem;
  /** Running units; the evaluation counts only these. */
  quantity: number;
  /** Extra units that take over after a failure. */
  standby: number;
  unitCapacity: number;
  capacityUnit: string;
  floorAreaSquareMeters: number;
  volumeCubicMeters: number;
  powerKilowatts: number;
}

export interface HabitatPlan {
  version: 1;
  settings: HabitatSettings;
  equipment: EquipmentItem[];
  /** Sum of rooms plus circulation. */
  floorAreaSquareMeters: number;
  airVolumeCubicMeters: number;
  powerKilowatts: number;
}

export const HABITAT_RESOURCES = ["oxygen", "carbonDioxide", "water", "food", "nutrients", "energy", "heat"] as const;
export type HabitatResource = (typeof HABITAT_RESOURCES)[number];

export interface ResourceBalance {
  resource: HabitatResource;
  unit: string;
  /** Per day, whole facility. */
  demand: number;
  /** Part of the demand met by a loop or a lasting source, 0 to 1. */
  covered: number;
  stock: number;
  /** null: lasts as long as the equipment does. */
  enduranceDays: number | null;
}

export interface HabitatEvaluation {
  mode: HabitatMode;
  balances: ResourceBalance[];
  enduranceDays: number | null;
  bottleneck: HabitatResource | null;
  meetsMission: boolean;
  /** Mean covered share of oxygen, carbon dioxide, water, food and nutrients; only "sealed" measures the loops. */
  materialClosure: number;
}
