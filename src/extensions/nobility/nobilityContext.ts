import { getSimulationCharacters as getCharacters } from "@/extensions/characters/charactersContext";
import { readReference } from "@/extensions/characters/reference/model";
import { operationalWorld } from "@/extensions/characters/reference/operational";
import { readRoster } from "@/extensions/characters/roster/runtime";

/**
 * Module-level context holder for the nobility extension.
 * Populated once by init(api) in index.tsx; read by all nobility sub-modules.
 *
 * This avoids direct host imports in sub-modules, which would create separate
 * module instances when the extension is loaded via a blob URL.
 */

import type { CharacterGenerationBias } from "@/extensions/characters/characterTypes";
import { getCharacterGenerationBiasSetting } from "@/simulation/characterGenerationBiasSetting";
import type { ExtensionAPI, SimulationExtensionAPI } from "@/types/extension-api";
import type { State } from "@/types/models";
import { createDefaultHoldingGovernanceState, type NobleHoldingGovernanceState } from "./holdings/governanceTypes";
import type { GaelicPeriod, NobleHolding } from "./holdings/types";
import type { ConflictAuthorization, DomainFeud } from "./types";

let _api: SimulationExtensionAPI | null = null;
let _talentAllocationLastSettledYearFallback: number | null = null;
let _lastDemonReplenishmentYearFallback: number | null = null;

export function initNobilityContext(api: SimulationExtensionAPI): void {
  _api = api;
}

export function clearNobilityContext(): void {
  _viewApi = null;
  _api = null;
  _talentAllocationLastSettledYearFallback = null;
  _lastDemonReplenishmentYearFallback = null;
}

/** Supports pure generator helpers that are exercised without the extension lifecycle in unit tests. */
export function hasNobilityContext(): boolean {
  return _api !== null;
}

/**
 * The full browser API, bound by the UI entry (index) after the simulation entry has set the
 * context. Only UI code (controllers, renderers, dialogs) may use it; the simulation core never
 * does, so it runs without a view (docs/plan/simulation-core-separation.md §7).
 */
let _viewApi: ExtensionAPI | null = null;

export function bindNobilityView(api: ExtensionAPI | null): void {
  _viewApi = api;
}

export function getViewApi(): ExtensionAPI {
  if (!_viewApi) throw new Error("[nobility] View API not bound — the UI entry has not run");
  return _viewApi;
}

/** The view API when a UI is attached, otherwise null (headless runs, isolated tests). */
export function getOptionalViewApi(): ExtensionAPI | null {
  return _viewApi;
}

export function getApi(): SimulationExtensionAPI {
  if (!_api) throw new Error("[nobility] Extension context not initialized — call init(api) first");
  return _api;
}

export function getWorldContext() {
  const api = getApi();
  return api.simulationContext?.extensions
    ? operationalWorld(api.worldContext, api.simulationContext)
    : api.worldContext;
}

/**
 * The map's skew for every character Nobility creates (a world setting since
 * docs/plan/options-three-sections.md K3). Falls back to "none" (fully random) when it cannot be read.
 */
export function getCharacterGenerationBias(): CharacterGenerationBias {
  try {
    return getCharacterGenerationBiasSetting();
  } catch {
    return "none";
  }
}

/**
 * Live simulation year. Falls back to generation options only when a minimal
 * test double omits simulationContext.
 */
export function getCurrentYear(): number {
  const year = _api?.simulationContext?.currentYear;
  if (typeof year === "number" && Number.isFinite(year)) return year;
  return Number(getWorldContext().options.year) || 1000;
}

export function getCurrentMonth(): number {
  const month = _api?.simulationContext?.currentMonth;
  if (typeof month === "number" && Number.isFinite(month)) return month;
  return 1;
}

export function getCurrentDay(): number {
  const day = _api?.simulationContext?.currentDay;
  if (typeof day === "number" && Number.isFinite(day)) return day;
  return 1;
}

type NobilitySlice = Record<string, unknown>;
type StateValueTable<T> = Record<number, T>;

function getStateId(state: State): number | null {
  return Number.isInteger(state.i) && state.i > 0 ? state.i : null;
}

export function getNobilitySlice(): NobilitySlice | null {
  const simulation = _api?.simulationContext;
  if (!simulation?.extensions) return null;
  const existing = simulation.extensions.nobility;
  if (existing) return existing;
  const slice: NobilitySlice = {};
  simulation.extensions.nobility = slice;
  return slice;
}

function getStateValueTable<T>(field: string): StateValueTable<T> | null {
  const slice = getNobilitySlice();
  if (!slice) return null;
  const existing = slice[field];
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    return existing as StateValueTable<T>;
  }
  const values: StateValueTable<T> = {};
  slice[field] = values;
  return values;
}

/** Nobility-owned ruler pointer, stored by state ID rather than on the map definition. */
export function getRulerId(state: State): number | undefined {
  const roster = readRoster();
  if (roster && !readReference(getApi().simulationContext)) {
    const appointment = roster.appointments.find(
      a => a.roleId === `state:${state.i}:court:ruler` && a.endYear === undefined
    );
    const slot = roster.slots.find(s => s.id === appointment?.slotId && s.mode === "simulation");
    return slot?.characterId !== undefined && getCharacters().some(c => c.i === slot.characterId && !c.dead)
      ? slot.characterId
      : undefined;
  }
  const stateId = getStateId(state);
  const values = getStateValueTable<number>("rulerIdByState");
  if (stateId !== null && values) return values[stateId];
  return (state as unknown as Record<string, unknown>).rulerId as number | undefined;
}

export function setRulerId(state: State, rulerId: number | undefined): void {
  const stateId = getStateId(state);
  const values = getStateValueTable<number>("rulerIdByState");
  if (stateId !== null && values) {
    if (rulerId === undefined) delete values[stateId];
    else values[stateId] = rulerId;
    return;
  }
  const legacyState = state as unknown as Record<string, unknown>;
  if (rulerId === undefined) delete legacyState.rulerId;
  else legacyState.rulerId = rulerId;
}

/** Once-per-year guard for the ruler/culture-led named-personnel allocation pass. */
export function getTalentAllocationLastSettledYear(): number | null {
  const slice = getNobilitySlice();
  if (slice) {
    const value = slice.talentAllocationLastSettledYear;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  return _talentAllocationLastSettledYearFallback;
}

export function setTalentAllocationLastSettledYear(year: number): void {
  const slice = getNobilitySlice();
  if (slice) {
    slice.talentAllocationLastSettledYear = year;
    return;
  }
  _talentAllocationLastSettledYearFallback = year;
}

/**
 * Year in which the infernal population was last replenished. This belongs in
 * the simulation slice so loading an archive cannot cause a second recruitment
 * during the same century.
 */
export function getLastDemonReplenishmentYear(): number | null {
  const slice = getNobilitySlice();
  if (slice) {
    const value = slice.lastDemonReplenishmentYear;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  return _lastDemonReplenishmentYearFallback;
}

export function setLastDemonReplenishmentYear(year: number): void {
  const slice = getNobilitySlice();
  if (slice) {
    slice.lastDemonReplenishmentYear = year;
    return;
  }
  _lastDemonReplenishmentYearFallback = year;
}

/** Nobility-owned player conflict records, stored by state ID. */
export function getConflictAuthorizations(state: State): Record<number, ConflictAuthorization> {
  const stateId = getStateId(state);
  const values = getStateValueTable<Record<number, ConflictAuthorization>>("conflictAuthorizationsByState");
  if (stateId !== null && values) return values[stateId] ?? {};
  return ((state as unknown as Record<string, unknown>).conflictAuthorizations ?? {}) as Record<
    number,
    ConflictAuthorization
  >;
}

export function setConflictAuthorizations(state: State, authorizations: Record<number, ConflictAuthorization>): void {
  const stateId = getStateId(state);
  const values = getStateValueTable<Record<number, ConflictAuthorization>>("conflictAuthorizationsByState");
  if (stateId !== null && values) {
    values[stateId] = authorizations;
    return;
  }
  (state as unknown as Record<string, unknown>).conflictAuthorizations = authorizations;
}

/** True when the simulation slice can persist a holding ledger. Without it, allocation would repeat every tick. */
export function hasHoldingsStore(): boolean {
  return getNobilitySlice() !== null;
}

export function getHoldingsLedger(): NobleHolding[] {
  const slice = getNobilitySlice();
  if (!slice) return [];
  if (Array.isArray(slice.holdings)) {
    const holdings = slice.holdings as NobleHolding[];
    const roster = readRoster();
    if (roster && holdings.length > 0) {
      // Index once per call: ended appointments stay in the roster, so a scan per holding grew
      // with every month and dominated the monthly settlement on large maps. The first open
      // appointment of a role and the first slot of an id win, as a linear find would pick.
      const openHolderSlot = new Map<string, string>();
      for (const a of roster.appointments)
        if (a.endYear === undefined && a.roleId.startsWith("holding:") && !openHolderSlot.has(a.roleId))
          openHolderSlot.set(a.roleId, a.slotId);
      const slotsById = new Map<string, (typeof roster.slots)[number]>();
      for (const s of roster.slots) if (!slotsById.has(s.id)) slotsById.set(s.id, s);
      for (const h of holdings) {
        const slotId = openHolderSlot.get(`holding:${h.id}:holder`);
        const slot = slotId === undefined ? undefined : slotsById.get(slotId);
        if (slot) {
          h.holderSlotId = slot.id;
          h.holderCharacterId = slot.mode === "simulation" ? slot.characterId : undefined;
        }
      }
    }
    return holdings;
  }
  const holdings: NobleHolding[] = [];
  slice.holdings = holdings;
  return holdings;
}

export function setHoldingsLedger(holdings: NobleHolding[]): void {
  const slice = getNobilitySlice();
  if (slice) slice.holdings = holdings;
}

function readGaelicPeriodTable(): Record<string, unknown> | null {
  const slice = getNobilitySlice();
  const existing = slice?.gaelicPeriodByState;
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    return existing as Record<string, unknown>;
  }
  return null;
}

export function getGaelicHoldingPeriod(stateId: number): GaelicPeriod | null {
  const value = readGaelicPeriodTable()?.[stateId];
  if (value === "earlyMedieval" || value === "highMedieval" || value === "lateMedieval") return value;
  return null;
}

export function setGaelicHoldingPeriod(stateId: number, period: GaelicPeriod): void {
  const slice = getNobilitySlice();
  if (!slice) return;
  const table = readGaelicPeriodTable() ?? {};
  table[stateId] = period;
  slice.gaelicPeriodByState = table;
}

export function pruneGaelicHoldingPeriods(livingStateIds: ReadonlySet<number>): void {
  const table = readGaelicPeriodTable();
  if (!table) return;
  for (const key of Object.keys(table)) {
    if (!livingStateIds.has(Number(key))) delete table[key];
  }
}

export function getHoldingGovernanceMap(): Record<string, NobleHoldingGovernanceState> | null {
  const slice = getNobilitySlice();
  if (!slice) return null;
  const existing = slice.holdingGovernance;
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    return existing as Record<string, NobleHoldingGovernanceState>;
  }
  const map: Record<string, NobleHoldingGovernanceState> = {};
  slice.holdingGovernance = map;
  return map;
}

export function getHoldingGovernance(holdingId: number): NobleHoldingGovernanceState | undefined {
  return getHoldingGovernanceMap()?.[String(holdingId)];
}

export function setHoldingGovernance(holdingId: number, state: NobleHoldingGovernanceState): void {
  const map = getHoldingGovernanceMap();
  if (map) map[String(holdingId)] = state;
}

export function ensureHoldingGovernance(holdingId: number): NobleHoldingGovernanceState {
  const map = getHoldingGovernanceMap();
  const key = String(holdingId);
  if (map?.[key]) return map[key];
  const created = createDefaultHoldingGovernanceState(holdingId);
  if (map) map[key] = created;
  return created;
}

export function deleteHoldingGovernance(holdingIds: Iterable<number>): void {
  const slice = getNobilitySlice();
  if (!slice) return;
  const existing = slice.holdingGovernance;
  if (typeof existing !== "object" || existing === null || Array.isArray(existing)) return;
  const map = existing as Record<string, NobleHoldingGovernanceState>;
  for (const holdingId of holdingIds) {
    delete map[String(holdingId)];
  }
}

export function getDomainFeuds(): DomainFeud[] {
  const slice = getNobilitySlice();
  if (!slice) return [];
  if (Array.isArray(slice.domainFeuds)) return slice.domainFeuds as DomainFeud[];
  const feuds: DomainFeud[] = [];
  slice.domainFeuds = feuds;
  return feuds;
}

export function setDomainFeuds(feuds: DomainFeud[]): void {
  const slice = getNobilitySlice();
  if (slice) slice.domainFeuds = feuds;
}

export function getOutlawedUntilYear(holdingId: number): number | undefined {
  const slice = getNobilitySlice();
  const table = slice?.outlawedUntilYearByHolding;
  if (typeof table !== "object" || table === null || Array.isArray(table)) return undefined;
  const value = (table as Record<string, unknown>)[String(holdingId)];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function setOutlawedUntilYear(holdingId: number, untilYear: number | undefined): void {
  const slice = getNobilitySlice();
  if (!slice) return;
  const existing = slice.outlawedUntilYearByHolding;
  const table: Record<string, number> =
    typeof existing === "object" && existing !== null && !Array.isArray(existing)
      ? (existing as Record<string, number>)
      : {};
  if (untilYear === undefined) delete table[String(holdingId)];
  else table[String(holdingId)] = untilYear;
  slice.outlawedUntilYearByHolding = table;
}
