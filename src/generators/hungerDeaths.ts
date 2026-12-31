/**
 * Deaths of long hunger, the same for town and countryside (docs/plan/great-famine-mortality.md §4.4), and the
 * registry through which Economy tells host demography how hungry a cell is. This module must not import Economy.
 *
 * A body reserve runs from 1 (strong) through 0 (the reserve is spent) to HUNGER_RESERVE_FLOOR. Until it has been spent
 * for `hungerDeathStartMonths` hunger only weakens; after that people die at a rate that grows with every further month
 * without food up to `hungerDeathRate`, the illness that hunger brings included.
 */
import { getMarketSettings } from "@/simulation/marketSettings";

/** Five months without any food after the reserve is spent, at the default loss: nobody is taken to be hungrier. */
export const HUNGER_RESERVE_FLOOR = -2.5;

/** Share of the people a year who die of hunger at this body reserve. Unset (Economy off, old saves) is well fed. */
export function getHungerDeathRate(bodyReserve: number | undefined): number {
  if (typeof bodyReserve !== "number" || !(bodyReserve < 0)) return 0;
  const { hungerDeathRate, hungerDeathStartMonths, bodyReserveLoss } = getMarketSettings();
  const line = -hungerDeathStartMonths * bodyReserveLoss;
  if (!(bodyReserve < line)) return 0;
  return line > HUNGER_RESERVE_FLOOR
    ? hungerDeathRate * Math.min(1, (bodyReserve - line) / (HUNGER_RESERVE_FLOOR - line))
    : 0;
}

/** How far a reserve is spent, 0 (strong) to 1 (empty or worse): what multiplies the usual deaths of the weak. */
export function getHungerWeakness(bodyReserve: number | undefined): number {
  return typeof bodyReserve === "number" ? 1 - Math.max(0, Math.min(1, bodyReserve)) : 0;
}

/** The people of one countryside cell in groups by how they fared: their share of the cell and their body reserve. */
export type RuralHungerProvider = (cellId: number) => readonly { share: number; bodyReserve: number }[];

let ruralHungerProvider: RuralHungerProvider | null = null;

export function registerRuralHungerProvider(provider: RuralHungerProvider): void {
  ruralHungerProvider = provider;
}

export function unregisterRuralHungerProvider(provider: RuralHungerProvider): void {
  if (ruralHungerProvider === provider) ruralHungerProvider = null;
}

export function getRuralHungerProvider(): RuralHungerProvider | null {
  return ruralHungerProvider;
}
