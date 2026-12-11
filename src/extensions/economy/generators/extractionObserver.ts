/**
 * Read-only tap on the monthly work of the mines and smelters (docs/plan/shipyard-nails-supply.md
 * §5): for each works, the gate each of its outputs stopped at and what it put on the market. The
 * saved records keep only a mine's yearly output (`annualOutputTons`), which cannot tell a mine that
 * stood for want of crew from one that stopped because its ore would not sell. Measurement scripts
 * install it; with no observer the works do no extra work and the simulation is the same.
 */

/** Why a mine's output of one commodity did or did not reach its market this month. */
export type MineYieldGate =
  /** Mined and put on the market. */
  | "ok"
  /** The commodity has no enabled good. */
  | "noGood"
  /** The deposit has none of it left. */
  | "noReserve"
  /** Its market price is at or below the unsold ratio (`EXTRACTION_UNSOLD_PRICE_RATIO`). */
  | "unsoldPrice"
  /** A modern commodity with no demand in its market and stock on hand. */
  | "modernNoDemand"
  /** The works extracted nothing (extraction factor 0) or the market took none. */
  | "nothingSupplied";

export interface MineMonthObservation {
  mineId: number;
  depositId: number;
  marketId: number;
  burgId: number;
  /** Set when the mine did not work at all this month. */
  stoppedBy?: "noDeposit" | "exhausted" | "inactive";
  workers?: number;
  requiredWorkers?: number;
  /**
   * The factors `getMineExtractionFactor()` multiplies, steam drainage included. `fuelAccess` is the
   * site's value, no longer a factor (docs/plan/iron-supply.md §16.5 option I1). `accessibility` is the
   * factor applied: 1 when the mine pays its carting instead (`fmg-mine-haulage-freight`, §21).
   */
  factors?: {
    workers: number;
    technology: number;
    investment: number;
    drainage: number;
    fuelAccess: number;
    accessibility: number;
  };
  extractionFactor?: number;
  /** Kilometres the mine carts its output to its town; 0 with `fmg-mine-haulage-freight` off. */
  haulageKm?: number;
  /** `priceRatio` is the pithead ratio, net of that carting (`getMineHeadPriceRatio`). */
  yields: {
    commodity: string;
    goodId?: number;
    gate: MineYieldGate;
    priceRatio?: number;
    requestedUnits?: number;
    suppliedUnits?: number;
  }[];
}

/** Why a smelter's ore of one commodity was or was not smelted this month. */
export type SmelterOreGate =
  | "ok"
  /** The ore or its ingot has no enabled good. */
  | "noGood"
  /** A modern alloy whose ingot does not sell or has no demand. */
  | "unsoldModern"
  /** No ingot of the deposit sells: the ore is left. */
  | "unsold"
  /** The market held no ore to smelt (or no Charcoal to bound the work). */
  | "noOre"
  /** Ore was drawn but not the Charcoal for it. */
  | "noCharcoal";

export interface SmelterMonthObservation {
  smelterId: number;
  depositId: number;
  marketId: number;
  burgId: number;
  stoppedBy?: "noDeposit" | "exhausted" | "mineStopped" | "inactive" | "noOreYield" | "noCharcoalGood" | "noCapacity";
  /** Tonnes of ore a month at the works' processing factor. */
  monthlyCapacityTons?: number;
  processingFactor?: number;
  ores: {
    commodity: string;
    oreGoodId?: number;
    ingotGoodId?: number;
    gate: SmelterOreGate;
    /** Market stock before the draw. */
    oreStock?: number;
    charcoalStock?: number;
    /** Tonnes this ore's share of capacity and the market's Charcoal allowed. */
    capacityTons?: number;
    charcoalBoundTons?: number;
    oreConsumed?: number;
    charcoalConsumed?: number;
    /** Ingots put on the market, or held at the works while they do not sell. */
    ingotsDelivered?: number;
    held?: boolean;
    theftLoss?: number;
  }[];
}

export interface ExtractionObserver {
  mine?: (observation: MineMonthObservation) => void;
  smelter?: (observation: SmelterMonthObservation) => void;
}

let observer: ExtractionObserver | null = null;

export function setExtractionObserver(next: ExtractionObserver | null): void {
  observer = next;
}

/** Callers build an observation only when this returns a callback. */
export function getExtractionObserver(): ExtractionObserver | null {
  return observer;
}
