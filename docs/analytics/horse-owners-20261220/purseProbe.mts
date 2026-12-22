// The farm families' purse against their working horses' shoes and harness: each month, summed over the markets, the
// rural household wealth (getRuralHouseholdWealth), the month's town budget (getRuralTownSpend) and its goods part,
// the mean rural monthly income (getMeanRuralMonthlyIncome x rural people is not kept; the sum of the markets' means
// is), and the horse goods' month: lots needed and their cost at the price. docs/analytics/horse-owners-20261220.md.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getMarkets } from "../../../src/extensions/economy/economyContext";
import { getHorseMarketsByState } from "../../../src/extensions/economy/generators/horseIronwareBudget";
import {
  getMeanRuralMonthlyIncome,
  getRuralHouseholdWealth,
  getRuralTownSpend
} from "../../../src/extensions/economy/generators/householdWealth";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const r = (v: number) => Math.round(v * 100) / 100;
writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= Number(length); month++) {
  // Before the month: the budget the smiths' floor reads.
  let wealth = 0;
  let townBudget = 0;
  let income = 0;
  for (const market of getMarkets()) {
    if (!market?.foodLedger) continue;
    wealth += getRuralHouseholdWealth(market);
    townBudget += getRuralTownSpend(market);
    income += getMeanRuralMonthlyIncome(market);
  }
  let shoeCost = 0;
  let harnessCost = 0;
  for (const entries of getHorseMarketsByState().values())
    for (const entry of entries)
      entry.orders.forEach((order, index) => {
        if (index === 0) shoeCost += order.needed * order.price;
        else harnessCost += order.needed * order.price;
      });
  await advanceWorld(host, { months: 1 });
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      wealth: r(wealth),
      townBudget: r(townBudget),
      goodsBudget: r(townBudget * (1 - getMarketSettings().ruralTownPaymentShare)),
      meanIncomeSum: r(income),
      shoeCost: r(shoeCost),
      harnessCost: r(harnessCost)
    })}\n`
  );
}
process.exit(0);
