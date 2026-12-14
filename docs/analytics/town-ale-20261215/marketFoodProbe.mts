// The towns' grain market by market (docs/plan/town-purse-intra-month.md P5 result 6). Each month, per market: the
// towns' grain need and what they got, the part they could not pay for and the part the granary lacked, the grain
// bought from the villages, imported, the brewers' yearly grain, the granary, the overflow, the unsold harvest, the
// staple price and the towns' unpaid share.
// Rows: { month, markets: [[i, townPeople, urbanNeed, urbanSupplied, urbanBudgetGap, urbanStockGap, bought, imported,
// brewingGrainDemand, granary, overflow, unsoldHarvest, staplePrice, urbanUnpaidGrainShare, exportedSincePurchase,
// householdWealth, householdSpendable, townTreasury]] }: the last three summed over the market's towns at month end.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS, world settings from
// PROBE_WORLD_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getStapleFoodGood } from "../../../src/extensions/economy/generators/foodProduction";
import { getUrbanHouseholdSpendable } from "../../../src/extensions/economy/generators/householdWealth";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on",
  "fmg-shipyard-material-reach-check": "on",
  ...JSON.parse(process.env.PROBE_WORLD_SETTINGS || "{}")
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: unknown, digits = 2) =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : 0;

function granaryStock(ledger: any): number {
  let total = 0;
  for (const bucket of Object.values(ledger?.stapleCropInventories ?? {}) as any[])
    total += (bucket.age0 ?? 0) + (bucket.age1 ?? 0) + (bucket.age2 ?? 0) + (bucket.age3 ?? 0);
  return total;
}

writeFileSync(output, `${JSON.stringify({ header: true, file: input, world: process.env.PROBE_WORLD_SETTINGS })}\n`);
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const staple = getStapleFoodGood()?.i ?? -1;
  const people = new Map<number, number>();
  const purse = new Map<number, number[]>();
  for (const burg of getWorldContext().pack.burgs as any[]) {
    if (!burg?.i || burg.removed) continue;
    people.set(burg.market, (people.get(burg.market) ?? 0) + (burg.population || 0));
    const row = purse.get(burg.market) ?? [0, 0, 0];
    row[0] += getHouseholdWealth(burg.i);
    row[1] += getUrbanHouseholdSpendable(burg);
    row[2] += burg.treasury ?? 0;
    purse.set(burg.market, row);
  }
  const markets = (getMarkets().filter(Boolean) as any[]).map(market => {
    const ledger = market.foodLedger;
    const c = ledger?.monthlyConsumption ?? {};
    return [
      market.i,
      round(people.get(market.i) ?? 0, 3),
      round(c.urbanNeed),
      round(c.urbanSupplied),
      round(c.urbanBudgetGap),
      round(c.urbanStockGap),
      round(ledger?.foodProduced),
      round(ledger?.satisfiedImport),
      round(ledger?.brewingGrainDemand),
      round(granaryStock(ledger)),
      round(ledger?.storageOverflow),
      round(ledger?.unsoldHarvest),
      round(market.goods?.[staple]?.price, 3),
      round(ledger?.urbanUnpaidGrainShare, 3),
      round(ledger?.exportedSincePurchase),
      round(purse.get(market.i)?.[0] ?? 0),
      round(purse.get(market.i)?.[1] ?? 0),
      round(purse.get(market.i)?.[2] ?? 0)
    ];
  });
  appendFileSync(output, `${JSON.stringify({ month, markets })}\n`);
  console.error(`[market-food] month ${month}`);
}
process.exit(0);
