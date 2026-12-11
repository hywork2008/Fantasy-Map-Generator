import type { WorldRoster } from "./types";

export interface RegionBorderNeighbor {
  stateId: number;
  name: string;
  relation: string;
  borderKind: "land";
  counterpartOrgIds: string[];
}

export interface RegionRosterContext {
  organizationId: string;
  territoryName: string;
  stateId: number;
  scopedOrganizationIds: string[];
  burgCount: number;
  regimentCount: number;
  borderKind: "land" | null;
  borderNeighborStates: RegionBorderNeighbor[];
  coHolderHoldingIds: string[];
}

export interface RegionOrganizationScopeResult {
  stateId: number;
  territoryName: string;
  scopedOrganizationIds: string[];
  burgCount: number;
  regimentCount: number;
  garrisonRegimentIds: number[];
  territoryCells: Set<number>;
}

export interface RegionRosterHint {
  territoryName?: string | null;
  stateId?: number | null;
  borderKind?: "land" | null;
  borderNeighborStates?: RegionBorderNeighbor[];
  coHolderHoldingIds?: string[];
}

interface HoldingSliceEntry {
  id: number;
  stateId: number;
  dignity?: string | null;
  holderKind?: string;
  retiredYear?: number;
  seatName?: string;
  seatBurgId?: number;
  provinceIds?: number[];
  cellIds?: number[];
  shares?: { cellId: number; basisPoints: number }[];
}

interface WorldCellsView {
  i?: ArrayLike<number>;
  c?: ArrayLike<ArrayLike<number>>;
  state?: ArrayLike<number>;
  province?: ArrayLike<number>;
  h?: ArrayLike<number>;
}

interface WorldView {
  pack?: {
    states?: ReadonlyArray<
      | {
          i?: number;
          name?: string;
          removed?: boolean;
          diplomacy?: readonly unknown[];
          military?: ReadonlyArray<{ i: number; cell: number }>;
        }
      | undefined
    >;
    provinces?: ReadonlyArray<
      { i?: number; name?: string; state?: number; burg?: number; removed?: boolean } | undefined
    >;
    burgs?: ReadonlyArray<{ i?: number; name?: string; state?: number; cell?: number; removed?: boolean } | undefined>;
    cells?: WorldCellsView;
  };
}

interface SimulationView {
  extensions?: {
    nobility?: Record<string, unknown>;
  };
}

const DIGNITY_RANK: Readonly<Record<string, number>> = {
  duke: 10,
  landgrave: 9,
  count: 8,
  earl: 8,
  jarl: 8,
  magnate: 8,
  viscount: 7,
  baron: 6,
  banneret: 5,
  knight: 4
};

function isLandCell(cells: WorldCellsView | undefined, cellId: number): boolean {
  const height = cells?.h?.[cellId];
  return typeof height === "number" ? height >= 20 : true;
}

function readHoldings(simulationContext: SimulationView | undefined): HoldingSliceEntry[] {
  const raw = simulationContext?.extensions?.nobility?.holdings;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is HoldingSliceEntry =>
      !!entry &&
      typeof entry === "object" &&
      typeof (entry as HoldingSliceEntry).id === "number" &&
      typeof (entry as HoldingSliceEntry).stateId === "number" &&
      (entry as HoldingSliceEntry).retiredYear === undefined
  );
}

export function resolveTerritoryCellsForOrganization(
  world: WorldView,
  simulationContext: SimulationView | undefined,
  organizationId: string
): { stateId: number; territoryName: string; cells: Set<number> } {
  const pack = world?.pack;
  const cells = pack?.cells;
  const totalCells = cells?.i?.length ?? cells?.state?.length ?? 0;

  const holdingMatch = /^holding:(\d+)$/.exec(organizationId);
  if (holdingMatch) {
    const holdingId = Number(holdingMatch[1]);
    const holding = readHoldings(simulationContext).find(h => h.id === holdingId);
    if (holding) {
      const cellSet = new Set<number>();
      for (const id of holding.cellIds ?? []) cellSet.add(id);
      for (const share of holding.shares ?? []) {
        if (share.basisPoints > 0) cellSet.add(share.cellId);
      }
      if (!cellSet.size && holding.provinceIds?.length && cells?.province) {
        const provinceSet = new Set(holding.provinceIds);
        for (let id = 0; id < totalCells; id++) {
          if (cells.state?.[id] === holding.stateId && provinceSet.has(cells.province[id]) && isLandCell(cells, id)) {
            cellSet.add(id);
          }
        }
      }
      if (!cellSet.size && holding.seatBurgId) {
        const seatCell = pack?.burgs?.[holding.seatBurgId]?.cell;
        if (typeof seatCell === "number" && seatCell >= 0) cellSet.add(seatCell);
      }
      return {
        stateId: holding.stateId,
        territoryName: holding.seatName || `Holding ${holding.id}`,
        cells: cellSet
      };
    }
  }

  const provinceMatch = /^province:(\d+)$/.exec(organizationId);
  if (provinceMatch) {
    const provinceId = Number(provinceMatch[1]);
    const province = pack?.provinces?.[provinceId];
    const stateId = province?.state ?? 0;
    const cellSet = new Set<number>();
    if (cells?.province && stateId > 0) {
      for (let id = 0; id < totalCells; id++) {
        if (cells.state?.[id] === stateId && cells.province[id] === provinceId && isLandCell(cells, id)) {
          cellSet.add(id);
        }
      }
    }
    return {
      stateId,
      territoryName: province?.name || `Province ${provinceId}`,
      cells: cellSet
    };
  }

  const stateMatch = /^state:(\d+)/.exec(organizationId);
  if (stateMatch) {
    const stateId = Number(stateMatch[1]);
    const state = pack?.states?.[stateId];
    const cellSet = new Set<number>();
    if (cells?.state && stateId > 0) {
      for (let id = 0; id < totalCells; id++) {
        if (cells.state[id] === stateId && isLandCell(cells, id)) cellSet.add(id);
      }
    }
    return {
      stateId,
      territoryName: state?.name || `State ${stateId}`,
      cells: cellSet
    };
  }

  return { stateId: 0, territoryName: organizationId, cells: new Set<number>() };
}

export function resolveRegionOrganizationScope(
  roster: WorldRoster,
  world: WorldView,
  simulationContext: SimulationView | undefined,
  organizationId: string
): RegionOrganizationScopeResult {
  const pack = world?.pack;
  const activeOrgIds = new Set(roster.organizations.filter(o => !o.archived).map(o => o.id));
  const orgById = new Map(roster.organizations.map(o => [o.id, o]));
  const territory = resolveTerritoryCellsForOrganization(world, simulationContext, organizationId);
  const org = orgById.get(organizationId);
  const stateId = territory.stateId || org?.stateId || 0;
  const territoryName = org?.name || territory.territoryName;

  const scoped = new Set<string>();
  if (activeOrgIds.has(organizationId)) scoped.add(organizationId);

  let burgCount = 0;
  for (const burg of pack?.burgs ?? []) {
    if (!burg?.i || burg.removed) continue;
    if (typeof burg.cell !== "number" || !territory.cells.has(burg.cell)) continue;
    const burgOrgId = `burg:${burg.i}`;
    if (!activeOrgIds.has(burgOrgId)) continue;
    scoped.add(burgOrgId);
    burgCount++;
  }

  let regimentCount = 0;
  const garrisonRegimentIds: number[] = [];
  const state = stateId > 0 ? pack?.states?.[stateId] : undefined;
  for (const regiment of state?.military ?? []) {
    if (!territory.cells.has(regiment.cell)) continue;
    garrisonRegimentIds.push(regiment.i);
    const militaryId = `state:${stateId}:military:regiment:${regiment.i}`;
    const referenceId = `state:${stateId}:regiment:${regiment.i}`;
    if (activeOrgIds.has(militaryId)) {
      scoped.add(militaryId);
      regimentCount++;
    } else if (activeOrgIds.has(referenceId)) {
      scoped.add(referenceId);
      regimentCount++;
    }
  }

  return {
    stateId,
    territoryName,
    scopedOrganizationIds: [...scoped],
    burgCount,
    regimentCount,
    garrisonRegimentIds,
    territoryCells: territory.cells
  };
}

function resolveCounterpartOrgIdAtCell(
  pack: WorldView["pack"],
  holdings: readonly HoldingSliceEntry[],
  cellId: number,
  stateId: number
): string {
  const stateHoldings = holdings.filter(h => h.stateId === stateId);
  const direct = stateHoldings.filter(h => h.cellIds?.includes(cellId));
  if (direct.length > 0) {
    const nonCrown = direct.filter(h => h.holderKind !== "crown");
    const chosen = (nonCrown.length ? nonCrown : direct).sort((a, b) => a.id - b.id)[0];
    return `holding:${chosen.id}`;
  }
  const shared = stateHoldings
    .map(holding => ({
      holding,
      bp: holding.shares?.find(s => s.cellId === cellId && s.basisPoints > 0)?.basisPoints ?? 0
    }))
    .filter(entry => entry.bp > 0);
  if (shared.length > 0) {
    const secular = shared.filter(entry => entry.holding.holderKind === "character");
    const nonCrown = shared.filter(entry => entry.holding.holderKind !== "crown");
    const candidates = secular.length ? secular : nonCrown.length ? nonCrown : shared;
    candidates.sort(
      (a, b) =>
        b.bp - a.bp ||
        (DIGNITY_RANK[b.holding.dignity ?? ""] ?? 0) - (DIGNITY_RANK[a.holding.dignity ?? ""] ?? 0) ||
        a.holding.id - b.holding.id
    );
    return `holding:${candidates[0].holding.id}`;
  }
  const provinceId = pack?.cells?.province?.[cellId] ?? 0;
  const province = provinceId > 0 ? pack?.provinces?.[provinceId] : undefined;
  if (province && !province.removed) return `province:${provinceId}`;
  return `state:${stateId}`;
}

export function resolveRegionRosterContext(
  roster: WorldRoster,
  world: WorldView,
  simulationContext: SimulationView | undefined,
  organizationId: string,
  hint?: RegionRosterHint
): RegionRosterContext {
  const scope = resolveRegionOrganizationScope(roster, world, simulationContext, organizationId);
  const pack = world?.pack;
  const cells = pack?.cells;
  const stateId = scope.stateId || hint?.stateId || 0;
  const holdings = readHoldings(simulationContext);

  let borderNeighborStates: RegionBorderNeighbor[] = [];
  if (cells?.c && cells.state && stateId > 0 && scope.territoryCells.size > 0) {
    const state = pack?.states?.[stateId];
    const neighborTable: ArrayLike<ArrayLike<number>> = cells.c;
    const stateTable: ArrayLike<number> = cells.state;
    const neighborMap = new Map<number, Set<string>>();
    for (const c of scope.territoryCells) {
      const adjacent: ArrayLike<number> | undefined = neighborTable[c];
      if (!adjacent) continue;
      for (let k = 0; k < adjacent.length; k++) {
        const n: number = adjacent[k];
        if (!isLandCell(cells, n)) continue;
        const nStateId = stateTable[n] ?? 0;
        if (nStateId <= 0 || nStateId === stateId) continue;
        const neighborState = pack?.states?.[nStateId];
        if (!neighborState || neighborState.removed) continue;
        const counterpartOrgId = resolveCounterpartOrgIdAtCell(pack, holdings, n, nStateId);
        const orgSet = neighborMap.get(nStateId) ?? new Set<string>();
        orgSet.add(counterpartOrgId);
        neighborMap.set(nStateId, orgSet);
      }
    }
    borderNeighborStates = [...neighborMap.entries()]
      .sort(([a], [b]) => a - b)
      .map(([neighborStateId, counterpartOrgIds]) => {
        const neighborState = pack?.states?.[neighborStateId];
        const relation =
          typeof state?.diplomacy?.[neighborStateId] === "string" ? state.diplomacy[neighborStateId] : "Neutral";
        return {
          stateId: neighborStateId,
          name: neighborState?.name || `State ${neighborStateId}`,
          relation,
          borderKind: "land" as const,
          counterpartOrgIds: [...counterpartOrgIds].sort((a, b) => a.localeCompare(b))
        };
      });
  } else if (hint?.borderNeighborStates) {
    borderNeighborStates = hint.borderNeighborStates;
  }

  let coHolderHoldingIds = hint?.coHolderHoldingIds ? [...hint.coHolderHoldingIds] : [];
  const holdingMatch = /^holding:(\d+)$/.exec(organizationId);
  if (holdingMatch && !hint?.coHolderHoldingIds) {
    const primaryId = Number(holdingMatch[1]);
    const primary = holdings.find(h => h.id === primaryId);
    if (primary?.shares?.length) {
      const sharedCells = new Set(primary.shares.filter(s => s.basisPoints > 0).map(s => s.cellId));
      coHolderHoldingIds = holdings
        .filter(
          h =>
            h.id !== primary.id &&
            h.stateId === primary.stateId &&
            h.holderKind !== "crown" &&
            h.shares?.some(s => s.basisPoints > 0 && sharedCells.has(s.cellId))
        )
        .sort((a, b) => a.id - b.id)
        .map(h => `holding:${h.id}`);
    }
  }

  return {
    organizationId,
    territoryName: scope.territoryName || hint?.territoryName || organizationId,
    stateId,
    scopedOrganizationIds: scope.scopedOrganizationIds,
    burgCount: scope.burgCount,
    regimentCount: scope.regimentCount,
    borderKind: borderNeighborStates.length > 0 ? "land" : (hint?.borderKind ?? null),
    borderNeighborStates,
    coHolderHoldingIds
  };
}
