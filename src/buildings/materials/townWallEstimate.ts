import type { HistoricalPeriod } from "@/types/historicalPeriod";
import { EARTHWORK_PER_M3, MASONRY_PER_M3 } from "./castleValuation";
import { estimateFortPhysicalBill } from "./fortEstimate";
import type { PhysicalMaterialBill } from "./types";
import { addPhysicalBills, scalePhysicalBill } from "./valuation";

/** People from which a town's wall is stone; a smaller town has a bank, a ditch and a palisade. */
export const TOWN_WALL_STONE_MIN_PEOPLE = 1_500;

export type TownWallMaterial = "stone" | "wood";

export function townWallMaterial(people: number): TownWallMaterial {
  return people >= TOWN_WALL_STONE_MIN_PEOPLE ? "stone" : "wood";
}

/**
 * Person-days to build a m3 of a town's stone wall, its stone won apart. At 10 the walls of Caernarfon (734 m,
 * 1283-92) come to the 3,500 pounds they cost; a castle's 22.3 would make them 1.9 times that
 * (docs/plan/town-wall-valuation-1300.md §4.1, Decision 3A).
 */
export const TOWN_WALL_MASONRY_DAYS_PER_M3 = 10;

/** The standard stone wall (estimates): the curtain's section, a tower open to the town, a gate. */
const CURTAIN_M3_PER_METER = 8.5 * 1.8;
const TOWER_SPACING_METERS = 60;
const TOWER_M3 = 300;
const GATE_M3 = 600;
const GATES = 3;

/** The bank and ditch (some 8 m wide, 2.5 m deep) and the palisade's logs, a metre of wall; a timber gate. */
const BANK_AND_DITCH_M3_PER_METER = 12;
const PALISADE_WOOD_M3_PER_METER = 0.7;
const PALISADE_DAYS_PER_M3 = 8;
const TIMBER_GATE: Readonly<PhysicalMaterialBill> = { woodM3: 15, ironKg: 50, laborPersonDays: 120 };

/** Layer 1 bill of a town's wall of this length; towers and gates may be given where they are known. */
export function estimateTownWallPhysicalBill(
  lengthMeters: number,
  material: TownWallMaterial,
  { towers = lengthMeters / TOWER_SPACING_METERS, gates = GATES }: { towers?: number; gates?: number } = {}
): PhysicalMaterialBill {
  if (!Number.isFinite(lengthMeters) || lengthMeters <= 0) return {};
  if (material === "stone") {
    return scalePhysicalBill(
      { ...MASONRY_PER_M3, laborPersonDays: TOWN_WALL_MASONRY_DAYS_PER_M3 },
      lengthMeters * CURTAIN_M3_PER_METER + towers * TOWER_M3 + gates * GATE_M3
    );
  }
  const palisadeM3 = lengthMeters * PALISADE_WOOD_M3_PER_METER;
  return addPhysicalBills(
    scalePhysicalBill(EARTHWORK_PER_M3, lengthMeters * BANK_AND_DITCH_M3_PER_METER),
    { woodM3: palisadeM3, laborPersonDays: palisadeM3 * PALISADE_DAYS_PER_M3 },
    scalePhysicalBill(TIMBER_GATE, gates)
  );
}

/**
 * Mirrors City Editor's automatic castle: small in a town of up to this radius, else standard, with the people each
 * quarters (`EXPECTED_CASTLE_QUARTERS`), kept here so that materials stay free of its imports.
 */
const SMALL_CITADEL_MAX_TOWN_RADIUS_METERS = 120;
export const CITADEL_QUARTERS = { small: 90, standard: 225 } as const;

/** Layer 1 bill of a town's citadel: the fort of the people it quarters (Decision 5A). */
export function estimateCitadelPhysicalBill(
  townRadiusMeters: number,
  period: HistoricalPeriod | undefined
): PhysicalMaterialBill {
  const size = townRadiusMeters <= SMALL_CITADEL_MAX_TOWN_RADIUS_METERS ? "small" : "standard";
  return estimateFortPhysicalBill(CITADEL_QUARTERS[size], period);
}
