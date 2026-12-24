import { type SimulationContext, simulationContext } from "@/context/simulationContext";
import { appStoreStorage } from "@/state/optionLocks";
import { DEFAULT_ECONOMY_REGION_PROFILE, type EconomyRegionProfile } from "@/types/economyRegion";
import { getEconomyRegionProfile } from "./economyRegion";
import { simulationSettings } from "./ports";

/**
 * World-scoped simulation settings (docs/plan/simulation-core-separation.md §16.3, §18).
 *
 * These settings change simulation results, so they belong to the world and are saved in the .fmg
 * (`simulation.worldSettings`), not only in the browser. The browser value remains the default for
 * a newly generated world, and the fallback for an archive saved before this field existed.
 *
 * Once a world has `worldSettings`, a missing key means "the code default" — the browser is no
 * longer consulted for that world, so the same .fmg runs the same way in any browser or in Node.
 */
export const WORLD_SETTING_KEYS = [
  /** Caravan land/sea/river speeds, sea current, wind and grade effect (economy caravanMovement). */
  "caravan-movement",
  /** Grade effect strength shared by caravans and military marches. */
  "fmg-grade-effect-strength",
  /** Merchant route preference (speed vs. avoiding hard passes). */
  "fmg-merchant-route-preference",
  /** Trade logistics: load targets, maximum waiting days, sailing days. */
  "fmg-trade-logistics-settings",
  /** "on": town luxury demand by budget and price tier (docs/plan/luxury-value-demand.md §3). */
  "fmg-luxury-value-demand",
  /** "on": the mint issues real coin and prices follow the money stock (docs/plan/money-supply-mint.md §4.1, §4.3). */
  "fmg-money-supply",
  /** "on": inter-market cargo is paid for, with no soft arrival profit (docs/plan/long-distance-merchant-reach-capital.md §5.1). */
  "fmg-long-distance-trade",
  /** "escrow" / "openAccount" fix how importers pay for paid cargo; default strikes terms per booking (long-distance-merchant-reach-capital.md §12). */
  "fmg-trade-payment-terms",
  /** "off": no bandit or war raids on caravans, for calibration runs (docs/plan/goods-physical-units.md §12.7). */
  "fmg-caravan-raids",
  /** Market founding spacing and dissolution thresholds (docs/plan/market-founding-viability.md §3). */
  "fmg-market-settings",
  /** Share of town people in work, scaling the per-thousand craft table (docs/plan/urban-craft-staffing.md §5.1). */
  "fmg-craft-employment-share",
  /** Trade, carrying, labour, service and church workers for each craftsman at work (docs/plan/town-employment-and-poor.md). */
  "fmg-craft-service-ratio",
  /** "c1300" / "c1400": the years the economy's sources describe, apart from the Historical period (town-employment-and-poor.md). */
  "fmg-economy-source-era",
  /** Woodland share for the full town ale; treeless lands drink whey (docs/plan/low-habitability-site-bonus.md §4). */
  "fmg-treeless-town-ale-woodland",
  /** Share of town households drinking the full town ale; the rest drink the poor litres (docs/plan/town-purse-intra-month.md P5). */
  "fmg-town-ale-taxed-share",
  /** Ale a poor town adult drinks in a year (town-purse-intra-month.md P5). */
  "fmg-town-ale-poor-liters",
  /** Honey a person eats in a year (docs/plan/honey-forage-lands.md §6). */
  "fmg-household-honey-kg",
  /** Mead a town adult drinks in a year outside the wine country (docs/plan/mead.md §3). */
  "fmg-town-mead-liters",
  /** Soap a town person uses in a year, white and soft (docs/plan/town-soap.md §3.1). */
  "fmg-town-soap-kg",
  /** Months of craft spending a town's workshops may owe its market's dealers (docs/plan/craft-book-credit.md). */
  "fmg-craft-credit-months",
  /** Build points one shipyard works in a year (docs/plan/shipyard-build-speed.md §7). */
  "fmg-shipyard-build-points-per-year",
  /** "on": merchant keels are laid only when their port's freight pays them back (docs/plan/shipbuilding-viability.md §9.7). */
  "fmg-shipyard-viability-check",
  /** "on": merchant keels are not laid where a material they need has not reached the yards (docs/plan/shipyard-nails-supply.md). */
  "fmg-shipyard-material-reach-check",
  /** "on": a town buys its building nails only from what is left once its yards' next draws are kept (shipyard-nails-supply.md §12). */
  "fmg-shipyard-nails-first",
  /** "on": a mine pays the carting of its output to its town instead of its accessibility cutting its output (docs/plan/iron-supply.md §21). */
  "fmg-mine-haulage-freight",
  /** Years a new merchant hull has to earn its materials and wages back in (shipbuilding-viability.md §7.3). */
  "fmg-shipyard-payback-years",
  /** Shipwrights' wage as a multiple of the town wage (docs/plan/ship-value.md §6.4). */
  "fmg-shipwright-wage-multiple",
  /** Share of a famine's food shortfall a reference ruler means to relieve (docs/plan/famine-relief-and-discontent.md §5). */
  "fmg-famine-relief-base-cover",
  "fmg-cross-border-migration",
  "fmg-burg-uprisings",
  "fmg-burg-defection",
  /** Months a committed war goal waits with no siege or battle before it is given up (docs/plan/war-status-review.md §7). */
  "fmg-war-goal-patience",
  /** A rear town's war-intensity cap as a share of the front line's (war-status-review.md §7). */
  "fmg-war-rear-burden",
  /** Monthly share of raisins lost in a temperate store (docs/plan/raisin-trade.md §3.2). */
  "fmg-raisin-storage-loss",
  /** Cost of washing and mending an empty for refilling, a share of its value (docs/plan/returnable-drink-containers.md §3). */
  "fmg-container-reuse-cost",
  /** "on": erroneous medical knowledge joins the technology graph (docs/plan/technology-tree-and-erroneous-knowledge.md §8.4). */
  "fmg-technology-erroneous-knowledge",
  /** Yearly share of practitioners giving up superseded knowledge (technology-tree-and-erroneous-knowledge.md §5.3). */
  "fmg-technology-erroneous-abandonment-rate",
  /** "off": nothing comes from abroad while a map with its own course of technology runs (technology-path-japan.md §4.4). */
  "fmg-technology-arrivals",
  /** Years that knowledge takes from a State to its neighbour (technology-path-japan.md §4.4). */
  "fmg-technology-arrival-years-per-border",
  /** "off": Economy's craft/guild/academy labor without the calibration (docs/plan/craft-demand-calibration.md §4.2). */
  "fmg-economy-apply-calibration",
  /** Skew of every character Nobility creates: "none", "youngMaleHeavy" or "youngFemaleHeavy". */
  "fmg-nobility-character-bias"
] as const;

export type WorldSettingKey = (typeof WORLD_SETTING_KEYS)[number];

/** A value a browser store kept inside its own JSON (`persist`'s text) before it became a world setting. */
function readPersistedValue(text: string | null, field: string): unknown {
  if (text === null) return undefined;
  try {
    return (JSON.parse(text) as { state?: Record<string, unknown> }).state?.[field];
  } catch {
    return undefined;
  }
}

/**
 * World settings that browser stores held before docs/plan/options-three-sections.md K3 (§6 3.). A
 * browser without the new key takes its old store's value once. Before K3 every map ran with the
 * browser's value, so a map whose `worldSettings` lacks one of these keys takes the host's value once
 * (`materializeWorldSettings`). Every map written since then carries both keys, the default included, so
 * an absent key always marks a map saved before K3.
 */
const SETTINGS_FROM_BROWSER_STORES: Readonly<
  Partial<Record<WorldSettingKey, { readonly default: string; readonly stored: () => string | null }>>
> = {
  "fmg-economy-apply-calibration": {
    default: "on",
    stored: () => {
      const value = readPersistedValue(simulationSettings.getItem("fmg-economy-calibration"), "applyCalibration");
      return typeof value === "boolean" ? (value ? "on" : "off") : null;
    }
  },
  "fmg-nobility-character-bias": {
    default: "none",
    stored: () => {
      const value = readPersistedValue(
        // Kept in `fmg-app` since K6, with the rest of the UI preferences' state.
        appStoreStorage("uiPreferences").getItem("fmg-ui-preferences"),
        "nobilityCharacterGenerationBias"
      );
      return typeof value === "string" ? value : null;
    }
  }
};

/**
 * The name the host keeps a world setting under. Each economy region keeps its own values, so what is tuned
 * on a map of one region never becomes the start of a new map of another (docs/plan/economy-region-profile.md
 * §3.4); Europe keeps the plain keys every host already has.
 */
export function hostWorldSettingKey(
  key: WorldSettingKey,
  region: EconomyRegionProfile = getEconomyRegionProfile()
): string {
  return region === DEFAULT_ECONOMY_REGION_PROFILE ? key : `${key}@${region}`;
}

/** The host's value of a world setting, taking a browser store's old value over once. */
function hostWorldSetting(key: WorldSettingKey, region: EconomyRegionProfile): string | null {
  try {
    const value = simulationSettings.getItem(hostWorldSettingKey(key, region));
    // The browser stores' old values are from before the regions: they are Europe's.
    if (value !== null || region !== DEFAULT_ECONOMY_REGION_PROFILE) return value;
    const moved = SETTINGS_FROM_BROWSER_STORES[key]?.stored() ?? null;
    if (moved !== null) simulationSettings.setItem(key, moved);
    return moved;
  } catch {
    // Blocked storage: the code defaults apply.
    return null;
  }
}

/** Snapshot of the host's current values for a region (the defaults a new world starts from). */
export function captureHostWorldSettings(
  region: EconomyRegionProfile = getEconomyRegionProfile()
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const key of WORLD_SETTING_KEYS) {
    const value = hostWorldSetting(key, region) ?? SETTINGS_FROM_BROWSER_STORES[key]?.default ?? null;
    if (value !== null) values[key] = value;
  }
  return values;
}

/**
 * Gives a world without saved settings (new map, older archive) the host's current values, and a world
 * saved before the browser-store settings moved their host values (§6 3. (ii)). `region` is that world's,
 * which a world being loaded is not live to tell.
 */
export function materializeWorldSettings(
  simulation: Pick<SimulationContext, "worldSettings"> = simulationContext,
  region: EconomyRegionProfile = getEconomyRegionProfile()
): void {
  if (simulation.worldSettings === undefined) {
    simulation.worldSettings = captureHostWorldSettings(region);
    return;
  }
  for (const [key, moved] of Object.entries(SETTINGS_FROM_BROWSER_STORES) as [
    WorldSettingKey,
    { readonly default: string }
  ][]) {
    if (!Object.hasOwn(simulation.worldSettings, key))
      simulation.worldSettings[key] = hostWorldSetting(key, region) ?? moved.default;
  }
}

/**
 * Values a newly generated world starts with when the host has none. Worlds saved before a key
 * existed keep the code default (absent), so turning a behaviour on for new maps leaves old saves
 * running as they did.
 */
export const NEW_WORLD_SETTING_DEFAULTS: Readonly<Partial<Record<WorldSettingKey, string>>> = {
  "fmg-luxury-value-demand": "on",
  // docs/plan/money-supply-mint.md §11.12: calibrated over 100 years on new-catalogue maps.
  "fmg-money-supply": "on",
  // docs/plan/long-distance-merchant-reach-capital.md §15: calibrated on new world and province maps.
  "fmg-long-distance-trade": "on",
  // docs/plan/technology-tree-and-erroneous-knowledge.md §8.4: older saves keep running without it.
  "fmg-technology-erroneous-knowledge": "on"
};

/** Starts a newly generated world from the host's current values. */
export function resetWorldSettingsFromHost(simulation: SimulationContext = simulationContext): void {
  simulation.worldSettings = { ...NEW_WORLD_SETTING_DEFAULTS, ...captureHostWorldSettings() };
}

/** Same contract as `localStorage`, scoped to the live world. */
export const worldSettings = {
  getItem(key: WorldSettingKey): string | null {
    const values = simulationContext.worldSettings;
    if (values === undefined) return simulationSettings.getItem(hostWorldSettingKey(key));
    return Object.hasOwn(values, key) ? values[key] : null;
  },
  /** Writes the world's value and remembers it in the host as the default for new worlds of its region. */
  setItem(key: WorldSettingKey, value: string): void {
    materializeWorldSettings();
    (simulationContext.worldSettings as Record<string, string>)[key] = value;
    simulationSettings.setItem(hostWorldSettingKey(key), value);
  }
};
