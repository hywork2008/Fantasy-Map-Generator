import { type HistoricalPeriod, historicalPeriodIndex } from "@/types/historicalPeriod";
import { EARTHWORK_PER_M3, MASONRY_PER_M3, TIMBER_PER_M3 } from "./castleValuation";
import type { PhysicalMaterialBill } from "./types";
import { addPhysicalBills, scalePhysicalBill } from "./valuation";

/** Volumes (m3) of masonry, timber and earthwork as shares of the high medieval fort's masonry. */
interface FortVolumeShares {
  masonry: number;
  timber: number;
  earthwork: number;
}

/** docs/analytics/castle-valuation-v2-2-20261220.md §4.3: mostly motte-and-bailey, stone castles, concentric, bastioned. */
const EARLY_MEDIEVAL: FortVolumeShares = { masonry: 0.15, timber: 0.05, earthwork: 0.3 };
const HIGH_MEDIEVAL: FortVolumeShares = { masonry: 1, timber: 0.025, earthwork: 0 };
const LATE_MEDIEVAL: FortVolumeShares = { masonry: 1.2, timber: 0.025, earthwork: 0 };
const BASTIONED: FortVolumeShares = { masonry: 0.75, timber: 0.02, earthwork: 0.4 };

function volumeSharesOf(period: HistoricalPeriod | undefined): FortVolumeShares {
  if (period === "earlyMedieval") return EARLY_MEDIEVAL;
  if (period === "lateMedieval") return LATE_MEDIEVAL;
  if (historicalPeriodIndex(period) >= historicalPeriodIndex("ageOfExploration")) return BASTIONED;
  // The stone-walled forts of antiquity were not calibrated; they take the high medieval volumes, as legacy maps do.
  return HIGH_MEDIEVAL;
}

/** Fewest people the regression was fitted to; a deserted fort keeps its walls. */
const MIN_FORT_PEOPLE = 10;

/**
 * Layer 1 bill of a fort nobody has opened in the City Editor, from its people and period: masonry of
 * 2,500 + 750 √people m3, between the reference castles (Bodiam 5,500 to Bamburgh 25,700 m3) and the generated forts.
 */
export function estimateFortPhysicalBill(people: number, period: HistoricalPeriod | undefined): PhysicalMaterialBill {
  const base = 2_500 + 750 * Math.sqrt(Math.max(MIN_FORT_PEOPLE, Number.isFinite(people) ? people : 0));
  const shares = volumeSharesOf(period);
  return addPhysicalBills(
    scalePhysicalBill(MASONRY_PER_M3, base * shares.masonry),
    scalePhysicalBill(TIMBER_PER_M3, base * shares.timber),
    scalePhysicalBill(EARTHWORK_PER_M3, base * shares.earthwork)
  );
}
