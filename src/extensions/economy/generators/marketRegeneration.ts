import { FoodProduction } from "./foodProduction";
import { Markets } from "./markets-generator";
import { SaltLogistics } from "./saltLogistics";
import { restartSettlementPeriod } from "./settlementReport";

/**
 * Replaces the markets and their territories in a world that already runs. The old markets' cash and granaries go with
 * them, so the new ones are endowed here from the start profile, all alike. Left unendowed, the first market read in
 * the next month would be endowed past the accounts and the others would draw on their towns' treasuries.
 */
export function regenerateMarketNetwork(): void {
  Markets.generate(true);
  SaltLogistics.generate();
  FoodProduction.seedFoodLedgerBootstrap();
  restartSettlementPeriod();
}
