/**
 * Shared helpers for chemistry / medicine annual settlers.
 * Design: docs/plan/chemistry-medicine-knowledge-accumulation.md §4.2
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { isFastAdvanceRunActive } from "@/extensions/hostCore";
import { rn } from "@/extensions/hostUtils";
import { postStateCash } from "./accounts";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import type { ChemistryFailureReason } from "./chemistryTypes";
import { isGoodEnabled } from "./goods-generator";
import { consumeForSmelting } from "./marketStockConsumption";
import { Markets } from "./markets-generator";
import { setStock } from "./stockMoves";

export const APOTHECARY_BUDGET = 12;
export const EXPERIMENTAL_BUDGET = 16;
export const HOSPITAL_BUDGET = 20;
export const ACID_PLANT_BUDGET = 24;
/**
 * calibration TBD — slightly above ACID_PLANT_BUDGET: a catalytic-oxidation (Deacon process)
 * unit built alongside an existing acid works, not a standalone heavy plant like the fertilizer/
 * steel/ammonia lines below. See docs/plan/chlorine-production-vertical-slice.md §3.6.
 */
export const CHLORINE_PLANT_BUDGET = 26;
/** calibration TBD — slightly higher than ACID_PLANT_BUDGET; a later, larger-scale plant. */
export const PHOSPHATE_FERTILIZER_PLANT_BUDGET = 28;
/**
 * calibration TBD — the highest of the four State capital budgets (ACID_PLANT_BUDGET 24 <
 * PHOSPHATE_FERTILIZER_PLANT_BUDGET 28 < STEEL_CONVERTER_PLANT_BUDGET 32 < this). A high-pressure
 * catalytic ammonia plant is the most capital-intensive of the four historically.
 * See docs/plan/synthetic-ammonia-vertical-slice.md §3.6.
 */
export const SYNTHETIC_AMMONIA_PLANT_BUDGET = 40;
/**
 * calibration TBD — higher than STEEL_CONVERTER_PLANT_BUDGET(32), lower than
 * SYNTHETIC_AMMONIA_PLANT_BUDGET(40). A power station is a larger capital project than a Bessemer
 * converter but not as capital-intensive as a high-pressure catalytic ammonia plant.
 * See docs/plan/electric-power-and-telegraph.md §3.9.
 */
export const POWER_STATION_BUDGET = 36;
/** calibration TBD — lower than the four chemistry/metallurgy plant budgets above. A telegraph
 *  line is lightweight wiring-and-relay infrastructure, not a process plant. */
export const TELEGRAPH_LINE_BUDGET = 18;
/**
 * calibration TBD — the highest State capital budget in the economy: electrolytic reduction is
 * both the most electricity-intensive and (historically) most capital-intensive process in the
 * chemistry/metallurgy chain, above even SYNTHETIC_AMMONIA_PLANT_BUDGET(40).
 * See docs/plan/electrolytic-industry-vertical-slice.md §3.7.
 */
export const ELECTROLYSIS_PLANT_BUDGET = 42;
/**
 * calibration TBD — between TELEGRAPH_LINE_BUDGET(18) and STEEL_CONVERTER_PLANT_BUDGET(32). A
 * masonry weir/dam with intake works is a bigger civil project than wiring-and-relay infrastructure
 * but smaller than a Bessemer converter plant. See docs/plan/dam-flood-control-and-hydropower.md §3.
 */
export const DAM_BUDGET = 26;
/**
 * calibration TBD — lower than DAM_BUDGET(26). An earthwork embankment with timber revetment has
 * no intake works or generator to fund, unlike a weir/dam. See docs/plan/river-levee-and-flood-damage.md §3.
 */
export const LEVEE_BUDGET = 10;
/**
 * calibration TBD — sits between STEEL_CONVERTER_PLANT_BUDGET(32) and POWER_STATION_BUDGET(36),
 * above CHLORINE_PLANT_BUDGET(26): brine electrolysis is a genuinely new electrochemical process
 * (not "built alongside an existing acid works" the way the Deacon-process ChlorinePlants is),
 * but historically needs far less electricity per tonne of output than Hall-Héroult aluminum
 * reduction (~2.5-3.5 MWh/t Cl2 vs ~13-15 MWh/t Al) and no high-temperature bath or carbon-anode
 * consumption — clearly lighter than ELECTROLYSIS_PLANT_BUDGET(42), the ceiling.
 * See docs/plan/chlor-alkali-electrolysis-vertical-slice.md §3.7.
 */
export const CHLOR_ALKALI_PLANT_BUDGET = 34;
/**
 * calibration TBD — lightest State capital budget in the economy, between APOTHECARY_BUDGET(12)
 * and EXPERIMENTAL_BUDGET(16): a small cinnabar-roasting retort, not a bulk chemical works —
 * roadmap §9.5 explicitly frames Mercury recovery as small-scale ("少量生産"), well below the four
 * heavy plants (24-42) above. See docs/plan/cinnabar-mercury-vertical-slice.md §3.7.
 */
export const MERCURY_PLANT_BUDGET = 14;
/**
 * calibration TBD — a fractional-distillation refinery: heavier than
 * PHOSPHATE_FERTILIZER_PLANT_BUDGET(28), lighter than CHLOR_ALKALI_PLANT_BUDGET(34).
 * See docs/plan/petroleum-and-internal-combustion-vertical-slice.md §3.7.
 */
export const OIL_REFINERY_PLANT_BUDGET = 30;
/**
 * calibration TBD — a cold-storage depot: insulated warehouse + compressor, lighter than a
 * fractional-distillation refinery (OIL_REFINERY_PLANT_BUDGET 30) but heavier than the routine
 * chemistry plants below PHOSPHATE_FERTILIZER_PLANT_BUDGET(28).
 * See docs/plan/mechanical-refrigeration-and-cold-chain.md §3.5.
 */
export const COLD_STORAGE_DEPOT_BUDGET = 29;
/**
 * calibration TBD — a cryogenic liquefaction plant: compressor/refrigeration machinery is
 * heavier capital than fractional distillation alone (OIL_REFINERY_PLANT_BUDGET 30), but lighter
 * than brine electrolysis (CHLOR_ALKALI_PLANT_BUDGET 34).
 * See docs/plan/natural-gas-lng-power-generation.md §3.8.
 */
export const LNG_PLANT_BUDGET = 32;
/**
 * calibration TBD — a gas-turbine hall is lighter capital than a full coal-fired boiler+turbine
 * plant (POWER_STATION_BUDGET 36), but still a serious power-generation asset above
 * CHLOR_ALKALI_PLANT_BUDGET(34). See docs/plan/natural-gas-lng-power-generation.md §3.9.
 */
export const GAS_POWER_STATION_BUDGET = 33;

/**
 * Annual renewal debit for civil-engineering infrastructure (Dams, Levees) as a fraction of the
 * facility's original build budget — a routine-upkeep rate, not the full capital cost repeated
 * every year. Historical dam/hydraulic-infrastructure O&M benchmarks cluster around 0.14-0.35%/yr
 * for routine maintenance alone, up to 1-7%/yr in broader hydropower project estimates; 2% sits in
 * the lower-middle of that range. See docs/plan/treasury-structural-deficit-investigation.md §8.2
 * for sources and the investigation that found the un-reduced full-budget-every-year charge was
 * responsible for ~93% of a persistent ~-42%/yr State treasury decline (fix option "A").
 */
export const CIVIL_INFRASTRUCTURE_MAINTENANCE_RATE = 0.02;

/**
 * Annual renewal debit for every other facility sharing this module's BUDGET constants (industrial
 * plants, workshops, hospitals, telegraph lines, power stations) as a fraction of the original
 * build budget. Chemical/industrial process-plant maintenance is documented at 5-15%/yr of fixed
 * capital cost, with 10% the standard textbook preliminary estimate — applied here to every
 * non-civil-infrastructure facility for lack of a more specific per-category benchmark (hospitals
 * in particular don't really fit a %-of-capital-cost model at all; see the investigation doc's
 * caveats). docs/plan/treasury-structural-deficit-investigation.md §8.2.
 */
export const FACILITY_MAINTENANCE_RATE = 0.1;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** 0..1 Market.electricityStock read for a market — shared by ElectrolysisPlants and
 *  ChlorAlkaliPlants, the two State capital-equipment modules whose utilization is capped by
 *  electricity capacity, not just Good stock. Originally kept inline in electrolysisPlants.ts as
 *  a single-reader convenience (electrolytic-industry-vertical-slice.md §7 decision 4, "when a
 *  second electricity-consuming industry is added, consider sharing" — that moment is now). */
export function electricityCoverageForMarket(marketId: number): number {
  const market = getMarkets().find(entry => entry.i === marketId);
  return clamp01(Number(market?.electricityStock) || 0);
}

export function findGood(name: string) {
  return getGoods().find(good => good.name === name);
}

export function marketIdForBurg(burgId: number): number {
  const burg = getWorldContext().pack.burgs?.[burgId];
  return burg?.market ?? 0;
}

/**
 * Draws up to `amount` of a named Good from a market's stock. A State facility passes its State: the
 * treasury pays the market's buying price and draws only what it paid for (docs/plan/state-facility-payments.md).
 * Without a State the draw is free, as before.
 */
export function consumeNamed(marketId: number, name: string, amount: number, payerStateId?: number): number {
  const good = findGood(name);
  if (!good || amount <= 0) return 0;
  if (!isGoodEnabled(good) && name !== "Sulfuric Acid") return 0;
  if (payerStateId === undefined) return Markets.consumeForSmelting(marketId, good.i, amount, 0.85);
  const state = getWorldContext().pack.states?.[payerStateId];
  if (!state?.i || state.removed) return 0;
  return consumeForSmelting(marketId, good.i, amount, 0.85, "smelting", { kind: "state", state }, "chemMed.materials");
}

export function addNamedStock(marketId: number, name: string, amount: number): number {
  const good = findGood(name);
  const market = getMarkets().find(entry => entry.i === marketId);
  if (!good || !market || amount <= 0) return 0;
  const row = market.goods[good.i] ?? { stock: 0, price: good.value };
  setStock(row, good.i, rn((row.stock ?? 0) + amount, 4), "chemistry.output");
  market.goods[good.i] = row;
  return amount;
}

/**
 * Pays a State facility's founding budget or yearly renewal out of the treasury, all or nothing, as wages
 * to the households of the facility's town, who build and run it (docs/plan/state-facility-payments.md).
 */
export function debitTreasury(stateId: number, amount: number, burgId: number): boolean {
  const state = getWorldContext().pack.states?.[stateId];
  if (!state?.i || state.removed || amount <= 0) return false;
  // Fast-Forward (docs/plan/advance-time-fast-forward.md §9.4 / Phase 3): every founding/renewal
  // debit through this shared helper — the ~20 chemistry/medicine/civil-infrastructure facility
  // modules — is reported as paid without touching state.treasury while a Fast-Forward run is
  // active. applyFastForwardEconomySettlement() moves treasury by the flat preset rate instead.
  // Returning true keeps facilities founded/active (their non-treasury work still runs).
  if (isFastAdvanceRunActive()) return true;
  if ((state.treasury ?? 0) < amount) return false;
  postStateCash(state, -amount, "chemMed.spend");
  creditHouseholdWealth(burgId, amount, "chemMed.spend");
  return true;
}

export function pickSponsorBurg(stateId: number): number | null {
  const burgs = getWorldContext().pack.burgs ?? [];
  const candidates = burgs.filter(burg => burg?.i && !burg.removed && burg.state === stateId && (burg.market ?? 0) > 0);
  if (!candidates.length) return null;
  const capital = candidates.find(burg => burg.capital);
  if (capital?.i) return capital.i;
  candidates.sort((a, b) => (a.sanitation ?? 50) - (b.sanitation ?? 50));
  return candidates[0]?.i ?? null;
}

export function recordFailure(
  previous: ChemistryFailureReason | undefined,
  reason: ChemistryFailureReason
): ChemistryFailureReason {
  return previous ?? reason;
}
