// The iron goods' demand by the states' iron tools stage (docs/plan/iron-distribution.md §5 J-1 option D1, §5 J-1.8).
// Each month: every state's `ironToolsAndDraftAnimals` stage, its culture's tradition and its iron-using neighbours;
// every market's iron tools share (`getIronToolsDemandShareForMarket`), the month's iron goods demand by good
// (`getIronwareTradeDemandByMarket`, towns, farm families, households and the states' horse goods), the farms' Tools
// order (`getFarmToolsDemandByMarket`), the farm tool stock (`agTechStock`), and every recorded sink of the iron goods
// (`setGoodFlowObserver`) by good and category.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getFarmToolsDemandByMarket } from "../../../src/extensions/economy/generators/farmToolsOrder";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getIronToolsDemandShareForMarket } from "../../../src/extensions/economy/generators/ironToolsDemand";
import { getIronwareTradeDemandByMarket } from "../../../src/extensions/economy/generators/ironwareTradeDemand";
import { getTechnologyStage, IRON_TOOLS_TECHNOLOGY_ID, isTechnologyAtLeast } from "../../../src/generators/technologyProgress";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { getCultureTradition } from "../../../src/utils/cultureTradition";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0, ...JSON.parse(process.env.PROBE_MARKET_SETTINGS || "{}") });

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const IRON_GOODS = ["Tools", "Nails", "Cauldrons", "Arms", "Horseshoes", "Harnesses"];
const goods = IRON_GOODS.map(name => getGoods().find(good => good.name === name)).filter(Boolean) as { i: number; name: string }[];
const nameOf = new Map(goods.map(good => [good.i, good.name]));
const tools = goods.find(good => good.name === "Tools") as any;

let sinks: Record<string, Record<string, Record<string, number>>> = {};
setGoodFlowObserver(flow => {
  const name = nameOf.get(flow.goodId);
  if (!name || flow.direction !== "sink" || !(flow.units > 0)) return;
  const byGood = (sinks[flow.marketId ?? 0] ??= {});
  const byCategory = (byGood[name] ??= {});
  byCategory[flow.category] = round((byCategory[flow.category] ?? 0) + flow.units, 4);
});

writeFileSync(output, "");
const sim = (host.simulation as any).simulationContext ?? (globalThis as any).simulationContext;
for (let month = 1; month <= months; month++) {
  sinks = {};
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const pack = world.pack;
  const states = (pack.states ?? [])
    .filter((state: any) => state?.i && !state.removed)
    .map((state: any) => ({
      i: state.i,
      tradition: getCultureTradition(pack.cultures?.[state.culture]).id,
      stage: getTechnologyStage(IRON_TOOLS_TECHNOLOGY_ID, state.i),
      ironNeighbours: (state.neighbors ?? []).filter((n: number) => n && isTechnologyAtLeast(IRON_TOOLS_TECHNOLOGY_ID, n, "adopted"))
    }));
  const demand = getIronwareTradeDemandByMarket();
  const farm = tools ? getFarmToolsDemandByMarket(tools) : new Map();
  const markets = getMarkets()
    .filter(Boolean)
    .map((market: any) => {
      const statesHere = new Map<number, number>();
      for (const burg of pack.burgs ?? []) {
        if (!burg?.i || burg.removed || burg.market !== market.i) continue;
        statesHere.set(burg.state ?? 0, (statesHere.get(burg.state ?? 0) ?? 0) + (burg.population ?? 0));
      }
      return {
        i: market.i,
        share: round(getIronToolsDemandShareForMarket(market.i)),
        states: Object.fromEntries([...statesHere].map(([s, p]) => [s, round(p, 2)])),
        demand: Object.fromEntries([...(demand.get(market.i) ?? new Map())].map(([id, u]) => [nameOf.get(id), round(u, 4)])),
        farmTools: round(farm.get(market.i) ?? 0, 4),
        farmToolStock: market.agTechStock === undefined ? null : round(market.agTechStock),
        sinks: sinks[market.i] ?? {}
      };
    });
  appendFileSync(output, `${JSON.stringify({ month, year: sim?.currentYear, states, markets })}\n`);
  console.log(`month ${month}`);
}
