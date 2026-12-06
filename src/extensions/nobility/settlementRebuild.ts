/**
 * Nobility's records around Tools' rebuild of the towns, States or provinces (docs/plan/economy/regeneration-balance.md
 * §16.4). Runs from the people's rebuild (characters/roster/settlementRebuild.ts), before the roster is built again:
 * the roster's providers read the holdings.
 *
 * - repoint: the per-State tables (ruler, conflict authorizations, Gaelic period, holding fingerprints) take the
 *   successor State's key, and lose a State with none. A live holding follows its State's successor, or is retired
 *   when there is none; its towns and provinces follow theirs. The daily ledger refresh re-allocates the holdings of
 *   a State whose territory changed. The voyage intelligence, by pairs of States, is cleared as at a new map.
 * - initialize: the slice is emptied as at a new map; the per-State tables bound to the States keep their objects.
 */

import type { PeopleRebuildMode } from "@/extensions/characters/roster/settlementRebuild";
import { mapSettlementId, type SettlementIdMap } from "@/simulation/settlementRebuild";
import { clearVoyageIntel } from "./generators/espionage-generator";
import type { NobleHolding } from "./holdings/types";
import { getCurrentYear, getNobilitySlice } from "./nobilityContext";

/** Tables bound to the States' legacy fields (runtime/extensionStateSlices.ts): emptied in place, never replaced. */
const BOUND_TABLES = ["rulerIdByState", "conflictAuthorizationsByState"];
/** Per-State tables keyed by State id. */
const STATE_TABLES = [...BOUND_TABLES, "gaelicPeriodByState", "rosterHoldingFingerprints"];

const isTable = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Re-keys `table` in place by `successor`; a key with none is dropped. */
function rekey(table: Record<string, unknown>, successor: Readonly<Record<number, number>>, inner = false): void {
  const entries = Object.entries(table);
  for (const [key] of entries) delete table[key];
  for (const [key, value] of entries) {
    const now = mapSettlementId(successor, Number(key));
    if (!now) continue;
    if (inner && isTable(value)) rekey(value, successor);
    table[now] = value;
  }
}

export function rebuildNobilityRecords(mode: PeopleRebuildMode, ids: SettlementIdMap): void {
  const slice = getNobilitySlice();
  if (!slice) return;
  clearVoyageIntel();
  if (mode === "initialize") {
    for (const key of Object.keys(slice)) {
      const value = slice[key];
      if (BOUND_TABLES.includes(key) && isTable(value)) for (const id of Object.keys(value)) delete value[id];
      else if (key !== "voyageIntelBonus") delete slice[key];
    }
    return;
  }
  for (const key of STATE_TABLES) {
    const table = slice[key];
    if (isTable(table)) rekey(table, ids.states.successor, key === "conflictAuthorizationsByState");
  }
  const year = getCurrentYear();
  const holdings = Array.isArray(slice.holdings) ? (slice.holdings as NobleHolding[]) : [];
  for (const holding of holdings) {
    if (holding.retiredYear !== undefined) continue;
    const state = mapSettlementId(ids.states.successor, holding.stateId);
    if (!state) {
      holding.retiredYear = year;
      continue;
    }
    holding.stateId = state;
    holding.burgIds = holding.burgIds.map(id => mapSettlementId(ids.burgs.successor, id)).filter(Boolean);
    holding.provinceIds = holding.provinceIds.map(id => mapSettlementId(ids.provinces.successor, id)).filter(Boolean);
    if (holding.seatBurgId) holding.seatBurgId = mapSettlementId(ids.burgs.successor, holding.seatBurgId);
  }
}
