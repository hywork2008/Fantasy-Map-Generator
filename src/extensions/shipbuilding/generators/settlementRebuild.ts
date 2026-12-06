/**
 * Shipbuilding around Tools' rebuild of the towns or States and the economy's initialization
 * (docs/plan/economy/regeneration-balance.md §16.5).
 *
 * - berthHullsAfterEconomyReset(): the economy's initialization drops the caravans, the overseas expeditions and the
 *   ballast passages it was counting. The hulls bound to them berth where they are, or at their next or home port;
 *   navy escorts go back on patrol. Without it they would stay at sea, bound to a caravan that no longer exists.
 * - repointShipbuilding(): the queues, tech points, completed counts and hulls re-pointed from the old town and
 *   State ids to the new ones (simulation/settlementRebuild.ts). A queue with no town carrying it on is dropped;
 *   a hull's ports go to the nearest port town, its owner to the State that holds its old one's place.
 */

import { getShipbuildingRuntimeState } from "@/extensions/shipbuilding/shipbuildingContext";
import { mapSettlementId, type SettlementIdMap } from "@/simulation/settlementRebuild";

interface PortBurg {
  i?: number;
  removed?: boolean;
  port?: number;
  state?: number;
  x: number;
  y: number;
  capital?: number;
}

/** The hulls the economy no longer counts: berthed (merchants, idle navy) or back on patrol (escorts). */
export function berthHullsAfterEconomyReset(): number {
  let berthed = 0;
  for (const hull of Object.values(getShipbuildingRuntimeState().hulls)) {
    if (hull.duty === "overseas" || hull.overseasExpeditionId != null) {
      hull.overseasExpeditionId = null;
      hull.caravanId = null;
      hull.nextBurgId = null;
      hull.routeProgress = 0;
      hull.status = "voyage";
      hull.currentBurgId = null;
      hull.duty = "patrol";
      berthed++;
      continue;
    }
    if (hull.owner !== "market") continue;
    if (hull.status !== "cargo" && hull.status !== "voyage" && hull.caravanId == null) continue;
    hull.currentBurgId = hull.currentBurgId ?? hull.nextBurgId ?? hull.homeBurgId;
    hull.status = "docked";
    hull.nextBurgId = null;
    hull.caravanId = null;
    hull.routeProgress = 0;
    hull.duty = "idle";
    hull.maintenanceDays = undefined;
    berthed++;
  }
  return berthed;
}

const addTo = (record: Record<string | number, number>, key: string | number, value: number) => {
  if (!value) return;
  record[key] = (record[key] ?? 0) + value;
};

/** Re-points the Shipbuilding state through `ids`. Returns the hulls dropped for want of any port. */
export function repointShipbuilding(ids: SettlementIdMap, burgs: readonly unknown[]): { droppedHulls: number } {
  const runtime = getShipbuildingRuntimeState();
  const ports = (burgs as (PortBurg | undefined)[]).filter((burg): burg is PortBurg =>
    Boolean(burg?.i && !burg.removed && burg.port)
  );
  const portIds = new Set(ports.map(port => port.i!));

  // A port for an old town: the town carrying it on if a port, else the nearest port (inside its State's place first).
  const portCache = new Map<number, number>();
  const portFor = (oldBurgId: number | null | undefined): number => {
    if (!oldBurgId) return 0;
    const cached = portCache.get(oldBurgId);
    if (cached !== undefined) return cached;
    const successor = mapSettlementId(ids.burgs.successor, oldBurgId);
    let port = portIds.has(successor) ? successor : 0;
    const old = ids.oldBurgs[oldBurgId];
    if (!port && old) {
      const state = mapSettlementId(ids.states.territory, old.state);
      let best = Infinity;
      for (const pass of [true, false]) {
        for (const candidate of ports) {
          if (pass && (candidate.state ?? 0) !== state) continue;
          const dx = candidate.x - old.x;
          const dy = candidate.y - old.y;
          const distance = dx * dx + dy * dy;
          if (distance < best) {
            best = distance;
            port = candidate.i!;
          }
        }
        if (port) break;
      }
    }
    portCache.set(oldBurgId, port);
    return port;
  };

  const queues: typeof runtime.queues = {};
  for (const [burgId, entry] of Object.entries(runtime.queues)) {
    const now = mapSettlementId(ids.burgs.successor, Number(burgId));
    if (now && !queues[now]) queues[now] = entry;
  }
  runtime.queues = queues;
  const surplusQueues: typeof runtime.surplusQueues = {};
  for (const [burgId, entry] of Object.entries(runtime.surplusQueues)) {
    const now = mapSettlementId(ids.burgs.successor, Number(burgId));
    if (now && !surplusQueues[now]) surplusQueues[now] = entry;
  }
  runtime.surplusQueues = surplusQueues;

  const techPoints: Record<number, number> = {};
  for (const [stateId, points] of Object.entries(runtime.stateTechPoints)) {
    const now = mapSettlementId(ids.states.territory, Number(stateId));
    if (now) addTo(techPoints, now, points);
  }
  runtime.stateTechPoints = techPoints;
  // Fleet targets follow the States (a State merged into another adds its own); a State left with
  // none gets one by the generation rule when its yard is next seen (shipyard-build-speed.md §5.1).
  if (runtime.stateFleetTargets) {
    const targets: Record<number, number> = {};
    for (const [stateId, target] of Object.entries(runtime.stateFleetTargets)) {
      const now = mapSettlementId(ids.states.territory, Number(stateId));
      if (now) targets[now] = (targets[now] ?? 0) + target;
    }
    runtime.stateFleetTargets = targets;
  }
  // The yard that laid an order's hull down keeps it under its new id; one with no successor
  // leaves it to the nearest yard.
  for (const order of Object.values(runtime.merchantHullOrders ?? {})) {
    if (order.build?.yardBurgId === undefined) continue;
    order.build.yardBurgId = mapSettlementId(ids.burgs.successor, order.build.yardBurgId) || undefined;
  }

  const ownerFor = (owner: string, ownerId: number): number =>
    owner === "state" ? mapSettlementId(ids.states.territory, ownerId) : portFor(ownerId);
  const completed: Record<string, number> = {};
  for (const [key, count] of Object.entries(runtime.completedHulls)) {
    const [owner, ownerId, ...shipClass] = key.split(":");
    const now = ownerFor(owner, Number(ownerId));
    if (now) addTo(completed, `${owner}:${now}:${shipClass.join(":")}`, count);
  }
  runtime.completedHulls = completed;

  let droppedHulls = 0;
  for (const [id, hull] of Object.entries(runtime.hulls)) {
    const home = portFor(hull.homeBurgId);
    const owner = ownerFor(hull.owner, hull.ownerId);
    if (!home || !owner) {
      delete runtime.hulls[Number(id)];
      droppedHulls++;
      continue;
    }
    hull.homeBurgId = home;
    hull.ownerId = owner;
    if (hull.currentBurgId != null) hull.currentBurgId = portFor(hull.currentBurgId) || home;
    if (hull.nextBurgId != null) hull.nextBurgId = portFor(hull.nextBurgId) || home;
  }
  return { droppedHulls };
}
