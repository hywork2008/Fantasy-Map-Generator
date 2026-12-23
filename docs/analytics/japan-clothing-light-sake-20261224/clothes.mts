// What stops the clothes of a Japanese map's homes and towns (docs/plan/clothing-light-sake-japan.md §5): the last
// month's home diagnostics and textile state of each market, and the year's labour used against its capacity.
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { getMarkets, getGoods } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(process.argv[2])));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
setMarketSettings({ harvestVariability: 0 });
const nameOf = new Map(getGoods().map(good => [good.i, good.name]));
await advanceWorld(host, { months: Number(process.argv[3]) });
for (const market of getMarkets() as any[]) {
  const made = market.ruralTextileProduction ?? {};
  const { homeDiagnostic, beddingDiagnostic, ...rest } = made;
  console.log(JSON.stringify({ market: market.i, garden: market.gardenFlaxStock, ...rest, status: homeDiagnostic?.status, need: homeDiagnostic?.garmentNeed, unmet: homeDiagnostic?.garmentUnmetAfterHome }));
  for (const route of homeDiagnostic?.routes ?? []) console.log("  ", nameOf.get(route.productGoodId), route.pass, nameOf.get(route.inputGoodId), JSON.stringify({ need: route.needLimitLots, cash: route.cashLimitLots, stock: route.stockLimitLots, labour: route.laborLimitLots, made: route.producedLots, why: route.primary }));
  console.log("   textile", JSON.stringify(market.textileLedger ?? market.householdTextiles ?? {}).slice(0, 1200));
}
process.exit(0);
