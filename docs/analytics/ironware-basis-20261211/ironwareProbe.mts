// Who buys the iron goods and on what head count (docs/plan/iron-supply.md §23): each month, over the world, every
// iron good's flows by direction and category, and the month's floor its calibration row gives
// (`getAnnualLotsPerTownPerson()` × the towns' people ÷ 12, as the buyers and the smiths' floors reckon it), with the
// world's town and farm people.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getMarketCellColumn } from "../../../src/extensions/economy/economyContext";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import {
  getAnnualLotsPerTownPerson,
  getGoodDemandCalibration
} from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { laborPeople } from "../../../src/extensions/economy/generators/craftScale";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getRuralPopulationByMarket } from "../../../src/extensions/economy/generators/householdWealth";
import { getTownPopulationByMarket } from "../../../src/extensions/economy/generators/ironwareHouseholds";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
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
setMarketSettings({ harvestVariability: 0 });

const NAMES = ["Nails", "Tools", "Cauldrons", "Horseshoes", "Harnesses", "Arms", "Arrows", "Iron Ingot"];
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const nameOf = new Map(getGoods().filter(g => NAMES.includes(g.name)).map(g => [g.i, g.name]));
let flows: Record<string, Record<string, number>> = {};
setGoodFlowObserver(flow => {
  const name = nameOf.get(flow.goodId);
  if (!name) return;
  const related = flow.relatedGoodId !== undefined ? `>${getGoods().find(g => g.i === flow.relatedGoodId)?.name}` : "";
  const record = (flows[name] ??= {});
  const key = `${flow.direction}|${flow.category}${related}`;
  record[key] = (record[key] ?? 0) + flow.units;
});

writeFileSync(output, `${JSON.stringify({ header: true, file: input })}\n`);
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const rate = Math.max(1, getWorldContext().populationRate ?? 1000);
  const towns = getTownPopulationByMarket();
  const rural = getRuralPopulationByMarket(getMarketCellColumn());
  const floors: Record<string, number> = {};
  for (const name of NAMES) {
    const row = getGoodDemandCalibration(name);
    if (!row) continue;
    let lots = 0;
    for (const market of getMarkets()) {
      if (!market) continue;
      lots += (laborPeople(towns.get(market.i) ?? 0, rate) * (getAnnualLotsPerTownPerson(row, market) ?? 0)) / 12;
    }
    floors[name] = round(lots);
  }
  const people = {
    towns: round(laborPeople([...towns.values()].reduce((a, b) => a + b, 0), rate), 0),
    farms: round([...rural.values()].reduce((a, b) => a + b, 0) * rate, 0)
  };
  const rounded = Object.fromEntries(
    Object.entries(flows).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([c, u]) => [c, round(u)]))])
  );
  appendFileSync(output, `${JSON.stringify({ month, days, people, floors, flows: rounded })}\n`);
  console.error(`[ironware] month ${month}`);
  flows = {};
}
setGoodFlowObserver(null);
