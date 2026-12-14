// What holds back the smiths' Tools (docs/plan/iron-distribution.md §5「J-1.11 の次に決めること」1). Each month, by
// market: the smiths' Tools floor (the market's town people × getAnnualLotsPerTownPerson, a month of it, before the
// stock throttle calibratedReserveFactor) and its town and farm parts, the town's sets asked, the farms' sets asked
// and the share their purse pays (getFarmToolsDemandByMarket), the Tools made, the stock at the month's end, and every
// production diagnostic row of the towns for Tools and Iron Ingot-using goods (stage|constraints → [count, output
// lots, labour points]); every Tools and Iron Ingot flow by category; the Iron Ingot stock and price.
// Each Tools manufacture's caps (`setManufactureCapObserver`), summed by market: the lots the labour and target left
// (`planned`, the smaller of the two), the lots made, and the lots the purse and the inputs cut from the planned; and at
// each town's month end (`setBurgProductionEndObserver`), the Tools target left unmade, and in the towns that left some,
// their unused labour points and how many had an empty treasury.
// Peace, no caravan raids, normal weather. Market settings from PROBE_MARKET_SETTINGS.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import {
  getAnnualLotsPerTownPerson,
  getGoodDemandCalibration,
  getTownToolsSetsPerPerson
} from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { laborPeople } from "../../../src/extensions/economy/generators/craftScale";
import { getCultivatedHectaresByMarket } from "../../../src/extensions/economy/generators/farmToolsDemand";
import { getFarmToolsDemandByMarket, getFarmToolsMonthlyOrder } from "../../../src/extensions/economy/generators/farmToolsOrder";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getIronToolsDemandShareForMarket } from "../../../src/extensions/economy/generators/ironToolsDemand";
import {
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { getUrbanCraftCapacityRecords } from "../../../src/extensions/economy/generators/urbanCraftCapacity";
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
  "fmg-shipyard-material-reach-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const goods = getGoods() as any[];
const tools = goods.find(good => good.name === "Tools");
const ingot = goods.find(good => good.name === "Iron Ingot");
const watched = new Map([
  [tools.i, "Tools"],
  [ingot.i, "Iron Ingot"]
]);
const toolsRow = getGoodDemandCalibration("Tools")!;

let flows: Record<string, number> = {};
setGoodFlowObserver((flow: any) => {
  const name = watched.get(flow.goodId);
  if (!name || !(flow.units > 0)) return;
  const key = `${flow.marketId ?? 0}|${name}|${flow.direction}|${flow.category}`;
  flows[key] = (flows[key] ?? 0) + flow.units;
});

let caps: Record<number, number[]> = {};
setManufactureCapObserver(event => {
  if (event.goodId !== tools.i) return;
  // [runs, planned, made, cut by purse, cut by inputs]
  const row = (caps[event.marketId] ??= [0, 0, 0, 0, 0]);
  // A run that failed before the labour was offered (no labour budget) plans nothing.
  const planned = Number.isFinite(event.labour) ? Math.max(0, Math.min(event.labour, event.target)) : 0;
  const afterFunds = Math.min(planned, event.funds);
  row[0] += 1;
  row[1] += planned;
  row[2] += event.made;
  row[3] += Math.max(0, planned - afterFunds);
  row[4] += Number.isFinite(event.materials) ? Math.max(0, afterFunds - event.materials) : 0;
});
let ends: Record<number, number[]> = {};
setBurgProductionEndObserver(event => {
  const left = event.remainingCalibratedLots.get(tools.i) ?? 0;
  // [Tools target left, towns that left some, their unused points, of them with an empty treasury]
  const row = (ends[event.marketId] ??= [0, 0, 0, 0]);
  row[0] += left;
  if (left > 0.01) {
    row[1] += 1;
    row[2] += Math.max(0, event.workforce - event.used);
    if (!(event.treasury > 0.01)) row[3] += 1;
  }
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
for (let month = 1; month <= months; month++) {
  flows = {};
  caps = {};
  ends = {};
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const townPeople = new Map<number, number>();
  for (const burg of world.pack.burgs ?? []) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    townPeople.set(burg.market, (townPeople.get(burg.market) ?? 0) + laborPeople(Math.max(0, burg.population ?? 0), rate));
  }
  const hectares = getCultivatedHectaresByMarket();
  const farmPaid = getFarmToolsDemandByMarket(tools);
  // Production diagnostics of the towns, by market, for Tools.
  const diagnostics: Record<number, Record<string, number[]>> = {};
  for (const record of getUrbanCraftCapacityRecords() as any[]) {
    for (const row of record.productionDiagnostics?.rows ?? []) {
      if (row.goodId !== tools.i) continue;
      const key = `${row.stage}|${row.constraints.join(",") || "-"}`;
      const entry = ((diagnostics[record.marketId] ??= {})[key] ??= [0, 0, 0]);
      entry[0] += row.count;
      entry[1] += row.outputLots ?? 0;
      entry[2] += row.laborPoints ?? 0;
    }
  }
  const markets = getMarkets()
    .filter(Boolean)
    .map((market: any) => {
      const people = townPeople.get(market.i) ?? 0;
      const share = getIronToolsDemandShareForMarket(market.i);
      return {
        i: market.i,
        floor: round((people * (getAnnualLotsPerTownPerson(toolsRow, market) ?? 0)) / 12),
        townPart: round((people * getTownToolsSetsPerPerson() * share) / 12),
        farmAsked: round(getFarmToolsMonthlyOrder(market, hectares.get(market.i) ?? 0).requested),
        farmPaid: round(farmPaid.get(market.i) ?? 0),
        toolsStock: round(market.goods[tools.i]?.stock ?? 0),
        toolsPrice: round(market.goods[tools.i]?.price ?? 0),
        ingotStock: round(market.goods[ingot.i]?.stock ?? 0),
        ingotPrice: round(market.goods[ingot.i]?.price ?? 0),
        caps: (caps[market.i] ?? []).map(v => round(v, 3)),
        ends: (ends[market.i] ?? []).map(v => round(v, 3)),
        diagnostics: Object.fromEntries(
          Object.entries(diagnostics[market.i] ?? {}).map(([key, value]) => [key, value.map(v => round(v, 3))])
        )
      };
    });
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      markets,
      flows: Object.fromEntries(Object.entries(flows).map(([key, value]) => [key, round(value, 4)]))
    })}\n`
  );
  console.error(`[smith-tools] month ${month}`);
}
setGoodFlowObserver(null);
setManufactureCapObserver(null);
setBurgProductionEndObserver(null);
process.exit(0);
