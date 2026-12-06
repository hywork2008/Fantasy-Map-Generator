import { operationalWorld } from "@/extensions/characters/reference/operational";
import { bindRaceService } from "@/extensions/hostRaces";

/**
 * Extension API handle, simulation clock, and the shared economy-slice plumbing every other
context module is built on. This module owns `_api`, so it must stay a single module: the blob-URL
load path would otherwise hand sub-modules their own copy of it.
 *
 * Split out of the former single 2,452-line `economyContext.ts`, which had grown into a
 * 410-export module every one of this extension's ~180 files imported. `economyContext.ts` is now
 * a re-export barrel over these domain modules, so the public API is unchanged and no call site
 * moved. docs/plan/economy-coupling-audit.md T3.
 */

/**
 * Module-level context holder for the economy extension.
 * Populated once by init(api) in index.tsx; read by all economy sub-modules.
 *
 * This avoids direct host imports in sub-modules, which would create separate
 * module instances when the extension is loaded via a blob URL.
 */

import type { ProductionRecord } from "@/extensions/economy/generators/productionRecordTypes";
import { addFrontierApplicants as addFrontierApplicantsToPool } from "@/extensions/hostCore";
import type { ExtensionAPI, SimulationExtensionAPI } from "@/types/extension-api";

/**
 * Teardown hooks for the module-scope fallbacks the domain context modules hold. They exist only
 * for tests and headless callers that never install a simulation slice; live code always reads
 * through the slice. Registered at module evaluation time, which the `economyContext.ts` barrel
 * guarantees by re-exporting every domain module.
 */
const _fallbackResets: (() => void)[] = [];

export function registerContextFallbackReset(reset: () => void): void {
  _fallbackResets.push(reset);
}

let _api: SimulationExtensionAPI | null = null;

export function initEconomyContext(api: SimulationExtensionAPI): void {
  if (api.races) bindRaceService(api.races);
  _api = api;
}

/**
 * Drops the API handle and every module-scope fallback the context modules keep for tests that
 * run without a simulation slice. Each domain module registers its own reset (see
 * `registerContextFallbackReset`) rather than being listed here, so a new fallback cannot be
 * added and then silently left out of the teardown.
 */
export function clearEconomyContext(): void {
  _viewApi = null;
  _api = null;
  resetContextFallbacks();
}

/** Runs every registered fallback reset (also on world teardown, world-teardown.md D3). */
export function resetContextFallbacks(): void {
  for (const reset of _fallbackResets) reset();
}

/**
 * The full browser API, bound by the UI entry (index) after the simulation entry has set the
 * context. Only UI code (controllers, renderers, dialogs) may use it; the simulation core never
 * does, so it runs without a view (docs/plan/simulation-core-separation.md §7).
 */
let _viewApi: ExtensionAPI | null = null;

export function bindEconomyView(api: ExtensionAPI | null): void {
  _viewApi = api;
}

export function getViewApi(): ExtensionAPI {
  if (!_viewApi) throw new Error("[economy] View API not bound — the UI entry has not run");
  return _viewApi;
}

/** The view API when a UI is attached, otherwise null (headless runs, isolated tests). */
export function getOptionalViewApi(): ExtensionAPI | null {
  return _viewApi;
}

export function getApi(): SimulationExtensionAPI {
  if (!_api) throw new Error("[economy] Extension context not initialized — call init(api) first");
  return _api;
}

/**
 * True once init(api) has run. For cross-extension reads only (e.g. Nobility's
 * commanderPowerMultiplier reading getMartialDisciplineMultiplier, docs/plan/
 * knowledge-guild-system.md §9 Phase 5) — those callers may run before, or entirely without,
 * this extension's own init having been called (economy disabled, or a Nobility unit test that
 * only sets up its own context), and must degrade to "no bonus" instead of throwing. Economy's
 * own modules should keep using getApi()/getWorldContext() directly so a real init-ordering bug
 * still throws loudly.
 */
export function isEconomyContextReady(): boolean {
  return _api !== null;
}

export function getWorldContext() {
  const api = getApi();
  return api.simulationContext?.extensions
    ? operationalWorld(api.worldContext, api.simulationContext)
    : api.worldContext;
}

/**
 * Live simulation year/month. Falls back to generation options only when a
 * minimal test double omits simulationContext.
 */
export function getSimulationYear(): number {
  const year = _api?.simulationContext?.currentYear;
  if (typeof year === "number" && Number.isFinite(year)) return year;
  return Number(getWorldContext().options?.year) || 0;
}

export function getSimulationMonth(): number {
  const month = _api?.simulationContext?.currentMonth;
  if (typeof month === "number" && Number.isFinite(month) && month >= 1 && month <= 12) return month;
  const fallback = Number(getWorldContext().options?.month);
  return Number.isFinite(fallback) && fallback >= 1 && fallback <= 12 ? fallback : 1;
}

let settling: { readonly year: number; readonly month: number } | null = null;

/**
 * Runs a calendar month's settlement as the settlement of `month` (1-12), the month that has just ended. The clock
 * already stands in a later month, so the settled month's year is the last one in which `month` had ended. Months
 * owed for more than a year at once (only the legacy `simulation.advance`) all take that year.
 */
export function withSettlementMonth<T>(month: number, run: () => T): T {
  const previous = settling;
  settling = { year: getSimulationYear() - (month >= getSimulationMonth() ? 1 : 0), month };
  try {
    return run();
  } finally {
    settling = previous;
  }
}

/** The calendar month being settled, or null outside a monthly settlement (the Preparing economy pass included). */
export function getSettlementMonth(): { readonly year: number; readonly month: number } | null {
  return settling;
}

/**
 * The calendar month (1-12) whose season and due dates apply: the settled month inside a monthly settlement, the
 * current one outside. Journeys and anything else that happens on the day itself read getSimulationMonth().
 */
export function getEconomicMonth(): number {
  return settling?.month ?? getSimulationMonth();
}

/**
 * The month to key "once a month" work by: inside a settlement the month after the settled one, when the settlement
 * falls due, so that months settled in one go each run once; outside it the current month. Not the settled month
 * itself: the Preparing economy pass has already run under the start month, whose own settlement must run too.
 */
export function getSettlementRunMonth(): { readonly year: number; readonly month: number } {
  if (!settling) return { year: getSimulationYear(), month: getSimulationMonth() };
  return settling.month === 12
    ? { year: settling.year + 1, month: 1 }
    : { year: settling.year, month: settling.month + 1 };
}

export function getSimulationDay(): number {
  const day = _api?.simulationContext?.currentDay;
  if (typeof day === "number" && Number.isFinite(day) && day >= 1) return Math.floor(day);
  const fallback = Number(getWorldContext().options?.day);
  return Number.isFinite(fallback) && fallback >= 1 ? Math.floor(fallback) : 1;
}

/** Live simulation context (wilderness cull projects, clock). Null only in minimal tests. */
export function getSimulationContext() {
  return _api?.simulationContext ?? null;
}

/**
 * Hands displaced adults to the host's (extension-agnostic) frontier applicant pool instead of
 * economy-only bookkeeping, so `advanceFrontierExpansion` can draw on them directly
 * (docs/plan/megacity-food-import-economy.md §4.1).
 */
export function addFrontierApplicants(stateId: number, maleAdults: number, femaleAdults: number): void {
  const frontier = _api?.simulationContext?.frontier;
  if (!frontier) return;
  addFrontierApplicantsToPool(frontier, stateId, maleAdults, femaleAdults);
}

export type EconomySlice = Record<string, unknown>;

/** Read-only access for planning operations that must not create state on failure. */
export function peekEconomySlice(): EconomySlice | null {
  const slice = _api?.simulationContext?.extensions?.economy;
  return slice && typeof slice === "object" && !Array.isArray(slice) ? (slice as EconomySlice) : null;
}

/**
 * The economy extension's namespaced simulation slice, created on first access.
 * Returns null when `simulationContext` isn't provided (e.g. minimal `SimulationExtensionAPI` test
 * doubles) — callers fall back to `pack`/`pack.cells` directly, mirroring
 * `getProductionTable()`'s fallback above.
 */
export function getEconomySlice(): EconomySlice | null {
  const simulation = _api?.simulationContext;
  if (!simulation) return null;
  if (!simulation.extensions) simulation.extensions = {};
  const existing = simulation.extensions.economy;
  if (existing && typeof existing === "object" && !Array.isArray(existing)) return existing as EconomySlice;
  const slice: EconomySlice = {};
  simulation.extensions.economy = slice;
  return slice;
}

export function getLegacyPackFields(): Record<string, unknown> {
  return getWorldContext().pack as unknown as Record<string, unknown>;
}

export function getLegacyCellFields(): Record<string, unknown> {
  return getWorldContext().pack.cells as unknown as Record<string, unknown>;
}

export function getSliceArray<T>(field: string): T[] {
  const slice = getEconomySlice();
  const value = slice ? slice[field] : getLegacyPackFields()[field];
  return Array.isArray(value) ? (value as T[]) : [];
}

export function setSliceArray<T>(field: string, value: readonly T[]): void {
  const slice = getEconomySlice();
  if (slice) {
    slice[field] = value;
    return;
  }
  getLegacyPackFields()[field] = value;
}

export function getSliceNumber(field: string): number {
  const slice = getEconomySlice();
  const value = slice ? slice[field] : getLegacyPackFields()[field];
  return typeof value === "number" ? value : 0;
}

export function setSliceNumber(field: string, value: number): void {
  const slice = getEconomySlice();
  if (slice) {
    slice[field] = value;
    return;
  }
  getLegacyPackFields()[field] = value;
}

export function getSliceCellColumn(field: string): Uint16Array {
  const slice = getEconomySlice();
  const value = slice ? slice[field] : getLegacyCellFields()[field];
  return value instanceof Uint16Array ? value : new Uint16Array();
}

export function setSliceCellColumn(field: string, value: Uint16Array): void {
  const slice = getEconomySlice();
  if (slice) {
    slice[field] = value;
    return;
  }
  getLegacyCellFields()[field] = value;
}

export function getSliceFloat32Column(
  field: string,
  fallback: Float32Array<ArrayBufferLike>
): Float32Array<ArrayBufferLike> {
  const slice = getEconomySlice();
  const value = slice?.[field];
  return value instanceof Float32Array ? value : fallback;
}

export function setSliceFloat32Column(
  field: string,
  value: Float32Array<ArrayBufferLike>,
  setFallback: (value: Float32Array<ArrayBufferLike>) => void
): void {
  const slice = getEconomySlice();
  if (slice) {
    slice[field] = value;
    return;
  }
  setFallback(value);
}

export function yearFromSlice(field: string, fallback: number | null): number | null {
  const slice = getEconomySlice();
  if (slice) {
    const value = slice[field];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  return fallback;
}

export function writeYearToSlice(field: string, year: number, assignFallback: (value: number) => void): void {
  const slice = getEconomySlice();
  if (slice) {
    slice[field] = year;
    return;
  }
  assignFallback(year);
}

export function getViewContext() {
  return getViewApi().viewContext;
}

export function getAppServices() {
  return getApi().appServices;
}

export function getGoodsLayer() {
  return getViewApi().getSvgLayer("goods");
}

export function getMarketsLayer() {
  return getViewApi().getSvgLayer("marketsLayer");
}

export function getMarketsFillLayer() {
  return getViewApi().getSvgLayer("marketsLayerFill");
}

export function getTradeAnimLayer() {
  return getViewApi().getSvgLayer("tradeAnimation");
}

export function getMineralDepositsLayer() {
  return getViewApi().getSvgLayer("mineralDeposits");
}

export function getDamsLayer() {
  return getViewApi().getSvgLayer("dams");
}

export function getLeveesLayer() {
  return getViewApi().getSvgLayer("levees");
}

export function getWaterSupplyLayer() {
  return getViewApi().getSvgLayer("waterSupply");
}

export function getSewerageLayer() {
  return getViewApi().getSvgLayer("sewerage");
}

export function getPowerGridLayer() {
  return getViewApi().getSvgLayer("powerGrid");
}

/**
 * The `productionByBurg` sub-slice, created on demand. Reaches `_api` nullsafely rather than
 * through `getApi()` so a caller with no simulation context gets null instead of a throw —
 * which is why it lives here with the other `_api` readers rather than beside its accessors.
 */
export function getProductionTable(): Record<number, ProductionRecord[]> | null {
  const simulation = _api?.simulationContext;
  if (!simulation?.extensions) return null;
  const economy = simulation.extensions.economy ?? {};
  simulation.extensions.economy = economy;
  const existing = economy.productionByBurg;
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    return existing as Record<number, ProductionRecord[]>;
  }
  const productionByBurg: Record<number, ProductionRecord[]> = {};
  economy.productionByBurg = productionByBurg;
  return productionByBurg;
}
