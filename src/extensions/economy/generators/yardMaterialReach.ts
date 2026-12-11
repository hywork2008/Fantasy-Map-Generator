/**
 * Whether a merchant keel's materials reach its yard's market (docs/plan/shipyard-nails-supply.md
 * §3 option D, D2). The days the yards other than the State's waited for each material are kept by market,
 * a window of `YARD_MATERIAL_WAIT_WINDOW_DAYS`. A material the yards waited for on
 * `YARD_MATERIAL_WAIT_LIMIT_DAYS` of them, and that the market does not hold one draw of now, does
 * not reach: in a market without iron the town smiths cannot make nails, and no merchant brings them
 * (yard-nails-20261210.md). The State's yards buy their materials from other markets with the
 * treasury and are neither counted nor checked.
 * Kept in the economy slice, so a map saved and loaded answers alike.
 */

import {
  SHIPBUILDING_MATERIAL_IDS,
  type ShipbuildingMaterialId,
  type ShipbuildingMaterials,
  type ShipbuildingOwner
} from "@/extensions/hostTypes";
import { getEconomySlice, getSimulationDay, getSimulationMonth, getSimulationYear } from "../context/economyApi";
import { getGoods, getMarkets } from "../context/trade";

/** Days looked back over. */
export const YARD_MATERIAL_WAIT_WINDOW_DAYS = 90;
/** Days of waiting within the window after which a material is taken not to reach the market. */
export const YARD_MATERIAL_WAIT_LIMIT_DAYS = 30;

const FIELD = "yardMaterialWaits";
const MS_PER_DAY = 86_400_000;
const EPSILON = 0.000001;

/** Market id → material → the days the yards waited for it, oldest first, each day once. */
type WaitTable = Record<string, Partial<Record<ShipbuildingMaterialId, number[]>>>;

/** Days since the epoch of the simulation's calendar date; months of their own lengths. */
export function getYardWaitDay(): number {
  const date = new Date(0);
  date.setUTCFullYear(getSimulationYear(), getSimulationMonth() - 1, getSimulationDay());
  return Math.floor(date.getTime() / MS_PER_DAY);
}

function getTable(create: boolean): WaitTable | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  const existing = slice[FIELD];
  if (existing && typeof existing === "object" && !Array.isArray(existing)) return existing as WaitTable;
  if (!create) return null;
  const table: WaitTable = {};
  slice[FIELD] = table;
  return table;
}

const isMaterialId = (name: string): name is ShipbuildingMaterialId =>
  (SHIPBUILDING_MATERIAL_IDS as readonly string[]).includes(name);

/** The days in the window, the older ones dropped. */
function recentDays(days: readonly number[] | undefined, today: number): number[] {
  return (days ?? []).filter(day => day > today - YARD_MATERIAL_WAIT_WINDOW_DAYS && day <= today);
}

/** Notes a day a yard of `owner` in `marketId` could not draw `missing`. The State's yards are not counted. */
export function noteYardMaterialWait(marketId: number, owner: ShipbuildingOwner, missing: readonly string[]): void {
  if (owner === "state" || !missing.length) return;
  const table = getTable(true);
  if (!table) return;
  pruneYardMaterialWaits();
  const today = getYardWaitDay();
  table[marketId] ??= {};
  const byMaterial = table[marketId];
  for (const name of missing) {
    if (!isMaterialId(name)) continue;
    const days = recentDays(byMaterial[name], today);
    if (days[days.length - 1] !== today) days.push(today);
    byMaterial[name] = days;
  }
}

/** Days within the window the market's yards waited for each material. */
export function getYardMaterialWaitDays(marketId: number): Partial<Record<ShipbuildingMaterialId, number>> {
  const byMaterial = getTable(false)?.[marketId];
  if (!byMaterial) return {};
  const today = getYardWaitDay();
  const out: Partial<Record<ShipbuildingMaterialId, number>> = {};
  for (const [name, days] of Object.entries(byMaterial)) {
    const count = recentDays(days, today).length;
    if (count > 0 && isMaterialId(name)) out[name] = count;
  }
  return out;
}

/**
 * Materials of one draw (`draw`) that do not reach `marketId`: waited for on the limit's days of the
 * window, and short in the market's stock now.
 */
export function getUnreachableYardMaterials(
  marketId: number,
  draw: Partial<ShipbuildingMaterials> | undefined
): ShipbuildingMaterialId[] {
  if (!draw) return [];
  const waits = getYardMaterialWaitDays(marketId);
  const market = getMarkets().find(candidate => candidate?.i === marketId);
  const unreachable: ShipbuildingMaterialId[] = [];
  for (const material of SHIPBUILDING_MATERIAL_IDS) {
    const amount = draw[material] ?? 0;
    if (!(amount > EPSILON) || (waits[material] ?? 0) < YARD_MATERIAL_WAIT_LIMIT_DAYS) continue;
    const good = getGoods().find(candidate => candidate.name === material);
    const stock = good && market ? (market.goods[good.i]?.stock ?? 0) : 0;
    if (stock + EPSILON < amount) unreachable.push(material);
  }
  return unreachable;
}

/** Drops the days that left the window, and the markets left with none. */
export function pruneYardMaterialWaits(): void {
  const table = getTable(false);
  if (!table) return;
  const today = getYardWaitDay();
  for (const [marketId, byMaterial] of Object.entries(table)) {
    for (const [name, days] of Object.entries(byMaterial)) {
      const kept = recentDays(days, today);
      if (kept.length) byMaterial[name as ShipbuildingMaterialId] = kept;
      else delete byMaterial[name as ShipbuildingMaterialId];
    }
    if (!Object.keys(byMaterial).length) delete table[marketId];
  }
}
