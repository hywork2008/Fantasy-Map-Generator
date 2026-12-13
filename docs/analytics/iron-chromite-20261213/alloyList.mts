/**
 * docs/plan/iron-supply.md §26.23 (copied from iron-nickel-laterite-20261213/lateriteList.mts): the smelters of a map that work a deposit yielding nickel or chromium beside iron,
 * with their market, town State, yields (t/year) and whether the State has adopted ALLOY_SEPARATION_TECHNOLOGY.
 * Usage: npx tsx lateriteList.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { getWorksStateId, ALLOY_SEPARATION_TECHNOLOGY } from "../../../src/extensions/economy/generators/mineOperations";
import { isTechnologyAtLeast } from "../../../src/generators/technologyProgress";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const bytes = readFileSync(process.argv[2]);
const host = await createNodeSimulationHost();
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const deposits = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
for (const smelter of getSmelterOperations()) {
  const deposit = deposits.get(smelter.depositId);
  if (!deposit || !deposit.commodities.includes("iron") || deposit.commodities.length < 2) continue;
  const stateId = getWorksStateId(smelter.burgId);
  console.log(
    JSON.stringify({
      smelter: smelter.i,
      market: smelter.marketId,
      type: deposit.type,
      yields: Object.fromEntries(deposit.yields.map(y => [y.commodity, y.annualCapacityTons])),
      state: stateId,
      separates: isTechnologyAtLeast(ALLOY_SEPARATION_TECHNOLOGY, stateId, "adopted"),
      capacity: smelter.annualCapacityTons
    })
  );
}
