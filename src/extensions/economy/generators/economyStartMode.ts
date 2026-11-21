import { getMarketSettings } from "../../../simulation/marketSettings";
import type { EconomyStartMode, WorldOptions } from "../../../types/WorldState";
import { getMoneyScale } from "./moneyScale";

/**
 * Start treasury per population point for each year of reserve: a State's yearly income per point. On
 * map 2103 it was 1.39 in the second year and 1.50 in the third, once the reserve followed the yearly
 * income (docs/plan/state-reserve-annual-income.md). The former 2.5 (8 / 3.2 years of income on the
 * earlier economy) put new maps at about twice their reserve.
 */
const START_TREASURY_PER_POPULATION_PER_RESERVE_YEAR = 1.4;

/** New maps use a modest, pre-industrial economy. */
export const DEFAULT_NEW_MAP_ECONOMY_START_MODE: EconomyStartMode = "balanced";

export interface EconomyStartProfile {
  /** Initial Burg working cash per population point. */
  burgTreasuryPerPopulation: number;
  /** Initial public State reserve per population point. */
  stateTreasuryPerPopulation: number;
  /** Initial liquid Market cash as a share of local Burg working cash. */
  marketTreasuryShare: readonly [number, number];
  /** Initial inter-market merchant capital as a share of local Burg working cash. */
  tradeCapitalShare: readonly [number, number];
  /** Multiplier for one-off guild working-capital and starter-material grants. */
  guildBootstrapMultiplier: number;
  /** Burg reserve target expressed as recent production cycles. */
  comfortableTreasuryMultiplier: number;
  /** Share of annual Burg surplus remitted to the State after local reserves. */
  stateRemittanceShare: number;
  /** Share of monthly domestic State income consumed by ordinary administration. */
  stateAdministrativeUpkeepShare: number;
  /** Monthly Market infrastructure cost per Burg population point. */
  marketMaintenancePerPopulation: number;
  /**
   * Initial pooled household cash per population point, urban (`Burg.population`, via
   * `BurgMarketLedger.householdWealth`) and rural (`cells.pop` under a Market's catchment, via
   * `FoodLedger.ruralHouseholdWealth`) alike — same population-point scale as
   * `burgTreasuryPerPopulation`, not real headcounts. Bootstraps L2 Phase 2's household wallet
   * (docs/plan/economy-coupling-audit.md) so poll tax and urban food retail have something to
   * draw from before the first wage/farmgate payment lands. Placeholder magnitude, not yet
   * calibrated against a live map's actual monthly poll-tax + retail-food burden per head.
   */
  householdWealthPerPopulation: number;
}

const PROFILES: Readonly<Record<EconomyStartMode, EconomyStartProfile>> = {
  // Compatibility profile for old saves and players who want the previous fast start.
  provisioned: {
    burgTreasuryPerPopulation: 20,
    stateTreasuryPerPopulation: 0,
    marketTreasuryShare: [0.5, 1],
    tradeCapitalShare: [0.25, 0.8],
    guildBootstrapMultiplier: 1,
    comfortableTreasuryMultiplier: 4,
    stateRemittanceShare: 0.5,
    stateAdministrativeUpkeepShare: 0,
    marketMaintenancePerPopulation: 0,
    householdWealthPerPopulation: 12
  },
  // A normal pre-gunpowder polity: ordinary revenues mostly keep institutions running.
  //
  // burgTreasuryPerPopulation/stateTreasuryPerPopulation raised 5→15 / 0.5→1.5 (2026-08-13,
  // docs/plan/burg-treasury-equilibrium.md "2026-08-13 追加調整"): this constant is BOTH the
  // one-time starting seed AND getComfortableTreasuryLevel()'s population floor (guildTreasury.ts),
  // so a fresh, not-yet-producing Burg previously started exactly AT its own "comfortable"
  // ceiling — zero headroom before the very first cycle's civil-administration deduction (however
  // small) flagged it as "struggling". A live 711-burg/16-state check on this exact profile
  // (2026-08-13) confirmed the practical effect: zero-treasury Burgs grew from 95 to 254 (13%→36%)
  // over a single simulated month, even though the richest Burg tripled its own treasury
  // (53.68→158.9sp) in the same month — the seed gave no cushion to the struggling majority while
  // the thriving minority compounded freely. 3x gives every Burg/State real runway to reach its
  // first production cycle before any shortfall-driven rescue is even attempted, without touching
  // any income/expense formula.
  //
  // 2026-10-17 (docs/plan/initial-wealth-calibration.md §6): after closing the money circuit, the
  // State treasury settles at 7.5–11 per head, household cash at 2–15 (rural) per head and market
  // cash at about 1–1.5× town working cash. The start now seeds those levels, so the first years
  // are no longer a drain from the start-up grant to the settled state.
  balanced: {
    burgTreasuryPerPopulation: 15,
    stateTreasuryPerPopulation: 8,
    marketTreasuryShare: [1, 1.5],
    tradeCapitalShare: [0.1, 0.3],
    guildBootstrapMultiplier: 0.35,
    comfortableTreasuryMultiplier: 3,
    stateRemittanceShare: 0.1,
    stateAdministrativeUpkeepShare: 0.88,
    marketMaintenancePerPopulation: 0.06,
    householdWealthPerPopulation: 10
  },
  // Cities can feed themselves from seeded staple reserves, but have almost no spare capital.
  subsistence: {
    burgTreasuryPerPopulation: 1,
    stateTreasuryPerPopulation: 0.05,
    marketTreasuryShare: [0.05, 0.15],
    tradeCapitalShare: [0.02, 0.08],
    guildBootstrapMultiplier: 0,
    comfortableTreasuryMultiplier: 2,
    stateRemittanceShare: 0.03,
    stateAdministrativeUpkeepShare: 0.95,
    marketMaintenancePerPopulation: 0.12,
    householdWealthPerPopulation: 0.8
  }
};

/** Legacy archives deliberately resolve to the previous provisioned economy. */
export function getEconomyStartMode(options: Pick<WorldOptions, "economyStartMode">): EconomyStartMode {
  return options.economyStartMode ?? "provisioned";
}

/**
 * The per-population-point money amounts are lifted onto the live map's money scale
 * (docs/plan/money-scale-calibration.md); shares and multipliers are scale-free.
 */
export function getEconomyStartProfile(options: Pick<WorldOptions, "economyStartMode">): EconomyStartProfile {
  const profile = withReserveScaledTreasury(PROFILES[getEconomyStartMode(options)]);
  const scale = getMoneyScale();
  if (scale === 1) return profile;
  return {
    ...profile,
    burgTreasuryPerPopulation: profile.burgTreasuryPerPopulation * scale,
    stateTreasuryPerPopulation: profile.stateTreasuryPerPopulation * scale,
    marketMaintenancePerPopulation: profile.marketMaintenancePerPopulation * scale,
    householdWealthPerPopulation: profile.householdWealthPerPopulation * scale
  };
}

/**
 * With an income-only reserve the State starts at about its reserve, not above it, so the first
 * year does not spend the excess. The coin taken off the treasury goes to households, keeping the
 * money a State starts with (docs/plan/state-reserve-scale.md).
 */
function withReserveScaledTreasury(profile: EconomyStartProfile): EconomyStartProfile {
  const settings = getMarketSettings();
  if (settings.stateReserveFloor !== "incomeOnly") return profile;
  const treasury = Math.min(
    profile.stateTreasuryPerPopulation,
    START_TREASURY_PER_POPULATION_PER_RESERVE_YEAR * settings.stateReserveYears
  );
  const moved = profile.stateTreasuryPerPopulation - treasury;
  if (moved <= 0) return profile;
  return {
    ...profile,
    stateTreasuryPerPopulation: treasury,
    householdWealthPerPopulation: profile.householdWealthPerPopulation + moved
  };
}
