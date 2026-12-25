import { quadtree } from "d3-quadtree";
import FlatQueue from "flatqueue";
import {
  getGoodCellColumn,
  getMarkets,
  getWorldContext,
  setMarketCellColumn
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { getMarketGenerationSpacing } from "@/simulation/marketSettings";
import type { Market } from "../marketTypes";

/**
 * Frontier-style maps keep political control on small homelands. The merchants
 * who opened those homelands stay with the polity: one market per state, and
 * the market's catchment is exactly the state's governed land.
 */
export function usesStateBoundedTerritories(): boolean {
  const pattern = getWorldContext().options?.initialSettlementPattern;
  return pattern === "frontier" || pattern === "marches" || pattern === "scattered";
}

/**
 * Frontier merchants stay with their polity. A missing or foreign state id is
 * not a domestic pair, even when a river happens to connect two capitals.
 */
export function isDomesticTradePair(
  source: Pick<Burg, "state" | "cell">,
  target: Pick<Burg, "state" | "cell">
): boolean {
  if (!usesStateBoundedTerritories()) return true;
  const states = getWorldContext().pack.cells.state;
  const sourceState = source.state || states?.[source.cell] || 0;
  const targetState = target.state || states?.[target.cell] || 0;
  return sourceState > 0 && sourceState === targetState;
}

/**
 * The centre towns of a new market network, in the order their markets are numbered: one per State, or the
 * towns spaced by score (drawing on Math.random). Writes nothing.
 */
export function planMarketCenters(): number[] {
  return usesStateBoundedTerritories() ? planOneCenterPerState() : planSpacedCenters();
}

export function planOneCenterPerState(): number[] {
  const { burgs, states } = getWorldContext().pack;
  const centers: number[] = [];

  for (const state of states ?? []) {
    if (!state?.i || state.removed) continue;
    const capital = burgs[state.capital];
    const center =
      capital?.i && !capital.removed ? capital : burgs.find(burg => burg.i && !burg.removed && burg.state === state.i);
    if (!center?.i) continue;
    centers.push(center.i);
  }

  return centers;
}

export function planSpacedCenters(): number[] {
  // Score each burg by population; capitals and ports are weighted higher
  const scored = getWorldContext()
    .pack.burgs.map(burg => {
      let score = burg.population || 0;
      if (burg.capital) score *= 2.5;
      if (burg.port) score *= 1.2;
      score *= Math.random() * 2 + 0.5; // add some noise
      return { burg, score };
    })
    .sort((a, b) => b.score - a.score);

  // minSpacing scales with map size relative to burg count
  let minSpacing =
    getMarketGenerationSpacing(
      getWorldContext().graphWidth,
      getWorldContext().graphHeight,
      getWorldContext().pack.burgs.length
    ) | 0;

  const centers: number[] = [];
  const tree = quadtree<[number, number, number]>(
    [],
    d => d[0],
    d => d[1]
  );

  for (const { burg } of scored) {
    if (!burg.i || burg.removed) continue;
    const { x, y } = burg;
    const nearest = tree.find(x, y, minSpacing);
    if (!nearest) {
      centers.push(burg.i);
      tree.add([x, y, centers.length]);
      minSpacing += 1;
    }
  }

  return centers;
}

export function expandMarkets(markets: Market[], commit = true): Uint16Array {
  return usesStateBoundedTerritories()
    ? assignMarketsToStateTerritories(markets, commit)
    : floodFillMarketTerritories(markets, commit);
}

export function findMarketForState(stateId: number, markets: Market[] = getMarkets()): Market | undefined {
  if (!stateId) return undefined;
  const { burgs, states } = getWorldContext().pack;
  const capitalId = states?.[stateId]?.capital;
  if (capitalId) {
    const capitalMarket = markets.find(market => market.centerBurgId === capitalId);
    if (capitalMarket) return capitalMarket;
  }
  return markets.find(market => burgs[market.centerBurgId]?.state === stateId);
}

/**
 * One market per polity: every governed land cell belongs to that state's
 * merchants. Wilderness stays unassigned so a three-cell opening does not
 * swallow the continent.
 */
export function assignMarketsToStateTerritories(markets: Market[], commit = true): Uint16Array {
  const cells = getWorldContext().pack.cells;
  const burgs = getWorldContext().pack.burgs;
  const goodCellColumn = getGoodCellColumn();
  const cellMarket = new Uint16Array(cells.i.length);
  const marketByState = new Map<number, number>();
  const tradeCenters = {} as Record<number, boolean>;

  for (const market of markets) {
    const centerBurg = burgs[market.centerBurgId];
    if (!centerBurg) continue;
    tradeCenters[centerBurg.i!] = true;
    const stateId = centerBurg.state || cells.state?.[centerBurg.cell] || 0;
    if (stateId && !marketByState.has(stateId)) marketByState.set(stateId, market.i);
    cellMarket[centerBurg.cell] = market.i;
  }

  for (const cellId of cells.i) {
    const stateId = cells.state?.[cellId] ?? 0;
    const marketId = marketByState.get(stateId);
    if (!marketId) continue;
    if (cells.h[cellId] < 20 && !goodCellColumn[cellId]) continue;
    cellMarket[cellId] = marketId;
  }

  // Coastal water goods belong to the adjacent homeland, not a void market.
  for (const cellId of cells.i) {
    if (cellMarket[cellId] || cells.h[cellId] >= 20 || !goodCellColumn[cellId]) continue;
    for (const neighborId of cells.c[cellId] ?? []) {
      const neighborMarket = cellMarket[neighborId];
      if (neighborMarket) {
        cellMarket[cellId] = neighborMarket;
        break;
      }
    }
  }

  if (!commit) return cellMarket;
  setMarketCellColumn(cellMarket);

  for (const burg of burgs) {
    if (!burg.i || burg.removed) continue;
    burg.market = cellMarket[burg.cell] || 0;
    burg.plaza = burg.plaza || tradeCenters[burg.i] ? 1 : 0;
  }

  return cellMarket;
}

export function floodFillMarketTerritories(markets: Market[], commit = true): Uint16Array {
  const cells = getWorldContext().pack.cells;
  const goodCellColumn = getGoodCellColumn();
  const cellMarket = new Uint16Array(cells.i.length);
  const costs: number[] = [];
  type QueueEntry = { cellId: number; marketId: number; burg: Burg; priority: number };
  const queue = new FlatQueue<QueueEntry>();

  const MIN_COST = 1;
  const BASE_COST = 10;
  const DIFFERENT_STATE_COST = 100;
  const WATER_COST = 50;
  const WATER_COST_FOR_NON_PORTS = 50;
  const ISLAND_CHANGE_COST = 100;

  const tradeCenters = {} as Record<number, boolean>;
  for (const market of markets) {
    const centerBurg = getWorldContext().pack.burgs[market.centerBurgId];
    if (!centerBurg) continue;
    tradeCenters[centerBurg.i!] = true;

    const startCell = centerBurg.cell;
    cellMarket[startCell] = market.i;
    costs[startCell] = MIN_COST;

    queue.push({ cellId: startCell, marketId: market.i, burg: centerBurg, priority: 0 }, 0);
  }

  while (queue.length) {
    const { cellId, marketId, burg, priority } = queue.pop()!;

    for (const neighborId of cells.c[cellId]) {
      const isWater = cells.h[neighborId] < 20;
      let cost = BASE_COST;
      if (isWater) {
        cost += WATER_COST;
        if (burg.port !== cells.f[neighborId]) cost += WATER_COST_FOR_NON_PORTS;
      } else {
        if (cells.f[burg.cell] !== cells.f[neighborId]) cost += ISLAND_CHANGE_COST;
        if (cells.state[neighborId] && burg.state !== cells.state[neighborId]) cost += DIFFERENT_STATE_COST;
      }

      const totalCost = priority + cost;
      if (!costs[neighborId] || totalCost < costs[neighborId]) {
        costs[neighborId] = totalCost;
        queue.push({ cellId: neighborId, marketId, burg, priority: totalCost }, totalCost);

        const hasGood = Boolean(goodCellColumn[neighborId]);
        if (isWater && !hasGood) continue; // exclude water cells without goods

        cellMarket[neighborId] = marketId;
      }
    }
  }

  if (!commit) return cellMarket;
  setMarketCellColumn(cellMarket);

  for (const burg of getWorldContext().pack.burgs) {
    if (!burg.i || burg.removed) continue;
    burg.market = cellMarket[burg.cell] || 0;
    burg.plaza = burg.plaza || tradeCenters[burg.i] ? 1 : 0;
  }

  return cellMarket;
}
