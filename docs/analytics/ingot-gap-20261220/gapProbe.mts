// Markets without Iron Ingot after the horse owners and the saddlers (docs/plan/arms-stockpile.md §9.11 decision H5,
// docs/analytics/ingot-gap-20261220.md). ingot-reach-20261212/reachProbe.mts for Iron Ingot, and also:
// - every trade gate of an iron good's pair with what ran out on `noTransport` and the unit prices on `unprofitable`;
// - each market's Iron Ingot smelted (extraction observer) and its iron goods' deals in and out;
// - each market's town floors of the iron goods (calibrated lots at the start of production, lots left at its end) and
//   each manufacture's caps (setManufactureCapObserver: reason, made, lots the inputs allowed).
// The header holds every market's centre town, position, whether an iron mine or smelter works there, its town and
// rural people, the straight km between all markets, and Iron Ingot per lot of each iron good's first iron recipe.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import {
  setBurgProductionEndObserver,
  setManufactureCapObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { setTradeStageObserver } from "../../../src/extensions/economy/generators/tradeStageObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const sim = host.simulation as any;
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const goods = getGoods();
const byName = (name: string) => goods.find(good => good.name === name)!;
const INGOT = byName("Iron Ingot");
const WARES = ["Tools", "Horseshoes", "Nails", "Cauldrons", "Arms", "Arrows", "Harnesses"].map(byName).filter(Boolean);
const watched = new Map([INGOT, ...WARES].map(good => [good.i, good.name]));
const ingotPerLot = Object.fromEntries(
  WARES.map(good => {
    const recipe = (good.recipes ?? []).find(r => (r as Record<number, number>)[INGOT.i] > 0) as
      | Record<number, number>
      | undefined;
    return [good.name, recipe ? recipe[INGOT.i] : 0];
  })
);

type GateRow = { n: number; units: number; km: number; days: number; costs?: number[] };
let gates: Record<string, GateRow> = {};
let deals: Record<string, Record<number, [number, number]>> = {};
let emptyDays: Record<number, number> = {};
let smelted: Record<number, number> = {};
type Smith = {
  start: number;
  left: number;
  n: number;
  made: number;
  reasons: Record<string, number>;
  inputShort: number;
  /** Per manufacture, the smallest cap among labour, target, funds and inputs, by count and by the lots it left. */
  binding: Record<string, number>;
  /** Planning-stage diagnostics of the good at the end of the town's month, constraint list → count. */
  planning: Record<string, number>;
};
let smith: Record<string, Smith> = {};

setTradeStageObserver(event => {
  const name = watched.get(event.goodId);
  if (!name) return;
  if (event.stage === "deal") {
    const row = (deals[name] ??= {});
    const units = event.units ?? 0;
    (row[event.exporterId] ??= [0, 0])[1] += units;
    (row[event.importerId] ??= [0, 0])[0] += units;
  }
  if (event.goodId !== INGOT.i) return;
  const detail = event.reason ?? event.transportLimit;
  const key = `${event.exporterId}>${event.importerId}|${event.stage}${detail ? `:${detail}` : ""}`;
  const row = (gates[key] ??= { n: 0, units: 0, km: 0, days: 0 });
  row.n++;
  row.units += event.units ?? 0;
  row.km = event.distanceKm ?? row.km;
  row.days = event.durationDays ?? row.days;
  const c = event.unitCosts;
  if (c) {
    const sums = (row.costs ??= [0, 0, 0, 0, 0]);
    sums[0] += c.exporterPrice;
    sums[1] += c.importerPrice;
    sums[2] += c.transport;
    sums[3] += c.portStorage;
    sums[4] += c.taxAndDuty;
  }
});

setExtractionObserver({
  smelter(observation) {
    for (const ore of observation.ores)
      if (ore.ingotGoodId === INGOT.i)
        smelted[observation.marketId] = (smelted[observation.marketId] ?? 0) + (ore.ingotsDelivered ?? 0);
  }
});

const smithRow = (marketId: number, goodId: number) => {
  const name = watched.get(goodId);
  if (!name || goodId === INGOT.i) return null;
  return (smith[`${marketId}|${name}`] ??= {
    start: 0,
    left: 0,
    n: 0,
    made: 0,
    reasons: {},
    inputShort: 0,
    binding: {},
    planning: {}
  });
};
setBurgProductionEndObserver(event => {
  for (const [goodId, target] of event.calibratedTargets) {
    const row = smithRow(event.marketId, goodId);
    if (!row) continue;
    row.start += target[0];
    row.left += event.remainingCalibratedLots.get(goodId) ?? 0;
  }
  for (const diag of event.diagnostics?.rows ?? []) {
    if (diag.stage !== "planning" || diag.goodId == null) continue;
    const row = smithRow(event.marketId, diag.goodId);
    if (!row) continue;
    const key = diag.constraints.join(",") || "none";
    row.planning[key] = (row.planning[key] ?? 0) + diag.count;
  }
});
setManufactureCapObserver(event => {
  const row = smithRow(event.marketId, event.goodId);
  if (!row) return;
  row.n++;
  row.made += event.made;
  const reason = event.reason ?? "none";
  row.reasons[reason] = (row.reasons[reason] ?? 0) + 1;
  if (Number.isFinite(event.materials) && event.materials < Math.min(event.target, event.labour)) row.inputShort++;
  const caps: [string, number][] = [
    ["labour", event.labour],
    ["target", event.target],
    ["funds", event.funds],
    ["materials", event.materials]
  ];
  const finite = caps.filter(([, v]) => Number.isFinite(v));
  if (finite.length) {
    const [cap] = finite.sort((a, b) => a[1] - b[1])[0];
    row.binding[cap] = (row.binding[cap] ?? 0) + 1;
  }
});

const ironDeposits = new Set(
  getMineralDeposits()
    .filter(deposit => deposit.commodities.includes("iron"))
    .map(deposit => deposit.i)
);
const pack = (getWorldContext() as any).pack;
const scale = (getWorldContext() as any).distanceScale ?? 1;
const header = () => {
  const works = new Set(
    [...getMineOperations(), ...getSmelterOperations()]
      .filter(work => work.active && ironDeposits.has(work.depositId))
      .map(work => work.marketId)
  );
  const townPeople: Record<number, number> = {};
  for (const burg of pack.burgs)
    if (burg?.i && !burg.removed && burg.market) townPeople[burg.market] = (townPeople[burg.market] ?? 0) + (burg.population ?? 0);
  const list = getMarkets()
    .filter(Boolean)
    .map(market => {
      const burg = pack.burgs[market!.centerBurgId];
      return {
        i: market!.i,
        burg: burg?.name,
        state: burg?.state ?? 0,
        x: burg?.x ?? 0,
        y: burg?.y ?? 0,
        iron: works.has(market!.i),
        townPop: round(townPeople[market!.i] ?? 0)
      };
    });
  const straightKm: Record<string, number> = {};
  for (const a of list)
    for (const b of list) if (a.i < b.i) straightKm[`${a.i}>${b.i}`] = Math.round(Math.hypot(a.x - b.x, a.y - b.y) * scale);
  return { header: true, file: input, ingotValue: INGOT.value, ingotPerLot, markets: list, straightKm };
};

writeFileSync(output, `${JSON.stringify(header())}\n`);
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
    for (const market of getMarkets())
      if (market && !((market.goods[INGOT.i]?.stock ?? 0) > 0.05)) emptyDays[market.i] = (emptyDays[market.i] ?? 0) + 1;
  } while (sim.currentMonth === startMonth && days < 40);
  const markets: Record<number, [number, number]> = {};
  for (const market of getMarkets()) {
    if (!market) continue;
    const row = market.goods[INGOT.i];
    markets[market.i] = [round(row?.stock ?? 0), round((row?.price ?? 0) / (INGOT.value || 1), 3)];
  }
  const out = {
    month,
    days,
    markets,
    emptyDays,
    smelted: Object.fromEntries(Object.entries(smelted).map(([k, v]) => [k, round(v)])),
    deals: Object.fromEntries(
      Object.entries(deals).map(([name, rows]) => [
        name,
        Object.fromEntries(Object.entries(rows).map(([k, [a, b]]) => [k, [round(a), round(b)]]))
      ])
    ),
    smith: Object.fromEntries(
      Object.entries(smith).map(([k, v]) => [k, { ...v, start: round(v.start), left: round(v.left), made: round(v.made) }])
    ),
    gates: Object.fromEntries(
      Object.entries(gates).map(([k, v]) => [
        k,
        { ...v, units: round(v.units), km: Math.round(v.km), days: round(v.days, 1), costs: v.costs?.map(c => round(c, 3)) }
      ])
    )
  };
  appendFileSync(output, `${JSON.stringify(out)}\n`);
  console.error(`[gap] month ${month}`);
  gates = {};
  deals = {};
  emptyDays = {};
  smelted = {};
  smith = {};
}
setTradeStageObserver(null);
process.exit(0);
