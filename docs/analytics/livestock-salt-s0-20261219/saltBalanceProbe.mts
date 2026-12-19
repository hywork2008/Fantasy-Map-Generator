// S0 of docs/plan/livestock-salt-shortage.md: the herds' salt balance on today's code, observation only. Each month,
// for every land cell with herds and each species:
// - the body's sodium need (g Na a day): dry-matter intake × the Na share of the diet (NRC, §3.2 of the plan), more
//   for the lactating share of the breeding cohort in the milking months; horses from body weight and sweat;
// - the sodium of the grass: grazed dry matter × herbage Na, which falls from the coast inland (§5.2 of the plan);
// - the salt bought: each market's livestock salt sales this month (`salt.livestockSale` units), shared over its
//   cells by their bought-salt weight (SALT_LIVESTOCK_ANNUAL_KG × heads, the weight the model buys by);
// - the deficit: need − grass − bought, where positive.
// Sums by species, by distance to the sea and by market, and counts the heads in deficit.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getOrCreateFaunaStockTable } from "../../../src/extensions/economy/context/cellTables";
import { getApi, getMarketCellColumn, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { ANNUAL_LITERS_PER_LACTATING_FEMALE, LACTATING_SHARE_OF_BREEDING_COHORT } from "../../../src/extensions/economy/generators/dairyProductionPolicy";
import { getLivestockBodyProfile } from "../../../src/extensions/economy/generators/livestockBodyPolicy";
import { getAnnualFeedDmKgPerHead } from "../../../src/extensions/economy/generators/livestockFeedPolicy";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { SALT_KILOGRAMS_PER_BAG, SALT_LIVESTOCK_ANNUAL_KG } from "../../../src/extensions/economy/generators/saltLogistics";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

// Plan §3.2–§3.3 values (the plan's 仮値).
const INLAND_NA = 0.0007;
const COAST_NA = 0.0029;
const DECAY_KM = 10;
const DRY_NA = { Cattle: 0.0007, Sheep: 0.0007, Goats: 0.0007, Camels: 0.0007 } as Record<string, number>;
const LACTATING_NA = { Cattle: 0.001, Sheep: 0.0009, Goats: 0.0009 } as Record<string, number>;
const HORSE_MAINTENANCE_G_PER_KG = 0.02;
const HORSE_SWEAT_SHARE = 0.005; // moderate work: sweat 0.5% of body weight a day
const SWEAT_NA_G_PER_KG = 3.1;
const NA_PER_SALT = 1 / 2.54;
const SPECIES = Object.keys(SALT_LIVESTOCK_ANNUAL_KG);

const salt = getGoods().find(good => good.name === "Salt");
if (!salt) throw new Error("No Salt");
let boughtBags = new Map<number, number>();
setMarketGoodMoneyObserver(event => {
  if (event.goodId !== salt.i || event.channel !== "salt.livestockSale") return;
  boughtBags.set(event.marketId, (boughtBags.get(event.marketId) ?? 0) + event.units);
});

// Distance from each land cell to the sea (km), over cell centres from the land cells on an ocean shore.
const world = getWorldContext();
const { cells, features } = world.pack;
const n = cells.i.length;
const seaKm = new Float64Array(n).fill(Number.POSITIVE_INFINITY);
const isOcean = (id: number) => cells.h[id] < 20 && features?.[cells.f?.[id] ?? 0]?.type === "ocean";
const step = (a: number, b: number) =>
  Math.hypot(cells.p[a][0] - cells.p[b][0], cells.p[a][1] - cells.p[b][1]) * world.distanceScale;
const queue: [number, number][] = [];
for (const id of cells.i) {
  if (cells.h[id] < 20) continue;
  for (const nb of cells.c[id] ?? []) if (isOcean(nb)) seaKm[id] = Math.min(seaKm[id], step(id, nb) / 2);
  if (Number.isFinite(seaKm[id])) queue.push([seaKm[id], id]);
}
// Simple Dijkstra with a sorted array: maps are a few thousand land cells.
queue.sort((a, b) => a[0] - b[0]);
const done = new Uint8Array(n);
while (queue.length) {
  const [d, id] = queue.shift()!;
  if (done[id] || d > seaKm[id]) continue;
  done[id] = 1;
  for (const nb of cells.c[id] ?? []) {
    if (cells.h[nb] < 20) continue;
    const nd = d + step(id, nb);
    if (nd < seaKm[nb]) {
      seaKm[nb] = nd;
      let lo = 0;
      let hi = queue.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (queue[mid][0] < nd) lo = mid + 1;
        else hi = mid;
      }
      queue.splice(lo, 0, [nd, nb]);
    }
  }
}
const herbageNa = (id: number) => {
  const km = seaKm[id];
  return Number.isFinite(km) ? INLAND_NA + (COAST_NA - INLAND_NA) * Math.exp(-km / DECAY_KM) : INLAND_NA;
};
const band = (id: number) => {
  const km = seaKm[id];
  return km < 10 ? "0-10" : km < 30 ? "10-30" : km < 100 ? "30-100" : Number.isFinite(km) ? "100+" : "landlocked";
};

writeFileSync(output, `${JSON.stringify({ header: true, file: input, distanceScale: world.distanceScale })}\n`);
type Row = { heads: number; need: number; grass: number; bought: number; deficit: number; shortHeads: number };
const blank = (): Row => ({ heads: 0, need: 0, grass: 0, bought: 0, deficit: 0, shortHeads: 0 });
const add = (map: Record<string, Row>, key: string, r: Row) => {
  const t = (map[key] ??= blank());
  for (const k of Object.keys(r) as (keyof Row)[]) t[k] += r[k];
};
for (let month = 1; month <= Number(length); month++) {
  boughtBags = new Map();
  await advanceWorld(host, { months: 1 });
  const context = getApi().simulationContext as any;
  const calMonth = Number(context?.currentMonth ?? 0);
  const milking = calMonth >= 3 && calMonth <= 10;
  const table = getOrCreateFaunaStockTable() ?? {};
  const column = getMarketCellColumn();
  // The model's bought-salt weight of each cell, and its market total.
  const weight = new Map<number, Record<string, number>>();
  const marketWeight = new Map<number, number>();
  for (const id of cells.i) {
    if (cells.h[id] < 20) continue;
    const w: Record<string, number> = {};
    let sum = 0;
    for (const sp of SPECIES) {
      const c = table[`${id}:${sp}`];
      if (!c) continue;
      const v = (Math.max(0, c.young) * 0.5 + Math.max(0, c.breeding) + Math.max(0, c.old)) * SALT_LIVESTOCK_ANNUAL_KG[sp];
      if (v > 0) {
        w[sp] = v;
        sum += v;
      }
    }
    if (sum > 0) {
      weight.set(id, w);
      marketWeight.set(column[id], (marketWeight.get(column[id]) ?? 0) + sum);
    }
  }
  const bySpecies: Record<string, Row> = {};
  const byBand: Record<string, Row> = {};
  const byMarket: Record<string, Row> = {};
  for (const [id, w] of weight) {
    const marketId = column[id];
    const state = cells.state?.[id] ?? 0;
    const dm = getAnnualFeedDmKgPerHead(state, marketId);
    const naShareOfGrass = herbageNa(id);
    const marketBags = boughtBags.get(marketId) ?? 0;
    const cellBoughtNaPerDay =
      ((marketBags * (w ? Object.values(w).reduce((a, b) => a + b, 0) : 0)) / Math.max(1e-9, marketWeight.get(marketId) ?? 0)) *
      SALT_KILOGRAMS_PER_BAG *
      1000 *
      NA_PER_SALT /
      30;
    const cellWeight = Object.values(w).reduce((a, b) => a + b, 0);
    for (const [sp, spWeight] of Object.entries(w)) {
      const c = table[`${id}:${sp}`];
      const heads = Math.max(0, c.young) * 0.5 + Math.max(0, c.breeding) + Math.max(0, c.old);
      if (!(heads > 0)) continue;
      const body = getLivestockBodyProfile(sp, state, marketId).liveWeightKg;
      const dmDay = (dm[sp] ?? 0) / 365;
      const lactating =
        milking && sp in ANNUAL_LITERS_PER_LACTATING_FEMALE ? Math.max(0, c.breeding) * LACTATING_SHARE_OF_BREEDING_COHORT : 0;
      let needPerHead: number;
      if (sp === "Horses") needPerHead = body * HORSE_MAINTENANCE_G_PER_KG + body * HORSE_SWEAT_SHARE * SWEAT_NA_G_PER_KG;
      else needPerHead = body * 0.025 * (DRY_NA[sp] ?? 0.0007) * 1000;
      const lactExtra = lactating * body * 0.025 * ((LACTATING_NA[sp] ?? 0) - (DRY_NA[sp] ?? 0)) * 1000;
      const need = heads * needPerHead + Math.max(0, lactExtra);
      const grass = heads * dmDay * naShareOfGrass * 1000;
      const bought = cellBoughtNaPerDay * (spWeight / cellWeight);
      const deficit = Math.max(0, need - grass - bought);
      const r: Row = {
        heads,
        need,
        grass,
        bought,
        deficit,
        shortHeads: need > 0 ? (heads * deficit) / need : 0
      };
      add(bySpecies, sp, r);
      add(byBand, band(id), r);
      add(byMarket, String(marketId), r);
    }
  }
  const round = (m: Record<string, Row>) =>
    Object.fromEntries(
      Object.entries(m).map(([k, r]) => [k, Object.fromEntries(Object.entries(r).map(([f, v]) => [f, Math.round(v)]))])
    );
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${calMonth}`,
      bySpecies: round(bySpecies),
      byBand: round(byBand),
      byMarket: round(byMarket),
      boughtBags: Object.fromEntries([...boughtBags].map(([k, v]) => [k, Math.round(v)]))
    })}\n`
  );
  console.error(`[saltBalance] month ${month}`);
}
process.exit(0);
