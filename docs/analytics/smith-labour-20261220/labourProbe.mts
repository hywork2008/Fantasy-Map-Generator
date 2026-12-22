// The town smiths' hands against the iron goods' floors (docs/plan/arms-stockpile.md §9.12 decision H6,
// docs/analytics/smith-labour-20261220.md). From the month given on, each town's month of production:
// - its smiths' expected labour (urban table `smithing` and `metalwares` rows, labour points) and the local stage's cap
//   (× LOCAL_STAGE_CRAFT_CAP 1.5), its craft workforce and the points used;
// - for Tools, Horseshoes, Arms (smithing) and Nails, Cauldrons (metalwares): the lots at the start, the merchant and
//   State orders in them, the lots left, the labour the own need takes (lots net of orders × laborPointsForLots),
//   and the labour the town's manufactures of the good spent (setManufactureCapObserver: made × labour a lot).
// The header holds every town's market, population and port flag, and each market's rural population.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months> <first recorded month>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { laborPointsForLots } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import {
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length, firstArg] = process.argv.slice(2);
const months = Number(length);
const firstRecorded = Number(firstArg ?? 1);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const r = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const NAMES = ["Tools", "Horseshoes", "Arms", "Nails", "Cauldrons"];
const goods = new Map(
  NAMES.map(name => getGoods().find(g => g.name === name)).filter(Boolean).map(g => [g!.i, g!.name])
);
const world = getWorldContext() as any;
const populationRate = () => Math.max(0, world.populationRate ?? 0) || 1;

let recording = false;
let towns: Record<number, any> = {};
let spent: Record<string, number> = {};
setManufactureCapObserver(event => {
  if (!recording) return;
  const name = goods.get(event.goodId);
  if (!name || !(event.made > 0) || !Number.isFinite(event.laborPerLot)) return;
  const key = `${event.burgId}|${name}`;
  spent[key] = (spent[key] ?? 0) + event.made * event.laborPerLot;
});
setBurgProductionEndObserver(event => {
  if (!recording) return;
  const row: any = {
    m: event.marketId,
    smith: r(event.expectedByPool.get("smithing") ?? 0),
    metal: r(event.expectedByPool.get("metalwares") ?? 0),
    wf: r(event.workforce),
    used: r(event.used),
    g: {}
  };
  for (const [goodId, name] of goods) {
    const target = event.calibratedTargets.get(goodId);
    if (!target) continue;
    const [lots, , , ordered] = target;
    row.g[name] = [
      r(lots),
      r(ordered),
      r(event.remainingCalibratedLots.get(goodId) ?? 0),
      r(laborPointsForLots(name, Math.max(0, lots - ordered), populationRate()), 6)
    ];
  }
  towns[event.burgId] = row;
});

const pack = world.pack;
const rural: Record<number, number> = {};
const cells = pack.cells;
for (let id = 0; id < (cells.i?.length ?? 0); id++) {
  const market = cells.market?.[id];
  if (market) rural[market] = (rural[market] ?? 0) + (cells.pop?.[id] ?? 0);
}
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    populationRate: populationRate(),
    towns: Object.fromEntries(
      pack.burgs
        .filter((b: any) => b?.i && !b.removed && b.market)
        .map((b: any) => [b.i, { m: b.market, pop: r(b.population ?? 0), port: Boolean(b.port) }])
    ),
    rural: Object.fromEntries(Object.entries(rural).map(([k, v]) => [k, r(v)]))
  })}\n`
);
for (let month = 1; month <= months; month++) {
  recording = month >= firstRecorded;
  towns = {};
  spent = {};
  await advanceWorld(host, { months: 1 });
  if (recording) {
    for (const [key, v] of Object.entries(spent)) {
      const [burg, name] = key.split("|");
      const town = towns[Number(burg)];
      if (town?.g[name]) town.g[name].push(r(v, 6));
    }
    appendFileSync(output, `${JSON.stringify({ month, towns })}\n`);
  }
  console.error(`[labour] month ${month}`);
}
process.exit(0);
