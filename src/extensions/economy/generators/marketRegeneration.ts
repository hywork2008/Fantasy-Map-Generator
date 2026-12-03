import { getMarketCellColumn, getMarkets, getWorldContext } from "../economyContext";
import { FoodProduction } from "./foodProduction";
import { readdressTrade } from "./marketDissolution";
import { Markets } from "./markets-generator";
import { SaltLogistics } from "./saltLogistics";
import { restartSettlementPeriod } from "./settlementReport";

/**
 * Replaces the markets and their territories in a world that already runs. Ids are dealt out anew, so cargo still on
 * the way is re-addressed to the market that now serves the old one's centre, not to whichever took its number.
 */
export function replaceMarkets(): void {
  const { burgs } = getWorldContext().pack;
  const centerCells = new Map(getMarkets().map(market => [market.i, burgs[market.centerBurgId]?.cell]));
  Markets.generate(true);
  const marketByCell = getMarketCellColumn();
  readdressTrade(id => {
    const cell = centerCells.get(id);
    return (cell !== undefined && marketByCell[cell]) || id;
  });
  SaltLogistics.generate();
}

/**
 * `replaceMarkets` on its own, without the rest of the economy. The old markets' cash and granaries go with them, so
 * the new ones are endowed here from the start profile, all alike. Left unendowed, the first market read in the next
 * month would be endowed past the accounts and the others would draw on their towns' treasuries.
 */
export function regenerateMarketNetwork(): void {
  replaceMarkets();
  FoodProduction.seedFoodLedgerBootstrap();
  restartSettlementPeriod();
}
