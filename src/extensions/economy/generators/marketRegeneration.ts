import { getMarketCellColumn, getMarkets, getWorldContext } from "../economyContext";
import { reanchorBurgWorks } from "./burgWorksMarkets";
import { ExportStaging } from "./exportStaging";
import { FoodProduction } from "./foodProduction";
import { readdressStandingRecords, readdressTrade } from "./marketDissolution";
import { clearFlowDiagnostics } from "./marketFlowDiagnostics";
import { Markets } from "./markets-generator";
import { clearMerchantIntelligence } from "./merchantIntelligence";
import { MetallurgWork } from "./metallurgWork";
import { Minting } from "./minting";
import { SaltLogistics } from "./saltLogistics";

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

/**
 * `replaceMarkets` on its own, without the rest of the economy. The old markets' cash and granaries go with them, so
 * the new ones are endowed here from the start profile, all alike. Left unendowed, the first market read in the next
 * month would be endowed past the accounts and the others would draw on their towns' treasuries. The caller ends its
 * whole regeneration with `restartSettlementPeriod`.
 */
export function regenerateMarketNetwork(): void {
  replaceMarkets();
  FoodProduction.seedFoodLedgerBootstrap();
}
