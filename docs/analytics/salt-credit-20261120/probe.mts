/**
 * Salt credit probe (docs/analytics/salt-credit-20261120.md): what holds the markets' summer Salt orders
 * below the saltworks' capacity. Every month, per market: the Salt order (saltOrderLimit), stock and price,
 * and the treasury it is paid from (balance and what is set aside before Salt: rural grain payable, open
 * trade commitments, trade payables, Salt payables), and the parts of the Salt price reference (price
 * level, money level, landed cost); and the state Salt ledgers.
 *
 *   FMG_SETTINGS='{}' npx tsx docs/analytics/salt-credit-20261120/probe.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getStateSaltLedgers } from "../../../src/extensions/economy/context/industry";
import { getOpenAccountCommitments } from "../../../src/extensions/economy/generators/merchantTradeCapital";
import { getMarketPriceLevel, getMoneyPriceLevelForMarket } from "../../../src/extensions/economy/generators/currencySufficiency";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 20);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const goods = getGoods();
const saltId = goods.find(g => g.name === "Salt")!.i;
const grainId = goods.find(g => g.name === "Grain")!.i;
const total = (record?: Record<string, number>) => Object.values(record ?? {}).reduce((a, v) => a + Math.max(0, v), 0);
const snaps: unknown[] = [];
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  const committed = getOpenAccountCommitments();
  const markets = getMarkets()
    .filter(m => m?.goods)
    .map(m => {
      const t = m.marketTreasury;
      return {
        i: m.i,
        order: m.saltOrderLimit,
        stock: m.goods[saltId]?.stock ?? 0,
        price: m.goods[saltId]?.price ?? 0,
        level: getMarketPriceLevel(m),
        money: getMoneyPriceLevelForMarket(m),
        landed: m.saltLandedUnitCost ?? 0,
        grainPrice: m.goods[grainId]?.price ?? 0,
        balance: t?.balance ?? 0,
        ruralGrainPayable: t?.ruralGrainPayable ?? 0,
        committed: committed.get(m.i) ?? 0,
        tradePayables: total(t?.tradePayables),
        saltPayable: total(t?.saltPayables),
        ruralSaltReceivable: t?.ruralSaltReceivable ?? 0
      };
    });
  const ledgers = getStateSaltLedgers().map(l => ({
    stateId: l.stateId,
    provision: l.monthlyProvisionBags,
    output: l.monthlyOutputBags,
    imported: l.monthlyImportedBags,
    unmetHousehold: l.monthlyUnmetHouseholdBags,
    unmetLivestock: l.monthlyUnmetLivestockBags
  }));
  snaps.push({ month, saltValue: goods.find(g => g.i === saltId)!.value, markets, ledgers });
  console.log(`month ${month}`);
}
writeFileSync(output, JSON.stringify({ snaps }));
