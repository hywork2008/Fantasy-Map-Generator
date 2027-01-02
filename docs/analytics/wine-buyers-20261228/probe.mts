/**
 * Who takes the wine (docs/plan/wine-buyers.md, overstock-investigation-tasks.md T1): every month, for each good the
 * households take in settleFoodProcessingHouseholds, the units and money by channel and market (farm families in cash
 * or on account, towns in cash, on account, or for nothing), with each market's people, demand, stock, price, wine
 * made, wine-country share, farm income by good, purses and the farm families' budget in town.
 *
 *   npm run measure:maps -- --probe docs/analytics/wine-buyers-20261228/probe.mts --out <dir> --ext json <map.fmg>...
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { openCheckpoint } from "../../../scripts/lib/resumableRun.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import {
  getFoodProcessingProductionHeadroom,
  getMarketPeople,
  getMonthlyHouseholdDemand,
  getMonthlyHouseholdMarketDemand,
  getWineCountryShare,
  isWineCountry
} from "../../../src/extensions/economy/generators/foodProcessingLedger";
import { getBurgPeople } from "../../../src/extensions/economy/generators/fortValuation";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getRuralTownSpend } from "../../../src/extensions/economy/generators/householdWealth";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { getRuralHouseholdWealth } from "../../../src/extensions/economy/generators/ruralHouseholdWealth";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const months = Number(monthsArg ?? 36);
/** The household goods watched market by market; the other goods' money is kept as world totals. */
const WATCHED = ["Wine", "Cider", "Perry", "Honey", "Cheese", "Raisins", "Mead", "Beer", "Pomace Wine"];

const host = createNodeSimulationHost();
const run = openCheckpoint<{ snaps: unknown[] }>(output);
await host.loadArchive(run.archive ?? new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings(JSON.parse(process.env.FMG_SETTINGS ?? "{}"));

const r = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const nameOf = new Map(getGoods().map(good => [good.i, good.name]));
const watched = new Set(WATCHED);
type Pair = [units: number, money: number];
/** market -> good -> channel or flow -> [units, money] */
let byMarket: Record<number, Record<string, Record<string, Pair>>> = {};
/** good -> channel -> [units, money], every good */
let totals: Record<string, Record<string, Pair>> = {};
const add = (row: Record<string, Pair>, key: string, units: number, money: number) => {
  const pair = (row[key] ??= [0, 0]);
  pair[0] += units;
  pair[1] += money;
};
setMarketGoodMoneyObserver(event => {
  const name = nameOf.get(event.goodId ?? -1) ?? "?";
  add((totals[name] ??= {}), event.channel, event.units, event.amount);
  if (watched.has(name))
    add(((byMarket[event.marketId] ??= {})[name] ??= {}), `money:${event.channel}`, event.units, event.amount);
});
setGoodFlowObserver(flow => {
  const name = nameOf.get(flow.goodId);
  if (!name || !watched.has(name) || flow.marketId == null) return;
  add(((byMarket[flow.marketId] ??= {})[name] ??= {}), `${flow.direction}:${flow.category}`, flow.units, 0);
});

const state = run.state ?? { snaps: [] };
const roundRows = (rows: Record<string, Pair>) =>
  Object.fromEntries(Object.entries(rows).map(([key, [units, money]]) => [key, [r(units), r(money)]]));

for (let month = run.nextMonth; month <= months; month++) {
  byMarket = {};
  totals = {};
  const budgets = new Map(getMarkets().filter(Boolean).map(market => [market.i, getRuralTownSpend(market)]));
  await advanceWorld(host, { months: 1 });
  const { pack } = getWorldContext();
  const goods = getGoods().filter(good => watched.has(good.name));
  const markets = getMarkets()
    .filter(Boolean)
    .map(market => {
      const towns = pack.burgs.filter(burg => burg.i && !burg.removed && burg.market === market.i);
      const town = towns.reduce((sum, burg) => sum + getBurgPeople(burg), 0);
      return {
        market: market.i,
        people: r(getMarketPeople(market), 0),
        town: r(town, 0),
        wineCountry: isWineCountry(market),
        wineShare: r(getWineCountryShare(market), 4),
        ruralPurse: r(getRuralHouseholdWealth(market)),
        townPurse: r(towns.reduce((sum, burg) => sum + getHouseholdWealth(burg.i), 0)),
        ruralTownSpend: r(budgets.get(market.i) ?? 0),
        payable: market.payableShares ?? null,
        goods: Object.fromEntries(
          goods.map(good => [
            good.name,
            {
              stock: r(market.goods[good.i]?.stock ?? 0),
              price: r(market.goods[good.i]?.price ?? 0, 3),
              demand: r(getMonthlyHouseholdDemand(market, good.name), 3),
              marketDemand: r(getMonthlyHouseholdMarketDemand(market, good.name), 3),
              headroom: r(Math.min(1e9, getFoodProcessingProductionHeadroom(market, good.name, 0))),
              flows: roundRows(byMarket[market.i]?.[good.name] ?? {})
            }
          ])
        )
      };
    });
  state.snaps.push({
    month,
    values: Object.fromEntries(goods.map(good => [good.name, good.value])),
    markets,
    totals: Object.fromEntries(Object.entries(totals).map(([name, rows]) => [name, roundRows(rows)]))
  });
  console.log("month", month);
  await run.save(host, month, state);
}
writeFileSync(output, JSON.stringify({ input, months, snaps: state.snaps }));
run.finish();
