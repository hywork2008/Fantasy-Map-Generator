import type { EquipmentId, EquipmentItem, EquipmentSystem } from "./types";
import { SUNLIT_KILOWATTS_PER_SQUARE_METER } from "./values";

interface EquipmentSpec {
  system: EquipmentSystem;
  /** Capacity of one unit. */
  capacity: number;
  unit: string;
  /** Room taken by one unit, with access. */
  area: number;
  height: number;
  kilowatts: number;
}

const spec = (
  system: EquipmentSystem,
  capacity: number,
  unit: string,
  area: number,
  height = 3,
  kilowatts = 0
): EquipmentSpec => ({ system, capacity, unit, area, height, kilowatts });

/** Module sizes are assumptions for a room programme, not products. Farm power is set by the generator. */
export const EQUIPMENT: Record<EquipmentId, EquipmentSpec> = {
  "living-quarters": spec("living", 1, "person", 0, 2.7),
  "filtered-intake": spec("air", 300, "m3/h", 4, 3, 1.5),
  "soda-lime-bank": spec("air", 100, "kg CO2", 2),
  "amine-scrubber": spec("air", 10, "kg CO2/day", 3, 3, 0.8),
  "zeolite-scrubber": spec("air", 10, "kg CO2/day", 4, 3, 1),
  "oxygen-cylinders": spec("air", 100, "kg O2", 2),
  electrolyser: spec("air", 10, "kg O2/day", 3, 3, 2.9),
  "sabatier-reactor": spec("air", 10, "kg O2/day", 2, 3, 0.3),
  "catalytic-oxidizer": spec("air", 25, "person", 2, 3, 0.5),
  biofilter: spec("air", 25, "person", 10, 3, 0.3),
  "expansion-chamber": spec("air", 100, "m3", 25, 4),
  "water-tank": spec("water", 5000, "L", 2),
  well: spec("water", 20000, "L/day", 6, 3, 1.5),
  "membrane-bioreactor": spec("water", 5000, "L/day", 8, 3, 1),
  "constructed-wetland": spec("water", 5000, "L/day", 125, 3, 0.2),
  "reverse-osmosis": spec("water", 5000, "L/day", 4, 3, 1),
  "brine-processor": spec("water", 5000, "L/day", 3, 3, 0.8),
  "condensate-recovery": spec("water", 10000, "L/day", 5, 3, 1),
  "dry-food-store": spec("food", 100, "person-day", 0.3),
  "led-farm": spec("food", 10, "m2", 5, 4),
  "sunlit-greenhouse": spec("food", 50, "m2", 60, 6, 50 * SUNLIT_KILOWATTS_PER_SQUARE_METER),
  aquaculture: spec("food", 25, "person", 30, 3, 2),
  "food-processing": spec("food", 25, "person", 20, 3, 3),
  "seed-bank": spec("food", 1, "set", 6, 3, 0.3),
  "nutrient-store": spec("food", 100, "kg", 0.2),
  composter: spec("waste", 10, "kg dry/day", 8, 3, 0.2),
  "wet-oxidation": spec("waste", 10, "kg dry/day", 5, 3, 1),
  "sealed-waste-store": spec("waste", 100, "person-day", 0.3),
  "diesel-generator": spec("energy", 100, "kW", 15),
  "fuel-tank": spec("energy", 5000, "L", 3),
  "battery-bank": spec("energy", 500, "kWh", 6),
  "geothermal-plant": spec("energy", 50, "kW", 40, 5),
  "small-reactor": spec("energy", 1000, "kW", 500, 8),
  "ground-heat-loop": spec("energy", 50, "kW", 5, 3),
  workshop: spec("support", 25, "person", 25),
  clinic: spec("support", 25, "person", 20),
  "control-room": spec("support", 1, "set", 20, 3, 1)
};

/** Whole units for the needed capacity; zero need gives no item. */
export function equip(id: EquipmentId, need: number, standby = 0): EquipmentItem[] {
  if (need <= 0) return [];
  const item = EQUIPMENT[id];
  const quantity = Math.ceil(need / item.capacity - 1e-9);
  const floorAreaSquareMeters = (quantity + standby) * item.area;
  return [
    {
      id,
      system: item.system,
      quantity,
      standby,
      unitCapacity: item.capacity,
      capacityUnit: item.unit,
      floorAreaSquareMeters,
      volumeCubicMeters: floorAreaSquareMeters * item.height,
      powerKilowatts: quantity * item.kilowatts
    }
  ];
}

export function capacityOf(equipment: readonly EquipmentItem[], ...ids: EquipmentId[]): number {
  return equipment.reduce((sum, item) => (ids.includes(item.id) ? sum + item.quantity * item.unitCapacity : sum), 0);
}
