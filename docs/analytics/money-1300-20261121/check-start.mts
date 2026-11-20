/**
 * Start-money check (docs/analytics/money-1300-20261121.md §7): loads a map, sets `startMoneyScale` after the
 * world is prepared (as a player would in Simulation settings), advances one month and prints the money held
 * before and after.
 *   FMG_SETTINGS='{"startMoneyScale":2}' npx tsx docs/analytics/money-1300-20261121/check-start.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { createMoneyFlowRecorder } from "../../../scripts/lib/observeViews.mts";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getEconomySlice } from "../../../src/extensions/economy/context/economyApi";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));
const recorder = createMoneyFlowRecorder(() => host.world);
const held = () =>
  Math.round(Object.entries(recorder.totals()).reduce((sum, [k, v]) => (k === "marketPayable" ? sum : sum + v), 0));
const before = { mark: getEconomySlice()?.startMoneyScale, money: held() };
await advanceWorld(host, { months: 1 });
console.log(JSON.stringify({ before, after: { mark: getEconomySlice()?.startMoneyScale, money: held() } }));
