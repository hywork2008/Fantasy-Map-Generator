/**
 * Tools' rebuild of the towns, the States or the population (Burgs, Settlement Pattern, States, Population) and what
 * the extensions are told around it (docs/plan/economy/regeneration-balance.md §15, §16).
 *
 * Before the rebuild Tools captures the towns, States and provinces (captureSettlements), and after it builds the map
 * from their old ids to the new ones (buildSettlementIdMap). The events, dispatched on `document` and relayed to the
 * simulation's listeners, come in this order:
 *
 * 1. SETTLEMENTS_REBUILDING_EVENT: Economy clears itself while the old towns and States still hold their money.
 * 2. (the rebuild)
 * 3. SETTLEMENTS_REBUILT_EVENT with `phase: "records"`: the records naming a town, State or province by id are
 *    re-pointed through the map, or made again, as the user's settings say (people, ships).
 * 4. the same with `phase: "economy"`: Economy is made again on the new towns and States, paying the people's purses
 *    from the roster the records phase left.
 * 5. the same with `phase: "assets"`: what a new map makes after the economy (the first fleets) is made again.
 *
 * The rebuilt events always follow the rebuilding one, even when the rebuild throws.
 */

export const SETTLEMENTS_REBUILDING_EVENT = "fmg:settlements-rebuilding";
export const SETTLEMENTS_REBUILT_EVENT = "fmg:settlements-rebuilt";

/** The rebuilt event's phases, in the order they are dispatched. */
export const SETTLEMENT_REBUILD_PHASES = ["records", "economy", "assets"] as const;
export type SettlementRebuildPhase = (typeof SETTLEMENT_REBUILD_PHASES)[number];

/** What happens to the people (Characters, Nobility) when the towns or States are rebuilt. */
export const SETTLEMENT_REBUILD_PEOPLE_MODES = ["initialize", "repoint"] as const;
export type SettlementRebuildPeopleMode = (typeof SETTLEMENT_REBUILD_PEOPLE_MODES)[number];
export const DEFAULT_SETTLEMENT_REBUILD_PEOPLE: SettlementRebuildPeopleMode = "initialize";

/** What happens to the ships, shipyards and their queues (Shipbuilding). */
export const SETTLEMENT_REBUILD_SHIPS_MODES = ["repoint", "initialize"] as const;
export type SettlementRebuildShipsMode = (typeof SETTLEMENT_REBUILD_SHIPS_MODES)[number];
export const DEFAULT_SETTLEMENT_REBUILD_SHIPS: SettlementRebuildShipsMode = "repoint";

/**
 * One kind's old ids to new ones; 0 (or a missing key) is none.
 * - `territory`: what the old one's place belongs to now. Many old ids may share one new id. For records that say
 *   where someone or something is (a person's home, a ship's port).
 * - `successor`: what carries on the old one itself (its name, seats, titles, queues). One to one, often none.
 */
export interface SettlementIdLinks {
  readonly territory: Readonly<Record<number, number>>;
  readonly successor: Readonly<Record<number, number>>;
}

export interface SettlementIdMap {
  readonly burgs: SettlementIdLinks;
  readonly states: SettlementIdLinks;
  readonly provinces: SettlementIdLinks;
  /** The old towns' places and States, for a reader that wants a different nearest town (a port). */
  readonly oldBurgs: Readonly<Record<number, { x: number; y: number; cell: number; state: number }>>;
}

export interface SettlementsRebuildDetail {
  /** The Tools button: regenerateBurgs, regenerateSettlementPattern, regenerateStates or regeneratePopulation. */
  readonly target: string;
}

export interface SettlementsRebuiltDetail extends SettlementsRebuildDetail {
  readonly phase: SettlementRebuildPhase;
  readonly ids: SettlementIdMap;
  readonly people: SettlementRebuildPeopleMode;
  readonly ships: SettlementRebuildShipsMode;
}

/** A new id from a map, 0 when there is none. */
export function mapSettlementId(links: Readonly<Record<number, number>>, id: number | undefined | null): number {
  if (!id) return 0;
  return links[id] ?? 0;
}

interface PlaceRecord {
  i?: number;
  removed?: boolean;
}
interface BurgRecord extends PlaceRecord {
  cell: number;
  x: number;
  y: number;
  state?: number;
}
interface StateRecord extends PlaceRecord {
  capital?: number;
  center?: number;
}
interface ProvinceRecord extends PlaceRecord {
  center?: number;
}

/** The part of the pack the map is built from. */
export interface SettlementPack {
  burgs: unknown[];
  states: unknown[];
  provinces: unknown[];
  cells: { burg: ArrayLike<number>; state: ArrayLike<number>; province: ArrayLike<number>; p: ArrayLike<unknown> };
}

interface Captured<T> {
  readonly id: number;
  readonly record: T;
}

export interface SettlementSnapshot {
  readonly burgs: readonly (Captured<BurgRecord> & { cell: number; x: number; y: number; state: number })[];
  readonly states: readonly (Captured<StateRecord> & { capitalCell: number })[];
  readonly provinces: readonly (Captured<ProvinceRecord> & { center: number })[];
  readonly cellState: Uint32Array;
  readonly cellProvince: Uint32Array;
}

const live = <T extends PlaceRecord>(records: unknown[]): T[] =>
  (records as (T | undefined)[]).filter((record): record is T => Boolean(record?.i && !record.removed));

/** The towns, States and provinces before a rebuild. Records are kept by reference: a locked one keeps its object. */
export function captureSettlements(pack: SettlementPack): SettlementSnapshot {
  const burgs = live<BurgRecord>(pack.burgs).map(record => ({
    id: record.i!,
    record,
    cell: record.cell,
    x: record.x,
    y: record.y,
    state: record.state ?? 0
  }));
  const burgCell = new Map(burgs.map(burg => [burg.id, burg.cell]));
  const states = live<StateRecord>(pack.states).map(record => ({
    id: record.i!,
    record,
    capitalCell: (record.capital && burgCell.get(record.capital)) ?? record.center ?? -1
  }));
  const provinces = live<ProvinceRecord>(pack.provinces).map(record => ({
    id: record.i!,
    record,
    center: record.center ?? -1
  }));
  return {
    burgs,
    states,
    provinces,
    cellState: Uint32Array.from(pack.cells.state),
    cellProvince: Uint32Array.from(pack.cells.province)
  };
}

/**
 * Successors one to one: a new id taken by a record that survived is not given to another old one, and of the old
 * ids that would take the same new id only `pick` keeps it.
 */
function oneToOne(
  identity: Map<number, number>,
  candidates: Map<number, number>,
  pick: (oldIds: number[], newId: number) => number | undefined
): Record<number, number> {
  const successor: Record<number, number> = {};
  const taken = new Set<number>();
  for (const [oldId, newId] of identity) {
    successor[oldId] = newId;
    taken.add(newId);
  }
  const byNew = new Map<number, number[]>();
  for (const [oldId, newId] of candidates) {
    if (identity.has(oldId) || !newId || taken.has(newId)) continue;
    byNew.set(newId, [...(byNew.get(newId) ?? []), oldId]);
  }
  for (const [newId, oldIds] of byNew) {
    const oldId = oldIds.length === 1 ? oldIds[0] : pick(oldIds, newId);
    if (oldId !== undefined) successor[oldId] = newId;
  }
  return successor;
}

/** The map from the old ids in `before` to the ids in `pack` after the rebuild (regeneration-balance.md §16.2). */
export function buildSettlementIdMap(before: SettlementSnapshot, pack: SettlementPack): SettlementIdMap {
  const cells = pack.cells;
  const burgsNow = live<BurgRecord>(pack.burgs);
  const statesNow = live<StateRecord>(pack.states);
  const provincesNow = live<ProvinceRecord>(pack.provinces);
  const cellCount = cells.state.length;
  const inCells = (cell: number) => cell >= 0 && cell < cellCount;

  // Towns: the same record, else the town on the same cell, else the nearest (inside the cell's State first).
  const burgIdentity = new Map<number, number>();
  const burgObjects = new Map(burgsNow.map(burg => [burg as unknown, burg.i!]));
  for (const old of before.burgs) {
    const now = burgObjects.get(old.record);
    if (now) burgIdentity.set(old.id, now);
  }
  const nearestBurg = (x: number, y: number, state: number): number => {
    let best = 0;
    let bestDistance = Infinity;
    for (const pass of [true, false]) {
      for (const burg of burgsNow) {
        if (pass && (burg.state ?? 0) !== state) continue;
        const dx = burg.x - x;
        const dy = burg.y - y;
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = burg.i!;
        }
      }
      if (best) return best;
    }
    return best;
  };
  const burgTerritory: Record<number, number> = {};
  const burgSameCell = new Map<number, number>();
  const oldBurgs: Record<number, { x: number; y: number; cell: number; state: number }> = {};
  for (const old of before.burgs) {
    oldBurgs[old.id] = { x: old.x, y: old.y, cell: old.cell, state: old.state };
    const identity = burgIdentity.get(old.id);
    const onCell = inCells(old.cell) ? cells.burg[old.cell] : 0;
    if (!identity && onCell) burgSameCell.set(old.id, onCell);
    burgTerritory[old.id] =
      identity ?? (onCell || nearestBurg(old.x, old.y, inCells(old.cell) ? cells.state[old.cell] : 0));
  }
  const burgSuccessor = oneToOne(burgIdentity, burgSameCell, () => undefined);

  // States: the same record, else the State that holds the old capital's cell now.
  const stateIdentity = new Map<number, number>();
  const stateObjects = new Map(statesNow.map(state => [state as unknown, state.i!]));
  for (const old of before.states) {
    const now = stateObjects.get(old.record);
    if (now) stateIdentity.set(old.id, now);
  }
  const stateTerritory: Record<number, number> = {};
  for (const old of before.states)
    stateTerritory[old.id] = stateIdentity.get(old.id) ?? (inCells(old.capitalCell) ? cells.state[old.capitalCell] : 0);
  const burgCellNow = new Map(burgsNow.map(burg => [burg.i!, burg.cell]));
  const stateCapitalCell = new Map(
    statesNow.map(state => [state.i!, (state.capital && burgCellNow.get(state.capital)) ?? state.center ?? -1])
  );
  const stateCandidates = new Map(
    Object.entries(stateTerritory).map(([oldId, newId]) => [Number(oldId), newId] as [number, number])
  );
  // Of the old States that fall in one new State, the one that held its capital's cell carries it on.
  const stateSuccessor = oneToOne(stateIdentity, stateCandidates, (oldIds, newId) => {
    const cell = stateCapitalCell.get(newId) ?? -1;
    const holder = inCells(cell) ? before.cellState[cell] : 0;
    return oldIds.includes(holder) ? holder : undefined;
  });

  // Provinces: the same record, else the province that holds the old centre now.
  const provinceIdentity = new Map<number, number>();
  const provinceObjects = new Map(provincesNow.map(province => [province as unknown, province.i!]));
  for (const old of before.provinces) {
    const now = provinceObjects.get(old.record);
    if (now) provinceIdentity.set(old.id, now);
  }
  const provinceTerritory: Record<number, number> = {};
  for (const old of before.provinces)
    provinceTerritory[old.id] = provinceIdentity.get(old.id) ?? (inCells(old.center) ? cells.province[old.center] : 0);
  const provinceCenter = new Map(provincesNow.map(province => [province.i!, province.center ?? -1]));
  const provinceCandidates = new Map(
    Object.entries(provinceTerritory).map(([oldId, newId]) => [Number(oldId), newId] as [number, number])
  );
  const provinceSuccessor = oneToOne(provinceIdentity, provinceCandidates, (oldIds, newId) => {
    const cell = provinceCenter.get(newId) ?? -1;
    const holder = inCells(cell) ? before.cellProvince[cell] : 0;
    return oldIds.includes(holder) ? holder : undefined;
  });

  return {
    burgs: { territory: burgTerritory, successor: burgSuccessor },
    states: { territory: stateTerritory, successor: stateSuccessor },
    provinces: { territory: provinceTerritory, successor: provinceSuccessor },
    oldBurgs
  };
}

/**
 * The rebuild with its events, in order (the module comment): `dispatch` sends an event (on `document` in the
 * browser, on `simEvents` where there is no document). Shared by Tools and the tests.
 */
export async function runSettlementsRebuild(options: {
  readonly target: string;
  readonly pack: () => SettlementPack;
  readonly people: SettlementRebuildPeopleMode;
  readonly ships: SettlementRebuildShipsMode;
  readonly dispatch: (event: CustomEvent) => void;
  readonly rebuild: () => void | Promise<void>;
  /**
   * Binds the extensions' per-town and per-State values to the records again (bindExtensionStateSlices): a new record
   * has no accessor, and a locked one renumbered still reads its old id's value.
   */
  readonly bind: () => void;
}): Promise<void> {
  const { target, people, ships, dispatch } = options;
  const before = captureSettlements(options.pack());
  const detail: SettlementsRebuildDetail = { target };
  dispatch(new CustomEvent(SETTLEMENTS_REBUILDING_EVENT, { detail }));
  try {
    await options.rebuild();
  } finally {
    options.bind();
    const ids = buildSettlementIdMap(before, options.pack());
    for (const phase of SETTLEMENT_REBUILD_PHASES) {
      const rebuilt: SettlementsRebuiltDetail = { target, phase, ids, people, ships };
      dispatch(new CustomEvent(SETTLEMENTS_REBUILT_EVENT, { detail: rebuilt }));
    }
  }
}
