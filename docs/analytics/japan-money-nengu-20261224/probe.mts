// Money and dues on a Japanese map (docs/plan/money-nengu-japan.md): one JSON row a year. holders: SP by who holds it;
// dues: rent and tithe owed and paid; lords: what their purses received and spent; mint: coin struck and worn; markets: each market's money,
// people and the year's flows; grain: harvest offered and the lords' part of it.
// Peace, no caravan raids, normal weather. FMG_SETTINGS overrides market settings (JSON).
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMintLedgers } from "../../../src/extensions/economy/economyContext";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { getLastLordSpending } from "../../../src/extensions/economy/generators/lordHouseholds";
import { getLastLordsDues } from "../../../src/extensions/economy/generators/lordsDues";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { getStateMoneyStocks } from "../../../src/extensions/economy/generators/stateMoneySupply";
import { getCellArea } from "../../../src/generators/earthRegionPeople";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.FMG_SETTINGS ?? "{}") });
const world = getWorldContext() as any;
const r = (value: number, digits = 1) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + (b || 0), 0);
const round = (row: Record<string, number>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, r(v)]));
const riceId = getGoods().find(good => good.name === "Rice")!.i;

let cash: Record<string, Record<string, number>> = {};
addMoneyLedger({
  post(kind: string, label: string, delta: number) {
    const row = (cash[kind] ??= {});
    row[label] = (row[label] ?? 0) + delta;
  }
} as any);

function holders() {
  const states = world.pack.states.filter((s: any) => s?.i && !s.removed);
  const burgs = world.pack.burgs.filter((b: any) => b?.i && !b.removed);
  const lords = Object.entries(getLordPurses());
  const of = (kind: string) => sum(lords.filter(([key]) => key.startsWith(kind)).map(([, v]) => v));
  return round({
    states: sum(states.map((s: any) => s.treasury + (s.householdPurse ?? 0) + sum(Object.values(s.departmentBalances ?? {}) as number[]))),
    townTreasuries: sum(burgs.map((b: any) => b.treasury)),
    townHouses: sum(burgs.map((b: any) => getHouseholdWealth(b.i))),
    country: sum(getMarkets().map(m => m.foodLedger?.ruralHouseholdWealth ?? 0)),
    markets: sum(getMarkets().map(m => m.marketTreasury?.balance ?? 0)),
    tradeCapital: sum(getMarkets().map(m => (m.marketTreasury as any)?.tradeWorkingCapital ?? 0)),
    holdings: of("holding"), provinces: of("province"), parishes: of("parish"),
    stocks: sum([...getStateMoneyStocks().values()].map(s => s.money))
  });
}
const people = () => {
  const rate = world.populationRate;
  return {
    rural: r(sum(world.pack.cells.pop) * rate, 0),
    town: r(sum(world.pack.burgs.filter((b: any) => b?.i && !b.removed).map((b: any) => b.population)) * rate * world.urbanization, 0)
  };
};
const fresh = () => ({ rent: 0, rentDue: 0, tithe: 0, titheDue: 0, landTax: 0, landTaxDue: 0, lordSpent: 0, lordGoods: 0, minted: 0, wear: 0, need: 0, noMoney: 0, noStock: 0, rice: 0 });
let year = fresh();
const forms = Object.fromEntries(world.pack.states.filter((s: any) => s?.i && !s.removed).map((s: any) => [s.i, `${s.name}/${s.form}`]));
const settings = getMarketSettings();
writeFileSync(output, `${JSON.stringify({ header: true, file: input, forms, settings: process.env.FMG_SETTINGS, rentShare: settings.lordsRentIncomeShare, tithe: settings.harvestTithe, people: people(), holders: holders() })}\n`);
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  const dues = getLastLordsDues() as any;
  const spent = getLastLordSpending();
  for (const key of ["rent", "rentDue", "tithe", "titheDue", "landTax", "landTaxDue"] as const) year[key] += dues?.[key] ?? 0;
  year.lordSpent += spent?.spent ?? 0;
  year.lordGoods += spent?.goods ?? 0;
  for (const ledger of getMintLedgers()) {
    year.minted += ledger.lastMintedValue ?? 0;
    year.wear += ledger.lastWear ?? 0;
  }
  for (const market of getMarkets()) {
    const eaten = market.foodLedger?.monthlyConsumption as any;
    year.need += eaten?.urbanNeed ?? 0;
    year.noMoney += eaten?.urbanBudgetGap ?? 0;
    year.noStock += eaten?.urbanStockGap ?? 0;
  }
  year.rice += sum(getMarkets().map(m => m.goods[riceId]?.price ?? 0)) / getMarkets().length / 12;
  if (month % 12) continue;
  const towns = world.pack.burgs.filter((b: any) => b?.i && !b.removed);
  appendFileSync(output, `${JSON.stringify({
    year: month / 12, people: people(), holders: holders(),
    flows: Object.fromEntries(Object.entries(year).map(([k, v]) => [k, r(v, 2)])),
    markets: getMarkets().map(market => {
      const own = towns.filter((b: any) => b.market === market.i);
      const center = world.pack.burgs[market.centerBurgId];
      return {
        i: market.i, center: center?.name, area: getCellArea(world, center?.cell)?.name, balance: r(market.marketTreasury?.balance ?? 0),
        country: r(market.foodLedger?.ruralHouseholdWealth ?? 0), houses: r(sum(own.map((b: any) => getHouseholdWealth(b.i)))),
        townPeople: r(sum(own.map((b: any) => b.population)) * world.populationRate * world.urbanization, 0)
      };
    }),
    cash: Object.fromEntries(Object.entries(cash).map(([k, v]) => [k, round(v)]))
  })}\n`);
  cash = {};
  year = fresh();
}
process.exit(0);
