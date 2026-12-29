/**
 * One-lever sensitivity probe (docs/tools/economy-causal-map.md §6): moves one value after the map is loaded, runs the
 * months, and records every good's price, stock, output, uses and demand, the purses, the herds and what stopped the
 * workshops. The lever is the part of the map's file name before the seed: `world-tools_up-2101.fmg` moves `tools_up`.
 *
 *   npm run measure:maps -- --probe docs/analytics/economy-sensitivity-20261229/probe.mts --out <dir> --ext json <maps>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { PER_PERSON_NEEDS } from "../../../src/data/perPersonNeeds";
import { getOrCreateFaunaStockTable, getOrCreateLivestockFeedTable } from "../../../src/extensions/economy/context/cellTables";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/context/industry";
import { getBurgMarketLedgers, getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import * as seen from "../../../src/extensions/economy/generators/production/productionObservers";
import { SmelterOperations } from "../../../src/extensions/economy/generators/smelterOperations";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { scaleMoney } from "../money-1300-20261121/scaleMoney.mts";

const [input, output, monthsArg] = process.argv.slice(2);
const lever = basename(input, ".fmg").replace(/^world-/, "").replace(/-?\d+$/, "") || "base";

const scaleNeed = (id: keyof typeof PER_PERSON_NEEDS, factor: number) => () => {
  (PER_PERSON_NEEDS[id] as { amount: number }).amount *= factor;
};
const scaleSetting = (key: string, factor: number) => () => {
  const now = (getMarketSettings() as unknown as Record<string, number>)[key];
  setMarketSettings({ [key]: now * factor });
  const set = (getMarketSettings() as unknown as Record<string, number>)[key];
  if (Math.abs(set - now * factor) > 1e-9) throw new Error(`${key}: wanted ${now * factor}, got ${set}`);
};
const scaleValue = (name: string, factor: number) => () => {
  const good = getGoods().find(candidate => candidate.name === name);
  if (!good) throw new Error(`No good ${name}`);
  good.value *= factor;
};
const scaleClimate = (rain: number, warmer: number) => () => {
  const cells = getWorldContext().grid.cells as unknown as Record<string, { [i: number]: number; length: number }>;
  for (const key of ["prec", "precHalf"]) {
    const column = cells[key];
    if (column && rain !== 1) for (let i = 0; i < column.length; i++) column[i] = Math.round(column[i] * rain);
  }
  if (warmer) for (let i = 0; i < cells.temp.length; i++) cells.temp[i] += warmer;
};

/** Before the load: the needs are read once per region. */
const NEEDS: Record<string, () => void> = {
  nails_x2: scaleNeed("nails", 2),
  salt_up: scaleNeed("householdSalt", 1.5),
  fuel_up: () => {
    scaleNeed("cookingFuel", 1.2)();
    scaleNeed("heatingFuel", 1.2)();
  }
};
/** After the load. The noise levers move goods of next to no weight: what they move elsewhere is chance. */
const LEVERS: Record<string, () => void> = {
  base: () => {},
  noise_a: scaleSetting("townPewterKgPerPerson", 1.01),
  noise_b: scaleSetting("wineBuyerLiters", 1.01),
  noise_c: scaleSetting("parishLeadKgPerPerson", 1.01),
  tools_up: scaleSetting("townToolsKgPerPerson", 1.5),
  shoes_up: scaleSetting("footwearPairsPerPerson", 1.25),
  candles_up: scaleSetting("candleKgPerPerson", 1.5),
  masonry_up: scaleSetting("townMasonryKgPerPerson", 1.6),
  woolwear_up: scaleSetting("woolWardrobesPerAdultYear", 1.2),
  linenwear_up: scaleSetting("linenWardrobesPerAdultYear", 1.2),
  sheep_down: scaleSetting("sheepPerRuralPerson", 0.8),
  wage_up: scaleSetting("wageSubsistenceMultiple", 1.2),
  freight_x2: scaleSetting("landFreightPercentPerKm", 2),
  townpay_up: scaleSetting("ruralTownPaymentShare", 5 / 3),
  wood_value_up: scaleValue("Wood", 1.5),
  iron_value_up: scaleValue("Iron Ingot", 1.25),
  money_up: () => scaleMoney(1.25),
  iron_ore_down: () => {
    for (const deposit of getMineralDeposits())
      for (const row of deposit.yields) if (row.commodity === "iron") row.annualCapacityTons *= 0.7;
    SmelterOperations.generate();
  },
  rain_down: scaleClimate(0.8, 0),
  cold: scaleClimate(1, -2)
};
if (!(lever in LEVERS) && !(lever in NEEDS)) throw new Error(`Unknown lever ${lever}`);
NEEDS[lever]?.();

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
setMarketSettings({ harvestVariability: 0 });
(host.simulation as { worldSettings: Record<string, string> }).worldSettings = {
  ...(host.simulation as { worldSettings: Record<string, string> }).worldSettings,
  "fmg-caravan-raids": "off"
};
LEVERS[lever]?.();

const names = new Map(getGoods().map(good => [good.i, good.name]));
const round = (value: number) => Number(value.toPrecision(6));
const roundAll = (row: Record<string, number>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, round(v)]));
const add = (row: Record<string, number>, key: string, units: number) => {
  row[key] = (row[key] ?? 0) + units;
};

let flows: Record<string, number> = {};
let stops: Record<string, number> = {};
setGoodFlowObserver(flow => {
  if (!(flow.units > 0) || flow.direction === "transfer") return;
  const related = flow.relatedGoodId ? `>${names.get(flow.relatedGoodId)}` : "";
  const sign = flow.direction === "source" ? "+" : "-";
  add(flows, `${names.get(flow.goodId)}|${sign}${flow.category}${related}`, flow.units);
});
const targets: Record<string, [number, number]> = {};
let craft = { workforce: 0, used: 0 };
seen.setBurgProductionEndObserver(event => {
  craft.workforce += event.workforce;
  craft.used += event.used;
  for (const [goodId, [lots]] of event.calibratedTargets) {
    const row = (targets[names.get(goodId) ?? goodId] ??= [0, 0]);
    row[0] += lots;
    row[1] += Math.max(0, event.remainingCalibratedLots.get(goodId) ?? 0);
  }
  // Why a good's attempts failed, in the planner and at the bench.
  for (const row of event.diagnostics?.rows ?? [])
    if (row.goodId !== null && row.primary) add(stops, `${names.get(row.goodId)}|${row.primary}`, row.count);
});

function snapshot() {
  const world = getWorldContext();
  const markets = getMarkets().filter(Boolean);
  const goods: Record<string, { price: number; stock: number; demand: number }> = {};
  for (const good of getGoods()) {
    const ratios: number[] = [];
    let stock = 0;
    let demand = 0;
    for (const market of markets) {
      const row = market.goods[good.i];
      if (row && row.price > 0) ratios.push(row.price / good.value);
      stock += Math.max(0, row?.stock ?? 0);
      demand += market.rawGoodDemand?.[good.i] ?? 0;
    }
    ratios.sort((a, b) => a - b);
    goods[good.name] = {
      price: round(ratios.length ? (ratios[(ratios.length - 1) >> 1] + ratios[ratios.length >> 1]) / 2 : 0),
      stock: round(stock),
      demand: round(demand)
    };
  }
  const totals: Record<string, number> = {};
  for (const cell of world.pack.cells.i)
    if (world.pack.cells.h[cell] >= 20) add(totals, "ruralPeople", (world.pack.cells.pop?.[cell] ?? 0) * world.populationRate);
  for (const burg of world.pack.burgs)
    if (burg?.i && !burg.removed) {
      add(totals, "townPeople", (burg.population ?? 0) * world.populationRate * world.urbanization);
      add(totals, "townTreasuries", burg.treasury ?? 0);
    }
  for (const ledger of getBurgMarketLedgers()) add(totals, "townHouseholds", ledger.householdWealth ?? 0);
  for (const market of markets) {
    add(totals, "marketCash", market.marketTreasury?.balance ?? 0);
    add(totals, "farmHouseholds", market.foodLedger?.ruralHouseholdWealth ?? 0);
    const food = market.foodLedger?.monthlyConsumption;
    if (food) {
      add(totals, "townFoodNeed", food.urbanNeed);
      add(totals, "townFoodSupplied", food.urbanSupplied);
    }
    for (const [label, ledger] of [["Clothes", market.textileLedger], ["Blankets", market.blanketLedger]] as const)
      for (const buyer of (ledger as { settlementDiagnostics?: { buyers?: { rural: boolean; need: number; supplied: number }[] } })
        ?.settlementDiagnostics?.buyers ?? []) {
        add(totals, `${buyer.rural ? "farm" : "town"}${label}Need`, buyer.need);
        add(totals, `${buyer.rural ? "farm" : "town"}${label}Supplied`, buyer.supplied);
      }
  }
  for (const state of world.pack.states) if (state?.i && !state.removed) add(totals, "stateTreasuries", state.treasury ?? 0);
  for (const [key, herd] of Object.entries(getOrCreateFaunaStockTable() ?? {}) as [string, { young: number; breeding: number; old: number }][]) {
    const species = names.get(Number(key.split(":").at(-1))) ?? key.split(":").at(-1);
    add(totals, `herd:${species}`, herd.young + herd.breeding + herd.old);
  }
  for (const row of Object.values(getOrCreateLivestockFeedTable() ?? {}) as { samples?: { requiredKg: number; fedKg: number }[] }[]) {
    add(totals, "feedNeed", row.samples?.at(-1)?.requiredKg ?? 0);
    add(totals, "feedEaten", row.samples?.at(-1)?.fedKg ?? 0);
  }
  for (const mine of getMineOperations()) if (mine.active) add(totals, "miners", mine.workers ?? 0);
  for (const smelter of getSmelterOperations()) if (smelter.active) add(totals, "smelterWorkers", smelter.workers ?? 0);
  return { goods, totals: roundAll(totals) };
}

const months: unknown[] = [];
for (let month = 1; month <= Number(monthsArg); month++) {
  flows = {};
  stops = {};
  craft = { workforce: 0, used: 0 };
  for (const key of Object.keys(targets)) delete targets[key];
  await advanceWorld(host, { months: 1 });
  months.push({
    month,
    ...snapshot(),
    flows: roundAll(flows),
    stops,
    targets: Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, v.map(round)])),
    craft: roundAll(craft)
  });
  console.log(`month ${month}`);
}
const values = Object.fromEntries(getGoods().map(good => [good.name, good.value]));
writeFileSync(output, JSON.stringify({ lever, input: basename(input), values, months }));
process.exit(0);
