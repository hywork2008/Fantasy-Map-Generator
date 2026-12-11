import { getCarrierCargoSlots } from "./cargoSlot";
import type { ShipbuildingMaterials } from "./shipbuildingMaterials";

/** Shared ship-class catalogue used by Shipbuilding and Economy's tradable ship Goods. */
export interface ShipClassDefinition {
  id: string;
  name: string;
  tier: number;
  techPointsRequired: number;
  buildPointsRequired: number;
  /** Cargo and its packing a hull can load, crew, stores, water and ballast apart. */
  deadweightKg: number;
  /** Hold room left for cargo. */
  holdLiters: number;
  /** Cargo slots (150 kg or 250 L each) the hold takes, from `deadweightKg` and `holdLiters`. */
  cargoCapacitySlots: number;
  /** Number of naval personnel that one completed state hull can sustain. */
  navalCrewCapacity: number;
  /**
   * Bill of materials of one whole hull (docs/plan/ship-value.md §6.2). The build points set how long
   * the yard works on her; the materials follow the hull's size, so a yard draws them in proportion
   * to the points it has worked.
   */
  materials: ShipbuildingMaterials;
  /** Shipwrights' work on one whole hull, person-months (ship-value.md §6.4). */
  shipwrightPersonMonths: number;
  /**
   * "warship" classes are state navy only: never chosen as a merchant hull, a cargo carrier or a
   * shipyard's next tier. Unset means a merchant-capable class.
   */
  role?: "warship";
}

/**
 * Hold room per tonne of deadweight. Ships were measured by the tuns of wine they stowed, and a
 * tun of some 1 t took about 1.4 m³ of hold with the gaps around the casks (docs/plan/goods-
 * physical-units.md §5.4.3).
 */
const HOLD_LITERS_PER_DEADWEIGHT_TONNE = 1400;

/**
 * A sailing hull's materials follow her deadweight (docs/plan/ship-value.md §4.1, §6.2): a tonne
 * takes 2.4 m³ of timber (10 m³ piles), 22 kg of iron (100 kg kegs of nails), 15 kg of rope and
 * cable (450 kg coils), 4 kg of sailcloth with the spare suit (200 kg sets), and every 50 t a
 * 144 kg barrel of tar. Her shipwrights work 20 days a tonne, as the balinger Anne of 120 t did
 * (§3.4), at 25 working days a month.
 *
 * Deadweights sit at the small end of each class (goods-physical-units.md §5.4.3): colonial
 * merchant sloops carried 25-70 t, late caravels 100-150 t, Atlantic galleons 500-1,000 t. The
 * Steamship stands between the 1850s collier John Bowes (about 540 t) and the 1,368 t of the 1870s,
 * after her engine and bunkers.
 */
const SHIP_CLASS_SPECS: readonly Omit<ShipClassDefinition, "holdLiters" | "cargoCapacitySlots">[] = [
  {
    id: "sloop",
    name: "Sloop",
    tier: 0,
    techPointsRequired: 0,
    buildPointsRequired: 10,
    deadweightKg: 50_000,
    navalCrewCapacity: 100,
    materials: { Wood: 12, Nails: 11, Ropes: 1.7, Sails: 1, Tar: 1 },
    shipwrightPersonMonths: 40
  },
  {
    id: "caravel",
    name: "Caravel",
    tier: 1,
    techPointsRequired: 50,
    buildPointsRequired: 25,
    deadweightKg: 100_000,
    navalCrewCapacity: 300,
    materials: { Wood: 24, Nails: 22, Ropes: 3.3, Sails: 2, Tar: 2 },
    shipwrightPersonMonths: 80
  },
  {
    id: "galleon",
    name: "Galleon",
    tier: 2,
    techPointsRequired: 150,
    buildPointsRequired: 60,
    deadweightKg: 500_000,
    navalCrewCapacity: 800,
    materials: { Wood: 120, Nails: 110, Ropes: 17, Sails: 10, Tar: 10 },
    shipwrightPersonMonths: 400
  },
  {
    id: "steamship",
    name: "Steamship",
    tier: 3,
    techPointsRequired: 200,
    buildPointsRequired: 80,
    deadweightKg: 1_000_000,
    navalCrewCapacity: 700,
    // The yard builds her of the sailing hulls' materials: eight times the former ten-point bill,
    // her sixteen sets now an auxiliary rig of 3.2 t. Her engine and iron hull wait for a yard that
    // uses them (ship-value.md §6.7).
    materials: { Wood: 120, Nails: 0, Ropes: 16, Sails: 16, Tar: 8 },
    shipwrightPersonMonths: 800
  },
  {
    // Oared warship of antiquity (trireme / liburnian): independent of the wind, many rowers,
    // little hold and short range (docs/plan/classical-antiquity-historical-period.md §6.6).
    id: "galley",
    name: "Galley",
    tier: 1,
    techPointsRequired: 0,
    buildPointsRequired: 20,
    deadweightKg: 5_400,
    navalCrewCapacity: 200,
    // Her few tonnes of stores say nothing of her size: the Newcastle galley of 1294 cost, rigging
    // apart, about what the 120 t balinger Anne did whole, so her hull takes a 100 t sailing hull's
    // timber, iron and tar, and her one mast a sloop's rope and sail. Some 4,500 days of about 21
    // shipwrights over 41 weeks (ship-value.md §6.2, §6.4).
    materials: { Wood: 24, Nails: 22, Ropes: 1, Sails: 1, Tar: 2 },
    shipwrightPersonMonths: 180,
    role: "warship"
  }
];

export const SHIP_CLASS_DEFINITIONS: readonly ShipClassDefinition[] = SHIP_CLASS_SPECS.map(spec => {
  const holdLiters = Math.round((spec.deadweightKg / 1000) * HOLD_LITERS_PER_DEADWEIGHT_TONNE);
  return { ...spec, holdLiters, cargoCapacitySlots: getCarrierCargoSlots(spec.deadweightKg, holdLiters) };
});

/** Classes merchants and cargo allocation may use (warships excluded). */
export const MERCHANT_SHIP_CLASS_DEFINITIONS: readonly ShipClassDefinition[] = SHIP_CLASS_DEFINITIONS.filter(
  shipClass => shipClass.role !== "warship"
);

/**
 * Shipwrights' day wage as a multiple of the town wage: 4-5 d a day in 1294-97 against 1.25-1.8 d
 * for a farm hand (docs/plan/ship-value.md §3.4, §6.4). The ship goods' values take this default.
 */
export const SHIPWRIGHT_WAGE_MULTIPLE = 3;
