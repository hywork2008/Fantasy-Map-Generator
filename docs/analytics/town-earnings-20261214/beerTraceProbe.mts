// Traces the towns' consigned Beer through one month's settlement steps (docs/plan/town-purse-intra-month.md P3):
// after each step, over all markets, the Beer consigned and not yet sold ([units, worth]), the market's `craft` claim
// on Beer, the Beer in market stock and the Beer paid for to towns so far.
// Usage (repo root): npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setCraftMoneyObserver } from "../../../src/extensions/economy/generators/craftMoneyObserver";
import { craftClaims } from "../../../src/extensions/economy/generators/payables";
import { setSettlementStepObserver } from "../../../src/extensions/economy/generators/settlementSteps";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const beer = (getGoods() as any[]).find(good => good.name === "Beer").i;
let made = 0;
let consigned = 0;
let paid = 0;
setCraftMoneyObserver(event => {
  if (event.goodId !== beer) return;
  if (event.kind === "make") made += event.units;
  if (event.kind === "consigned") consigned += event.units;
  if (event.kind === "consignmentPay") paid += event.units;
});
const r = (value: number) => Math.round(value);
let last = "";
setSettlementStepObserver(path => {
  let held = 0;
  let claim = 0;
  let stock = 0;
  for (const market of getMarkets().filter(Boolean) as any[]) {
    for (const row of Object.values(market.marketTreasury?.craftConsigned?.[beer] ?? {}) as [number, number][])
      held += row[0];
    for (const byGood of Object.values(craftClaims(market.marketTreasury) ?? {}) as any[])
      claim += byGood?.[beer]?.[0] ?? 0;
    stock += market.goods[beer]?.stock ?? 0;
  }
  const line = `made ${r(made)} consigned ${r(consigned)} held ${r(held)} claim ${r(claim)} paid ${r(paid)} stock ${r(stock)}`;
  if (line !== last) console.log(`${path}: ${line}`);
  last = line;
});
for (let month = 1; month <= Number(length); month++) {
  console.log(`--- month ${month}`);
  await advanceWorld(host, { months: 1 });
}
process.exit(0);
