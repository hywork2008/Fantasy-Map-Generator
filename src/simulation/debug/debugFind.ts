/**
 * `debug.find` (docs/plan/simulation-debug-commands.md §6.2): the id of the first thing that meets
 * the conditions, in a fixed order, so one scenario file runs on many maps. No random draws.
 * The host finds states, burgs, cells and markets; an extension registers a finder for its own
 * records (Characters: `character`).
 */

import { worldContext } from "@/context/worldContext";
import type { Burg, State } from "@/types/models";

export interface DebugFindRequest {
  kind: string;
  where?: Record<string, unknown>;
  order?: string;
}

export interface DebugFinder {
  /** Condition keys this finder understands; any other key is an error (a typo must not match everything). */
  readonly keys: readonly string[];
  readonly orders: readonly string[];
  /** Matching ids, already in `order` (the first entry of `orders` when omitted). */
  find(where: Record<string, unknown>, order: string): number[];
}

const finders = new Map<string, DebugFinder>();

/** Registers a finder for `kind`. Returns the unregister function. */
export function registerDebugFinder(kind: string, finder: DebugFinder): () => void {
  if (finders.has(kind)) throw new Error(`debug.find: kind ${kind} is already registered`);
  finders.set(kind, finder);
  return () => {
    if (finders.get(kind) === finder) finders.delete(kind);
  };
}

/** Whether thing `id` meets the condition's value; throws on a value of the wrong type. */
export type DebugFindCondition = (id: number, value: unknown) => boolean;

const conditions = new Map<string, Map<string, DebugFindCondition>>();

/**
 * Adds condition `key` to another owner's kind, e.g. Economy's `hasDeposit` on the host's
 * `cell` (§6.2). Applied after the kind's own conditions; returns the unregister function.
 */
export function registerDebugFindCondition(kind: string, key: string, condition: DebugFindCondition): () => void {
  const forKind = conditions.get(kind) ?? new Map<string, DebugFindCondition>();
  if (forKind.has(key)) throw new Error(`debug.find: condition ${kind}.${key} is already registered`);
  forKind.set(key, condition);
  conditions.set(kind, forKind);
  return () => {
    if (forKind.get(key) === condition) forKind.delete(key);
  };
}

/** The first matching id, or an error when nothing matches. */
export function debugFind(request: DebugFindRequest): { id: number } {
  const finder = finders.get(request?.kind) ?? HOST_FINDERS[request?.kind];
  if (!finder) throw new Error(`debug.find: unknown kind ${request?.kind}`);
  const where = request.where ?? {};
  const extra = conditions.get(request.kind);
  const own: Record<string, unknown> = {};
  const added: [DebugFindCondition, unknown][] = [];
  for (const [key, value] of Object.entries(where)) {
    if (finder.keys.includes(key)) own[key] = value;
    else if (extra?.has(key)) added.push([extra.get(key)!, value]);
    else throw new Error(`debug.find: ${request.kind} has no condition ${key}`);
  }
  const order = request.order ?? finder.orders[0];
  if (!finder.orders.includes(order)) throw new Error(`debug.find: ${request.kind} cannot be ordered by ${order}`);
  const id = finder
    .find(own, order)
    .find(candidate => added.every(([condition, value]) => condition(candidate, value)));
  if (id === undefined) throw new Error(`debug.find: no ${request.kind} matches ${JSON.stringify(where)}`);
  return { id };
}

// ---------------------------------------------------------------------------------------------

const num = (where: Record<string, unknown>, key: string): number | undefined => {
  const value = where[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`debug.find: ${key} must be a number`);
  return value;
};
const bool = (where: Record<string, unknown>, key: string): boolean | undefined => {
  const value = where[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`debug.find: ${key} must be true or false`);
  return value;
};
const str = (where: Record<string, unknown>, key: string): string | undefined => {
  const value = where[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value) throw new Error(`debug.find: ${key} must be a name`);
  return value;
};
const ids = (where: Record<string, unknown>, key: string): Set<number> => {
  const value = where[key];
  if (value === undefined) return new Set();
  if (!Array.isArray(value) || value.some(id => !Number.isInteger(id)))
    throw new Error(`debug.find: ${key} must be ids`);
  return new Set(value as number[]);
};

function liveStates(): State[] {
  return (worldContext.pack.states ?? []).filter(state => state?.i > 0 && !state.removed);
}
function liveBurgs(): Burg[] {
  return (worldContext.pack.burgs ?? []).filter((burg): burg is Burg => Boolean(burg?.i) && !burg.removed);
}

const byId = (a: { i?: number }, b: { i?: number }) => (a.i ?? 0) - (b.i ?? 0);
/** Descending by `value`, then ascending id, so equal values keep a fixed order. */
const byValueDesc =
  <T extends { i?: number }>(value: (item: T) => number) =>
  (a: T, b: T) =>
    value(b) - value(a) || byId(a, b);

const statePeople = (state: State) => (state.rural ?? 0) + (state.urban ?? 0);

const STATE_FINDER: DebugFinder = {
  keys: ["minBurgs", "hasPort", "neighborOf", "notIn", "form"],
  orders: ["id", "population", "area"],
  find(where, order) {
    const minBurgs = num(where, "minBurgs");
    const hasPort = bool(where, "hasPort");
    const neighborOf = num(where, "neighborOf");
    const notIn = ids(where, "notIn");
    const form = str(where, "form");
    const portStates = new Set(
      liveBurgs()
        .filter(burg => (burg.port ?? 0) > 0)
        .map(burg => burg.state ?? 0)
    );
    const states = liveStates().filter(
      state =>
        !notIn.has(state.i) &&
        (form === undefined || state.form === form) &&
        (minBurgs === undefined || (state.burgs ?? 0) >= minBurgs) &&
        (hasPort === undefined || portStates.has(state.i) === hasPort) &&
        (neighborOf === undefined || (state.neighbors ?? []).includes(neighborOf))
    );
    states.sort(
      order === "population" ? byValueDesc(statePeople) : order === "area" ? byValueDesc(s => s.area ?? 0) : byId
    );
    return states.map(state => state.i);
  }
};

const BURG_FINDER: DebugFinder = {
  keys: ["state", "port", "capital", "minPopulation", "hasMarket", "notIn"],
  orders: ["id", "population"],
  find(where, order) {
    const state = num(where, "state");
    const port = bool(where, "port");
    const capital = bool(where, "capital");
    const minPopulation = num(where, "minPopulation");
    const hasMarket = bool(where, "hasMarket");
    const notIn = ids(where, "notIn");
    const burgs = liveBurgs().filter(
      burg =>
        !notIn.has(burg.i ?? 0) &&
        (state === undefined || burg.state === state) &&
        (port === undefined || (burg.port ?? 0) > 0 === port) &&
        (capital === undefined || Boolean(burg.capital) === capital) &&
        (minPopulation === undefined || (burg.population ?? 0) >= minPopulation) &&
        (hasMarket === undefined || (burg.market ?? 0) > 0 === hasMarket)
    );
    burgs.sort(order === "population" ? byValueDesc(burg => burg.population ?? 0) : byId);
    return burgs.map(burg => burg.i ?? 0);
  }
};

/** Height at and above which a cell is land (FMG convention). */
const LAND_HEIGHT = 20;

const CELL_FINDER: DebugFinder = {
  keys: ["state", "land", "hasBurg", "notIn"],
  orders: ["id"],
  find(where) {
    const state = num(where, "state");
    const land = bool(where, "land") ?? true;
    const hasBurg = bool(where, "hasBurg");
    const notIn = ids(where, "notIn");
    const cells = worldContext.pack.cells;
    const out: number[] = [];
    const count = cells?.i?.length ?? 0;
    for (let cell = 0; cell < count; cell++) {
      if (notIn.has(cell)) continue;
      if (cells.h[cell] >= LAND_HEIGHT !== land) continue;
      if (state !== undefined && cells.state[cell] !== state) continue;
      if (hasBurg !== undefined && cells.burg[cell] > 0 !== hasBurg) continue;
      out.push(cell);
    }
    return out;
  }
};

const MARKET_FINDER: DebugFinder = {
  keys: ["state", "burg", "notIn"],
  orders: ["id"],
  find(where) {
    const state = num(where, "state");
    const burg = num(where, "burg");
    const notIn = ids(where, "notIn");
    const markets = new Set<number>();
    for (const candidate of liveBurgs()) {
      const market = candidate.market ?? 0;
      if (market <= 0 || notIn.has(market)) continue;
      if (state !== undefined && candidate.state !== state) continue;
      if (burg !== undefined && candidate.i !== burg) continue;
      markets.add(market);
    }
    return [...markets].sort((a, b) => a - b);
  }
};

const HOST_FINDERS: Readonly<Record<string, DebugFinder>> = {
  state: STATE_FINDER,
  burg: BURG_FINDER,
  cell: CELL_FINDER,
  market: MARKET_FINDER
};
