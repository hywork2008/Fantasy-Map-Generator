import {
  getMarketCellColumn,
  getMarkets,
  getWorldContext,
  setMarkets,
  setStrategicLaborMarkets
} from "../economyContext";
import { reanchorBurgWorks } from "./burgWorksMarkets";
import { ExportStaging } from "./exportStaging";
import { moveFarmHoldings } from "./householdWealth";
import {
  absorbMarketHoldings,
  type CancelledClaims,
  noCancelledClaims,
  readdressMarketHoldings,
  readdressStandingRecords,
  readdressTrade
} from "./marketDissolution";
import { clearFlowDiagnostics } from "./marketFlowDiagnostics";
import { Markets } from "./markets-generator";
import type { Market } from "./marketTypes";
import { clearMerchantIntelligence } from "./merchantIntelligence";
import { MerchantTradeCapital } from "./merchantTradeCapital";
import { MetallurgWork } from "./metallurgWork";
import { MineOperations } from "./mineOperations";
import { Minting } from "./minting";
import { moveProvisionsToNewMarkets } from "./newMarketProvisions";
import { markRetailInventoryDirty } from "./retailInventory";
import { SaltLogistics } from "./saltLogistics";
import { SmelterOperations } from "./smelterOperations";

/** The market whose centre lies nearest to a cell, for a place that no market's territory covers. */
function nearestMarketId(cell: number): number | undefined {
  const { burgs, cells } = getWorldContext().pack;
  const [x, y] = cells.p[cell];
  let best: number | undefined;
  let bestDistance = Infinity;
  for (const market of getMarkets()) {
    const center = burgs[market.centerBurgId];
    const dx = center.x - x;
    const dy = center.y - y;
    const distance = dx * dx + dy * dy;
    if (distance >= bestDistance) continue;
    best = market.i;
    bestDistance = distance;
  }
  return best;
}

/**
 * Replaces the markets and their territories in a world that already runs. Ids are dealt out anew, so cargo still on
 * the way is re-addressed to the market that now serves the old one's centre, not to whichever took its number. Warehouse
 * lots left with one market at both ends go back to its shelves; a caravan already loaded delivers there.
 */
export function replaceMarkets(): void {
  const { burgs } = getWorldContext().pack;
  const centerCells = new Map(getMarkets().map(market => [market.i, burgs[market.centerBurgId]?.cell]));
  Markets.generate(true);
  const marketByCell = getMarketCellColumn();
  const next = (id: number) => {
    const cell = centerCells.get(id);
    if (cell === undefined) return id;
    return marketByCell[cell] || nearestMarketId(cell) || id;
  };
  readdressTrade(next);
  readdressStandingRecords(next);
  ExportStaging.returnSelfAddressedLots();
  reanchorBurgWorks();
  Minting.reanchorMints();
  MetallurgWork.realignOrders();
  // Both read the old ids as the new markets': the houses' agents, and the trade that sizes the vehicle fleets.
  clearMerchantIntelligence();
  clearFlowDiagnostics();
  SaltLogistics.generate();
}

/** What a re-partition did: the market ids founded, each absorbed id with the id that took it, and claims cancelled. */
export interface RepartitionResult {
  founded: number[];
  absorbed: [number, number][];
  cancelled: CancelledClaims;
}

const squaredDistance = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};

/**
 * Redraws the market network in a running world as a re-partition (`組み替え`, docs/plan/economy/regeneration-balance.md
 * §4.2): the centres are chosen as at generation, but money, goods, claims and debts stay with their owners.
 *
 * - A new market whose territory holds one or more old centres continues one of those markets, record and id: the one
 *   with the same centre, else the nearest. The others are absorbed into it (absorbMarketHoldings).
 * - An old market whose centre no new territory holds is absorbed into the market that took most of its farms.
 * - A new market with no old centre is founded as mid-game: its towns put up its capital (ensureTradeCapital).
 * - The farm families' cash and fibre follow their farms, and the new markets get their people's provisions.
 * - Everything that named an absorbed market is re-addressed to the market that took it.
 */
export function repartitionMarkets(): RepartitionResult {
  const { burgs } = getWorldContext().pack;
  const result: RepartitionResult = { founded: [], absorbed: [], cancelled: noCancelledClaims() };
  const old = getMarkets().slice();
  const centers = Markets.planMarketCenters();
  if (!centers.length) return result;
  const previous = getMarketCellColumn().slice();

  // Which new territory each old centre lies in, read from markets numbered by their place in `centers`.
  const sketch = centers.map((centerBurgId, index) => ({ i: index + 1, centerBurgId, goods: {} }) as unknown as Market);
  const preview = Markets.previewTerritories(sketch);
  const placeOf = (market: Market) => {
    const center = burgs[market.centerBurgId];
    return center?.i && !center.removed ? preview[center.cell] : 0;
  };
  const oldByPlace = new Map<number, Market[]>();
  for (const market of old) {
    const place = placeOf(market);
    if (place) oldByPlace.set(place, [...(oldByPlace.get(place) ?? []), market]);
  }

  let lastId = old.reduce((max, market) => Math.max(max, market.i), 0);
  const kept = new Set<Market>();
  const network = centers.map((centerBurgId, index) => {
    const candidates = oldByPlace.get(index + 1) ?? [];
    const center = burgs[centerBurgId];
    const keeper =
      candidates.find(market => market.centerBurgId === centerBurgId) ??
      candidates
        .map(market => ({ market, distance: squaredDistance(burgs[market.centerBurgId], center) }))
        .sort((a, b) => a.distance - b.distance || a.market.i - b.market.i)[0]?.market;
    if (keeper) {
      kept.add(keeper);
      keeper.centerBurgId = centerBurgId;
      return keeper;
    }
    const founded = Markets.newMarket(++lastId, centerBurgId);
    result.founded.push(founded.i);
    return founded;
  });

  // An absorbed market goes to the market continuing the place its centre lies in, else to the one that takes most
  // of its farms, else to the nearest centre.
  const leaving = old.filter(market => !kept.has(market));
  const into = new Map<number, Market>();
  for (const market of leaving) {
    let place = placeOf(market);
    if (!place) {
      const taken = new Map<number, number>();
      previous.forEach((owner, cellId) => {
        if (owner === market.i && preview[cellId]) taken.set(preview[cellId], (taken.get(preview[cellId]) ?? 0) + 1);
      });
      place = [...taken.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
    }
    const center = burgs[market.centerBurgId];
    const target =
      network[place - 1] ??
      (center
        ? network
            .map(candidate => ({ candidate, distance: squaredDistance(burgs[candidate.centerBurgId], center) }))
            .sort((a, b) => a.distance - b.distance || a.candidate.i - b.candidate.i)[0].candidate
        : network[0]);
    into.set(market.i, target);
  }

  const next = Markets.drawNetwork(network, leaving);
  moveFarmHoldings(previous, next);
  moveProvisionsToNewMarkets(previous, next);
  for (const market of leaving) {
    const target = into.get(market.i)!;
    absorbMarketHoldings(market, target, result.cancelled);
    result.absorbed.push([market.i, target.i]);
  }
  setMarkets(network.slice().sort((a, b) => a.i - b.i));
  const to = (id: number) => into.get(id)?.i ?? id;
  readdressMarketHoldings(
    to,
    leaving.map(market => market.i),
    result.cancelled
  );
  readdressTrade(to);
  ExportStaging.returnSelfAddressedLots();
  reanchorBurgWorks();
  Minting.reanchorMints();
  MetallurgWork.realignOrders();
  if (MineOperations.reanchorOperations()) SmelterOperations.generate();
  // Recomputed from the markets' towns each cycle; a cohort of the old territories must not be reused.
  setStrategicLaborMarkets([]);
  clearMerchantIntelligence();
  clearFlowDiagnostics();
  Markets.settleNetworkChange();
  markRetailInventoryDirty();
  // Founded markets take their capital from their towns, as a market founded mid-game does.
  for (const id of result.founded) {
    const market = getMarkets().find(candidate => candidate.i === id);
    if (market) MerchantTradeCapital.ensureTradeCapital(market);
  }
  return result;
}

/**
 * The markets' own regeneration (Tools, Markets Overview, Goods Editor, the gunpowder era): a re-partition, so it
 * moves money and goods but creates and destroys none (repartitionMarkets).
 */
export function regenerateMarketNetwork(): RepartitionResult {
  return repartitionMarkets();
}
