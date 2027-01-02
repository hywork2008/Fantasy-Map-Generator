/**
 * What a market's towns had carried and sold them, by month (docs/plan/labor-per-good.md §11, L6): the trade goods
 * loaded and landed, the building materials taken to the sites, and the wine, cider, perry and mead the towns drank.
 * The goods-flow ledger, the granaries' shipments (goodsAnnualBalance.ts) and the salt trade (saltLogistics.ts), which
 * keep their own books, record them here. Only the towns' employment ledger reads them (burgEmploymentComposition.ts),
 * so they never change the simulation.
 */

import { getSimulationMonth, getSimulationYear } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import type { GoodFlowCategory, GoodFlowRecord } from "./goodFlowTypes";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import type { Market } from "./marketTypes";

export interface TownHaulageMonth {
  /** Year * 12 + month - 1. */
  period: number;
  tradeKg: number;
  buildingKg: number;
  drinkLiters: number;
}

/** Twelve complete months and the month now running. */
const KEPT_MONTHS = 13;

/** Drinks sold by the measure in the towns, besides the ale the brewers sell (tradeServiceWork.ts). */
const SOLD_DRINKS: ReadonlySet<string> = new Set(["Wine", "Cider", "Perry", "Mead"]);
const LANDED: ReadonlySet<GoodFlowCategory> = new Set(["importArrival", "stapleImport", "navyImport"]);
const LOADED: ReadonlySet<GoodFlowCategory> = new Set(["exportDeparture", "stapleExport", "navyExport"]);
/** Never trade freight: the makers' selling carts the ale and the casks (tradeServiceWork.ts), and live animals walk. */
const MAKERS_CART: ReadonlySet<string> = new Set(["Beer", "Sake", "Barrels"]);
/**
 * Landed goods carried once, when they are used: the fuel and the grain the townspeople use (townServiceWork.ts), and
 * the building materials the builders take. Loaded for elsewhere, they are freight like the rest.
 */
const CARRIED_AT_USE: ReadonlySet<string> = new Set(["Wood", "Coal", "Peat", "Stone", "Brick", "Roman Concrete"]);
const CARRIED_AT_USE_TAGS = ["stapleFood", "stapleCrop"];

type HaulageField = "tradeKg" | "buildingKg" | "drinkLiters";

function haulageField(good: Good, flow: GoodFlowRecord): HaulageField | null {
  if (flow.direction === "sink" && flow.category === "construction") return "buildingKg";
  if (flow.direction === "sink" && flow.category === "householdFood")
    return SOLD_DRINKS.has(good.name) ? "drinkLiters" : null;
  const landed = flow.direction === "source" && LANDED.has(flow.category);
  const loaded = flow.direction === "sink" && LOADED.has(flow.category);
  if (!landed && !loaded) return null;
  if (MAKERS_CART.has(good.name) || good.tags?.includes("liveAnimal")) return null;
  const atUse = CARRIED_AT_USE.has(good.name) || CARRIED_AT_USE_TAGS.some(tag => good.tags?.includes(tag));
  return landed && atUse ? null : "tradeKg";
}

/** Counts a good's flow of the running month; the flows that are none of the three are left out. */
export function recordTownHaulage(market: Market, good: Good, flow: GoodFlowRecord): void {
  const field = haulageField(good, flow);
  const measure = GOOD_MEASURES[good.name];
  if (!field || !measure) return;
  const period = getSimulationYear() * 12 + getSimulationMonth() - 1;
  const months = (market.townHaulage ?? []).filter(row => row.period > period - KEPT_MONTHS && row.period <= period);
  let row = months.find(entry => entry.period === period);
  if (!row) {
    row = { period, tradeKg: 0, buildingKg: 0, drinkLiters: 0 };
    months.push(row);
  }
  row[field] = rn(row[field] + flow.units * (field === "drinkLiters" ? measure.liters : measure.kg), 2);
  market.townHaulage = months;
}

/** A mean month of the market's record: its complete months, or the running one of a market without any. */
export function getMeanTownHaulage(market: Market | undefined): Omit<TownHaulageMonth, "period"> {
  const rows = market?.townHaulage ?? [];
  const period = getSimulationYear() * 12 + getSimulationMonth() - 1;
  const complete = rows.filter(row => row.period < period);
  const counted = complete.length ? complete : rows;
  // Months without a flow have no row but are months all the same.
  const first = counted.reduce((least, row) => Math.min(least, row.period), Infinity);
  const months = complete.length ? period - first : 1;
  const mean = (field: HaulageField) => counted.reduce((sum, row) => sum + row[field], 0) / months;
  return { tradeKg: mean("tradeKg"), buildingKg: mean("buildingKg"), drinkLiters: mean("drinkLiters") };
}
