import {
  getMarkets,
  getMerchantTransportLedgers,
  getOrCreateFaunaStockTable,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getLandTransportDefinition } from "./tradeCargo";

const CIVILIAN_MOUNT_RESERVE_FRACTION = 0.45;

function cohortTotal(cohorts: { young: number; breeding: number; old: number }): number {
  return Math.max(0, cohorts.young) + Math.max(0, cohorts.breeding) + Math.max(0, cohorts.old);
}

// "Desert" (added 2026-08-23, docs/plan/modern-urban-water-treatment-and-governance.md — split off
// of Nomadic so oasis/caravan cultures no longer force steppe-pastoralist growth costs) belongs
// here too: arid caravan states default to camels at least as strongly as grassland Nomadic ones.
function isCamelState(stateId: number): boolean {
  const { pack } = getWorldContext();
  const cultureId = pack.states[stateId]?.culture;
  const type = cultureId !== undefined ? pack.cultures[cultureId]?.type : undefined;
  return type === "Nomadic" || type === "Desert";
}

function getDomesticMountStock(stateId: number): number | undefined {
  const { pack } = getWorldContext();
  const species = isCamelState(stateId) ? "Camels" : "Horses";
  const table = getOrCreateFaunaStockTable();
  if (!table) return undefined;

  let found = false;
  let total = 0;
  for (const cellId of pack.cells.i) {
    if (pack.cells.state[cellId] !== stateId) continue;
    const cohorts = table[`${String(cellId)}:${species}`];
    if (!cohorts) continue;
    found = true;
    total += cohortTotal(cohorts);
  }
  return found ? total : undefined;
}

/**
 * Horses in the convoys of the state's merchants, counted as animals like the herd and the riders:
 * one vehicle is a convoy of twenty to sixty beasts (tradeCargo.ts `convoyDraftAnimals`). Convoys
 * go with horses only, so a camel-riding state's herd is untouched.
 */
function getMerchantDraftRequirement(stateId: number): number {
  if (isCamelState(stateId)) return 0;
  const { pack } = getWorldContext();
  const marketsById = new Map(getMarkets().map(market => [market.i, market]));
  let required = 0;

  for (const ledger of getMerchantTransportLedgers()) {
    const market = marketsById.get(ledger.marketId);
    const marketBurg = market ? pack.burgs[market.centerBurgId] : undefined;
    if (!marketBurg || marketBurg.state !== stateId) continue;

    for (const asset of ledger.landAssets) {
      const definition = getLandTransportDefinition(asset.assetId);
      if (!definition) continue;
      const vehicles = asset.available + asset.reserved + asset.inTransit + asset.maintenance;
      required += Math.max(0, vehicles) * definition.convoyDraftAnimals;
    }
  }

  return required;
}

/**
 * Returns the state-wide number of mounts available to the army after preserving household,
 * breeding and merchant transport use. Undefined means the fauna model has not seeded data yet.
 */
export function getStateMountedCapacity(stateId: number): number | undefined {
  const stock = getDomesticMountStock(stateId);
  if (stock === undefined) return undefined;
  const civilianReserve = Math.ceil(stock * CIVILIAN_MOUNT_RESERVE_FRACTION);
  return Math.max(0, Math.floor(stock - civilianReserve - getMerchantDraftRequirement(stateId)));
}
