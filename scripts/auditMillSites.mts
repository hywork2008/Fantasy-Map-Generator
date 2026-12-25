/**
 * What a map offers the towns' mills (docs/plan/grain-milling-methods.md P3): per town, the pairs of stones
 * its bread takes, the mills it has now, what its rivers could turn, and its year's mean windmill utilization.
 * Reads the map only; no months are run.
 * Usage: npx tsx scripts/auditMillSites.mts <archive.fmg> <output.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getDamSites, getGoods, getMarketCellColumn } from "../src/extensions/economy/economyContext";
import { WAIN_KG } from "../src/extensions/economy/generators/goodMeasureCatalog";
import { millCountsForBurg } from "../src/extensions/economy/generators/millCapacity";
import { burgForDamSite, grainPerFlourBatch, riverMillCapacity, windmillUtilization } from "../src/extensions/economy/generators/townMills";
import { getFullGrainNeeds } from "../src/generators/grainRation";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";
import { getMarketSettings } from "../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();

const world = getWorldContext();
const settings = getMarketSettings();
const goods = getGoods();
const flour = goods.find(g => g.name === "Flour")!;
const grain = goods.find(g => g.tags?.includes("stapleFood"))!;
const sackKg = grainPerFlourBatch(flour, grain) * WAIN_KG;
const pairKgYear = settings.millSacksPerMonth * 12 * sackKg;
const breadKgPerPerson = getFullGrainNeeds().townKg * settings.townGrainDietShare * settings.townBreadDietShare;
const rate = world.populationRate ?? 1000;
const urbanization = world.urbanization ?? 1;
const burgs = (world.pack.burgs ?? []).filter(b => b?.i && !b.removed && b.market) as {
  i: number;
  cell: number;
  x: number;
  y: number;
  market: number;
  population?: number;
  port?: number;
  capital?: number;
}[];
const column = getMarketCellColumn();

// Each town's rivers: the widest site's capacity on each river it holds dam sites on.
const riversByBurg = new Map<number, Map<number, { sites: number; capacity: number }>>();
for (const site of getDamSites()) {
  const owner = burgForDamSite(site, burgs as never, cell => column[cell] ?? 0);
  if (!owner?.i) continue;
  const rivers = riversByBurg.get(owner.i) ?? new Map();
  riversByBurg.set(owner.i, rivers);
  const entry = rivers.get(site.riverId) ?? { sites: 0, capacity: 0 };
  entry.sites++;
  entry.capacity = Math.max(entry.capacity, riverMillCapacity(site.riverId, site.x, site.y));
  rivers.set(site.riverId, entry);
}
const cells = world.pack.cells;
const rows = burgs.map(burg => {
  const people = (burg.population ?? 0) * rate * urbanization;
  const demandPairs = (people * breadKgPerPerson) / pairKgYear;
  const counts = millCountsForBurg(burg.i);
  const rivers = riversByBurg.get(burg.i) ?? new Map();
  let siteCapacity = 0;
  for (const { capacity } of rivers.values()) siteCapacity += capacity;
  const ownRiver = cells.r?.[burg.cell] ?? 0;
  const cellCapacity =
    ownRiver && !rivers.has(ownRiver) && (cells.fl?.[burg.cell] ?? 0) >= 30 && (cells.h?.[burg.cell] ?? 0) >= 20
      ? riverMillCapacity(ownRiver, burg.x, burg.y)
      : 0;
  const winds: number[] = [];
  for (let month = 1; month <= 12; month++) {
    const u = windmillUtilization(burg as never, month);
    if (u !== undefined) winds.push(u);
  }
  const meanWind = winds.length ? winds.reduce((a, b) => a + b, 0) / winds.length : null;
  return {
    burg: burg.i,
    market: burg.market,
    people: Math.round(people),
    port: Boolean(burg.port),
    capital: Boolean(burg.capital),
    demandPairs: Math.round(demandPairs * 100) / 100,
    water: counts.water,
    wind: counts.wind,
    damSites: [...rivers.values()].reduce((n, r) => n + r.sites, 0),
    siteCapacity: Number.isFinite(siteCapacity) ? siteCapacity : 9999,
    cellCapacity: Number.isFinite(cellCapacity) ? cellCapacity : 9999,
    meanWind: meanWind === null ? null : Math.round(meanWind * 1000) / 1000,
    minWind: winds.length ? Math.min(...winds) : null
  };
});
writeFileSync(output, JSON.stringify({ pairKgYear, breadKgPerPerson, rows }));
console.error("towns", rows.length);
process.exit(0);
