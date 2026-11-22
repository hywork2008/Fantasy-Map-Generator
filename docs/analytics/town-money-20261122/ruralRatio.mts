/**
 * Rural and town people by market at the start of map 2103 (economy-calibration-standard.md §4 item 4), with the
 * market's rural purse, its farm families' town need per head and its subsistence wage after one month.
 *
 *   npx tsx docs/analytics/town-money-20261122/ruralRatio.mts <map.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMarketRuralPopulation } from "../../../src/extensions/economy/generators/marketPopulation";
import { getRuralTownSpend } from "../../../src/extensions/economy/generators/householdWealth";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
await advanceWorld(host, { months: 1 });
const world = getWorldContext();
const rate = world.populationRate ?? 1000;
const urbanization = world.urbanization ?? 1;
const rows = getMarkets().filter(Boolean).map(m => {
  const towns = world.pack.burgs.filter(b => b?.i && !b.removed && b.market === m.i);
  return {
    i: m.i,
    rural: getMarketRuralPopulation(world, m.i),
    town: towns.reduce((s, b) => s + (b.population ?? 0) * rate * urbanization, 0),
    towns: towns.length,
    ports: towns.filter(b => b.port).length,
    purse: m.foodLedger?.ruralHouseholdWealth ?? 0,
    needPerHead: m.foodLedger?.ruralTownNeedPerHead ?? null,
    spend: getRuralTownSpend(m)
  };
});
writeFileSync(output, JSON.stringify(rows));
console.log("done", rows.length);
