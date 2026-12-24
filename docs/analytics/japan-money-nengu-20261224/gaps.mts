// Where and when the towns of a Japanese map find no grain (docs/plan/money-nengu-japan.md §4.3): one line a month and
// market with a gap: need, gap, grain held by crop, what was offered and bought, the purchase cap's expected offers.
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getCellArea } from "../../../src/generators/earthRegionPeople";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });
const world = getWorldContext() as any;
const names = new Map(getGoods().map(good => [good.i, good.name.slice(0, 3)]));
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  for (const market of getMarkets()) {
    const ledger = market.foodLedger as any;
    const eaten = ledger.monthlyConsumption;
    if (!(eaten?.urbanStockGap > 0) && process.env.ALL !== "1") continue;
    const held = Object.entries(ledger.stapleCropInventories ?? {})
      .map(([id, l]: any) => `${names.get(Number(id))}${Math.round(l.age0 + l.age1 + l.age2 + (l.age3 ?? 0))}`)
      .join(" ");
    console.log(
      `${month} ${getCellArea(world, world.pack.burgs[market.centerBurgId].cell)?.name} need ${Math.round(eaten.urbanNeed)} gap ${Math.round(eaten.urbanStockGap ?? 0)} rural draw ${Math.round(eaten.ruralFromMarket ?? 0)} | ${held} | offers ${ledger.offeredIntakeByMonth?.map((v: number) => Math.round(v / 100) / 10).join(",")}`
    );
  }
}
process.exit(0);
