// The lead of each market after N months (docs/analytics/coinage-price-level-20261222.md §5): Lead Ingot stock, price ÷
// value, the raw-goods pricing demand (rawGoodDemand), the village churches' monthly lead and the lead the market's
// furnaces pour. Usage (repo root): npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { getGoods, getMarketCellColumn, getMarkets, getSmelterOperations, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getRuralPopulationByMarket } from "../../../src/extensions/economy/generators/householdWealth";
import { getParishLeadMonthlyTons } from "../../../src/extensions/economy/generators/ironwareHouseholds";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
await advanceWorld(host, { months: Number(months) });
const lead = getGoods().find(g => g.name === "Lead Ingot")!;
const rate = Math.max(1, getWorldContext().populationRate ?? 1);
const rural = getRuralPopulationByMarket(getMarketCellColumn());
const furnaces = new Map<number, number>();
for (const s of getSmelterOperations()) if (s.active) furnaces.set(s.marketId, (furnaces.get(s.marketId) ?? 0) + 1);
console.log("market | stock t | price÷value | pricing demand t/mo | parish t/mo | furnaces");
for (const m of getMarkets()) {
  if (!m) continue;
  const g = m.goods[lead.i];
  console.log(
    `${m.i} | ${(g?.stock ?? 0).toFixed(1)} | ${((g?.price ?? 0) / lead.value).toFixed(2)} | ${(m.rawGoodDemand?.[lead.i] ?? 0).toFixed(2)} | ${getParishLeadMonthlyTons((rural.get(m.i) ?? 0) * rate).toFixed(2)} | ${furnaces.get(m.i) ?? 0}`
  );
}
