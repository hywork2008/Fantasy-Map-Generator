/**
 * Sea cargo that waited in port for a hull, by the port town and the month
 * (docs/plan/shipbuilding-viability.md §9.2). Two kinds are kept apart: trade cargo that matching
 * could not book for want of hulls, and the cargo between a town and its own market, which books no
 * trade and pays no freight (§8.5). Its freight is what the same sea legs would charge.
 *
 * Kept in the economy slice, so it is saved with the map: a port whose record was lost on loading
 * would otherwise fall back to the statistic meant for ports with no past (§8.5).
 */

import {
  getEconomySlice,
  getSettlementMonth,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "../context/economyApi";

/** Months kept per port, the open one included. */
export const PORT_HULL_WAIT_MONTHS = 13;

export type PortHullWaitKind = "trade" | "town";

export type PortHullWaitMonth = {
  /** year * 12 + month - 1 */
  monthKey: number;
  tradeSlots: number;
  tradeSeaFreight: number;
  /** Town cargo waiting this month, counted once per shipment and month. */
  townSlots: number;
  townSeaFreight: number;
  /** The part of `townSlots` waiting for the first time, to size the repeat-count bias (§4.3). */
  townFirstSlots: number;
  townFirstSeaFreight: number;
};

export type PortHullWaitRecord = { months: PortHullWaitMonth[] };

const SLICE_FIELD = "portHullWaits";
/** First month the record was kept in: a port with no row since then had nothing waiting. */
const SINCE_FIELD = "portHullWaitsSince";
/**
 * The month each port town was first seen as a port, looked for once a month (`notePortHullWaitClock`).
 * The ports there when the record started, or when a save without this field is first looked at, count
 * from `SINCE_FIELD`; a town promoted or developed into a port later counts from the month it was
 * found, and has no past to go by until a month of its own has ended (shipbuilding-viability.md §8.5 2,
 * §10.5).
 */
const OPENED_FIELD = "portHullWaitsOpened";
/** The month the ports were last looked for. */
const SCANNED_FIELD = "portHullWaitsScanned";

function emptyMonth(monthKey: number): PortHullWaitMonth {
  return {
    monthKey,
    tradeSlots: 0,
    tradeSeaFreight: 0,
    townSlots: 0,
    townSeaFreight: 0,
    townFirstSlots: 0,
    townFirstSeaFreight: 0
  };
}

/** The month a record falls in: the settled month inside a monthly settlement, else the clock's. */
export function getPortHullWaitMonthKey(): number {
  const settled = getSettlementMonth();
  const year = settled?.year ?? getSimulationYear();
  const month = settled?.month ?? getSimulationMonth();
  return year * 12 + month - 1;
}

function getTable(create: boolean): Record<number, PortHullWaitRecord> | null {
  const slice = getEconomySlice();
  if (!slice) return null;
  const existing = slice[SLICE_FIELD];
  if (existing && typeof existing === "object" && !Array.isArray(existing))
    return existing as Record<number, PortHullWaitRecord>;
  if (!create) return null;
  const table: Record<number, PortHullWaitRecord> = {};
  slice[SLICE_FIELD] = table;
  return table;
}

/**
 * Marks the month the record starts in, once, and once a month notes the towns that have become
 * ports since. Called by whatever records or reads it.
 */
export function notePortHullWaitClock(): void {
  const slice = getEconomySlice();
  if (!slice) return;
  const current = getPortHullWaitMonthKey();
  if (typeof slice[SINCE_FIELD] !== "number") slice[SINCE_FIELD] = current;
  if (slice[SCANNED_FIELD] === current) return;
  slice[SCANNED_FIELD] = current;
  const existing = slice[OPENED_FIELD];
  const first = !existing || typeof existing !== "object" || Array.isArray(existing);
  const opened = (first ? {} : existing) as Record<number, number>;
  slice[OPENED_FIELD] = opened;
  const since = slice[SINCE_FIELD] as number;
  for (const burg of getWorldContext().pack?.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.port || opened[burg.i] !== undefined) continue;
    opened[burg.i] = first ? since : current;
  }
}

/** The month row for `monthKey`, opening it (and dropping the oldest) when the month is new. */
function openMonth(record: PortHullWaitRecord, monthKey: number): PortHullWaitMonth {
  const last = record.months[record.months.length - 1];
  if (last?.monthKey === monthKey) return last;
  // A record from a later month (the clock was set back) is not mixed with this one.
  if (last && last.monthKey > monthKey) record.months = [];
  const row = emptyMonth(monthKey);
  record.months.push(row);
  if (record.months.length > PORT_HULL_WAIT_MONTHS)
    record.months.splice(0, record.months.length - PORT_HULL_WAIT_MONTHS);
  return row;
}

/**
 * Adds cargo that waited at `portBurgId` for a hull. `first` marks town cargo waiting for the first
 * time; trade cargo is booked again each month and is never marked.
 */
export function recordPortHullWait(
  kind: PortHullWaitKind,
  portBurgId: number | undefined,
  cargoSlots: number,
  seaFreight: number,
  first = false
): void {
  if (portBurgId === undefined || !(cargoSlots > 0)) return;
  notePortHullWaitClock();
  const table = getTable(true);
  if (!table) return;
  table[portBurgId] ??= { months: [] };
  const record = table[portBurgId];
  const row = openMonth(record, getPortHullWaitMonthKey());
  const freight = Math.max(0, seaFreight);
  if (kind === "trade") {
    row.tradeSlots += cargoSlots;
    row.tradeSeaFreight += freight;
    return;
  }
  row.townSlots += cargoSlots;
  row.townSeaFreight += freight;
  if (first) {
    row.townFirstSlots += cargoSlots;
    row.townFirstSeaFreight += freight;
  }
}

/**
 * The port's ended months before the current one, oldest first, up to `months` of them, from the
 * month the record started in (`notePortHullWaitClock`). A month with nothing waiting is a row of
 * zeros, a port that never waited included. A port that opened after the record started counts from
 * the month it was found (`OPENED_FIELD`). Empty before a month of record has ended: the port then
 * has no past to go by (shipbuilding-viability.md §8.5).
 */
export function getPortHullWaitHistory(portBurgId: number, months = PORT_HULL_WAIT_MONTHS - 1): PortHullWaitMonth[] {
  const slice = getEconomySlice();
  const since = slice?.[SINCE_FIELD];
  if (typeof since !== "number") return [];
  const opened = (slice?.[OPENED_FIELD] as Record<number, number> | undefined)?.[portBurgId];
  const record = getTable(false)?.[portBurgId];
  const current = getPortHullWaitMonthKey();
  const byKey = new Map((record?.months ?? []).map(row => [row.monthKey, row]));
  const firstKey = Math.max(since, opened ?? since, current - months);
  const history: PortHullWaitMonth[] = [];
  for (let key = firstKey; key < current; key++) history.push(byKey.get(key) ?? emptyMonth(key));
  return history;
}

/** The port's row for the month still open, if anything waited in it yet. */
export function getPortHullWaitOpenMonth(portBurgId: number): PortHullWaitMonth | undefined {
  const last = getTable(false)?.[portBurgId]?.months.at(-1);
  return last?.monthKey === getPortHullWaitMonthKey() ? last : undefined;
}

/** Every port town with a record. */
export function getPortHullWaitPortIds(): number[] {
  return Object.keys(getTable(false) ?? {}).map(Number);
}
