/**
 * What a map offers the village mills (docs/plan/grain-milling-methods.md P4): per market, the countryside's bread
 * grain (each cell's crops at their bread share), how much of it lives on or next to a formed river, what those
 * rivers could turn, and the year's mean windmill utilization of its cells. Reads the map only; no months are run.
 * Usage: npx tsx scripts/auditVillageMillSites.mts <archive.fmg> <output.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { RiverConstants } from "../src/data/constants";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getGoods, getMarketCellColumn, getRuralFoodCapacity } from "../src/extensions/economy/economyContext";
import { WAIN_KG } from "../src/extensions/economy/generators/goodMeasureCatalog";
import { breadShareOfCrop } from "../src/extensions/economy/generators/grainDietForms";
import {
  grainPerFlourBatch,
  riverMillCapacity,
  windmillUtilization
} from "../src/extensions/economy/generators/millCapacity";
import { getCurrentCropMix } from "../src/extensions/economy/generators/production-utils";
import { getRuralGrainDietShare } from "../src/extensions/economy/generators/ruralDiet";
import { HISTORICAL_RURAL_GRAIN_NEED_KG, HISTORICAL_RURAL_STAPLE_SHARE } from "../src/generators/grainRation";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";
import { getMarketSettings } from "../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();

const world = getWorldContext();
const goods = getGoods();
const flour = goods.find(g => g.name === "Flour")!;
const grain = goods.find(g => g.tags?.includes("stapleFood"))!;
const crops = goods.filter(g => g.tags?.includes("stapleCrop"));
const pairKgYear = getMarketSettings().millSacksPerMonth * 12 * grainPerFlourBatch(flour, grain) * WAIN_KG;
const rate = world.populationRate ?? 1000;
const cells = world.pack.cells;
const column = getMarketCellColumn();
const capacity = getRuralFoodCapacity();
const formed = (cell: number) =>
  Boolean(cells.r?.[cell]) && (cells.h[cell] ?? 0) >= 20 && (cells.fl?.[cell] ?? 0) >= RiverConstants.MIN_FLUX_TO_FORM_RIVER;

type Market = {
  people: number;
  breadKg: number;
  riverBreadKg: number;
  riverCapacity: Map<number, number>;
  windWeighted: number;
  windPeople: number;
  cells: number;
};
const markets = new Map<number, Market>();
for (const cell of cells.i) {
  const marketId = column[cell];
  const pop = cells.pop[cell] ?? 0;
  if (!marketId || !(pop > 0) || (cells.h[cell] ?? 0) < 20) continue;
  const people = pop * rate;
  const mix = getCurrentCropMix(world, cell, crops);
  const bread = mix.length ? mix.reduce((sum, e) => sum + e.share * breadShareOfCrop(e.good.name), 0) : 1;
  const grainDiet = getRuralGrainDietShare(cells as never, cell, capacity);
  const breadKg = people * HISTORICAL_RURAL_GRAIN_NEED_KG * HISTORICAL_RURAL_STAPLE_SHARE * grainDiet * bread;
  const m = markets.get(marketId) ?? {
    people: 0,
    breadKg: 0,
    riverBreadKg: 0,
    riverCapacity: new Map(),
    windWeighted: 0,
    windPeople: 0,
    cells: 0
  };
  markets.set(marketId, m);
  m.people += people;
  m.breadKg += breadKg;
  m.cells++;
  const nearby = [cell, ...(cells.c?.[cell] ?? [])].filter(formed);
  if (nearby.length) {
    m.riverBreadKg += breadKg;
    for (const near of nearby) {
      const [x, y] = cells.p[near];
      const river = cells.r[near];
      m.riverCapacity.set(river, Math.max(m.riverCapacity.get(river) ?? 0, riverMillCapacity(river, x, y)));
    }
  }
  let wind = 0;
  let months = 0;
  for (let month = 1; month <= 12; month++) {
    const u = windmillUtilization({ cell, y: cells.p[cell][1] } as never, month);
    if (u === undefined) continue;
    wind += u;
    months++;
  }
  if (months) {
    m.windWeighted += (wind / months) * people;
    m.windPeople += people;
  }
}
const rows = [...markets].map(([market, m]) => {
  let riverPairs = 0;
  for (const c of m.riverCapacity.values()) riverPairs += Number.isFinite(c) ? c : 9999;
  return {
    market,
    people: Math.round(m.people),
    cells: m.cells,
    breadPairs: Math.round((m.breadKg / pairKgYear) * 10) / 10,
    riverBreadPairs: Math.round((m.riverBreadKg / pairKgYear) * 10) / 10,
    rivers: m.riverCapacity.size,
    riverPairs,
    meanWind: m.windPeople ? Math.round((m.windWeighted / m.windPeople) * 1000) / 1000 : null
  };
});
writeFileSync(output, JSON.stringify({ pairKgYear, rows }));
console.error("markets", rows.length);
process.exit(0);
