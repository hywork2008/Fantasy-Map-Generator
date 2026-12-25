/**
 * The town tool stock (docs/plan/iron-distribution.md §5 J-1.10 option F-town): the share of the craftsmen's tools a
 * market's town holds, 0..1, an EWMA of each year's share of its Tools it could buy (settleIronwareBuyers). Where short,
 * a craft lot takes more labour (`townToolShortfallLabour`, production/manufacture.ts executeManufacture) and the guilds
 * gain technique more slowly (`townToolShortfallTechnique`, guildKnowledge.ts); the loss of technique is not changed.
 *
 * As the farm tool stock (farmToolsDemand.ts, §5 J-1.4): undefined is a full stock (a new map, a save before it, a
 * market made later), a year with nothing asked leaves it, and it moves `AGTECH_ADOPTION_RATE` of the way a year. A
 * people that asks only a share of the iron goods by its state's iron tools stage (§5 J-1 option D1) feels the same share
 * of the shortfall (option T1, §5 J-1.8), so peoples who never smelted iron are not counted short of it.
 */

import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getMarketById } from "../context/trade";
import { getMarkets } from "../economyContext";
import { AGTECH_ADOPTION_RATE } from "./farmToolsDemand";
import { getIronToolsDemandShareForState } from "./ironToolsShare";

/** A town tool stock that holds all the tools its craftsmen need. */
export const FULL_TOWN_TOOL_STOCK = 1;

export function getTownToolStock(market: { townToolStock?: number } | undefined): number {
  return market?.townToolStock ?? FULL_TOWN_TOOL_STOCK;
}

/** The stock a town feels: its market's stock, with the shortfall scaled by its state's iron tools share. */
export function getFeltTownToolStock(marketId: number | undefined, stateId: number): number {
  const stock = Math.min(
    FULL_TOWN_TOOL_STOCK,
    Math.max(0, getTownToolStock(marketId ? getMarketById(marketId) : undefined))
  );
  if (stock >= FULL_TOWN_TOOL_STOCK) return FULL_TOWN_TOOL_STOCK;
  const share = getIronToolsDemandShareForState(stateId);
  return share >= 1 ? stock : 1 - (1 - stock) * share;
}

/** The output a craft lot keeps per labour with the felt stock: 1 / (1 + b × shortfall). */
export function getTownToolOutputMultiplier(feltStock: number): number {
  const shortfall = 1 - Math.min(FULL_TOWN_TOOL_STOCK, Math.max(0, feltStock));
  return 1 / (1 + Math.max(0, getMarketSettings().townToolShortfallLabour) * shortfall);
}

/** The share of the guilds' technique gain left with the felt stock: 1 − e × shortfall. */
export function getTownToolTechniqueMultiplier(feltStock: number): number {
  const shortfall = 1 - Math.min(FULL_TOWN_TOOL_STOCK, Math.max(0, feltStock));
  return Math.max(0, 1 - Math.min(1, Math.max(0, getMarketSettings().townToolShortfallTechnique)) * shortfall);
}

/** A town's month of Tools, from the order to the purchase (settleIronwareBuyers), for observation. */
export interface TownToolsPurchaseEvent {
  marketId: number;
  /** Sets the town asked. */
  asked: number;
  /** Sets the farms asked in the same month. */
  farmAsked: number;
  /** The market's stock the town and the farms could share. */
  stock: number;
  /** The town's sets after a short stock was shared with the farms. */
  afterStock: number;
  /** The town's treasury before the purchase. */
  treasury: number;
  /** The town's buying price a set. */
  price: number;
  /** Sets bought. */
  bought: number;
}

let purchaseObserver: ((event: TownToolsPurchaseEvent) => void) | null = null;

/** Observation only (docs/analytics): sees each town's month of Tools. */
export function setTownToolsPurchaseObserver(observer: ((event: TownToolsPurchaseEvent) => void) | null): void {
  purchaseObserver = observer;
}

export function observeTownToolsPurchase(event: TownToolsPurchaseEvent): void {
  purchaseObserver?.(event);
}

/** Adds a month's town Tools asked and bought to the market's year. */
export function recordTownToolsPurchase(
  market: { townToolsYear?: [number, number] },
  asked: number,
  bought: number
): void {
  if (!(asked > 0)) return;
  const year = market.townToolsYear ?? [0, 0];
  market.townToolsYear = [rn(year[0] + asked, 6), rn(year[1] + Math.max(0, bought), 6)];
}

/** The yearly settlement: the year's share bought moves each market's town tool stock (agTechInvestment.ts). */
export function settleTownToolStock(): void {
  for (const market of getMarkets()) {
    if (!market) continue;
    const [asked, bought] = market.townToolsYear ?? [0, 0];
    delete market.townToolsYear;
    if (!(asked > 0)) continue;
    const coverage = Math.min(1, Math.max(0, bought) / asked);
    const next = getTownToolStock(market) * (1 - AGTECH_ADOPTION_RATE) + coverage * AGTECH_ADOPTION_RATE;
    market.townToolStock = rn(next, 4);
  }
}
