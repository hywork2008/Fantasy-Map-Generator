import type { PhysicalMaterialBill } from "./types";
import { addPhysicalBills, scalePhysicalBill } from "./valuation";

export type HouseBuild = "wood" | "stone" | "brick";

/** Person-days to lay a m3 of a house's walls (estimates; a castle's high walls of cut stone take 22.3 and 16). */
export const HOUSE_MASONRY_DAYS_PER_M3 = 8;
export const HOUSE_BRICKWORK_DAYS_PER_M3 = 6;
/** Person-days of the floors, roof and joinery of a house with masonry walls. */
const MASONRY_HOUSE_CARPENTRY_DAYS = 100;
const STONE_WALL_M3 = 35;
const BRICK_WALL_M3 = 25;

/**
 * The standard town house by its walls: two storeys, about 25 m2 of floor each, for a household of 4.5
 * (docs/plan/town-house-valuation-1300.md §4.1, Decisions 1A-3A). All quantities are estimates.
 * Its wood is logs, not Timber: the sawing and framing are in the labour.
 */
export const STANDARD_TOWN_HOUSE_BILLS: Readonly<Record<HouseBuild, Readonly<PhysicalMaterialBill>>> = {
  wood: {
    woodM3: 10,
    stoneKg: 8_000, // footings and sill walls
    limeKg: 270,
    nailsKg: 30,
    ironKg: 10,
    roofTileM2: 31,
    laborPersonDays: 200
  },
  stone: {
    woodM3: 6.5,
    stoneKg: STONE_WALL_M3 * 2_200,
    limeKg: STONE_WALL_M3 * 75,
    nailsKg: 9,
    ironKg: 45,
    roofTileM2: 31,
    laborPersonDays: STONE_WALL_M3 * HOUSE_MASONRY_DAYS_PER_M3 + MASONRY_HOUSE_CARPENTRY_DAYS
  },
  brick: {
    woodM3: 5.5,
    brickM3: BRICK_WALL_M3,
    limeKg: BRICK_WALL_M3 * 90,
    nailsKg: 9,
    ironKg: 35,
    roofTileM2: 31,
    laborPersonDays: BRICK_WALL_M3 * HOUSE_BRICKWORK_DAYS_PER_M3 + MASONRY_HOUSE_CARPENTRY_DAYS
  }
};

/** The bill of an average house of a town that builds in this mix of walls (shares sum to 1). */
export function estimateTownHousePhysicalBill(mix: Readonly<Record<HouseBuild, number>>): PhysicalMaterialBill {
  return addPhysicalBills(
    scalePhysicalBill(STANDARD_TOWN_HOUSE_BILLS.wood, mix.wood),
    scalePhysicalBill(STANDARD_TOWN_HOUSE_BILLS.stone, mix.stone),
    scalePhysicalBill(STANDARD_TOWN_HOUSE_BILLS.brick, mix.brick)
  );
}
