/**
 * Milling need against the mills a map has (docs/analytics/milling-need-20261205.md): per market and month,
 * the towns' and the countryside's grain need, the flour and mills and mill workers that need takes at the
 * historical rates, and the town mills, flour milled and flour eaten the economy has.
 * Caravan raids off, so two runs of the same map, code and settings give the same result.
 * Usage: npx tsx scripts/auditMillingNeed.mts <archive.fmg> <output.json> [months]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getOrCreateMarketGoodProductionTotals } from "../src/extensions/economy/context/cellTables";
import {
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getVillageMillerWorkers
} from "../src/extensions/economy/economyContext";
import { WAIN_KG } from "../src/extensions/economy/generators/goodMeasureCatalog";
import { getMarketRuralPopulation } from "../src/extensions/economy/generators/marketPopulation";
import { millCountsForBurg } from "../src/extensions/economy/generators/millCapacity";
import { grainPerFlourBatch } from "../src/extensions/economy/generators/townMills";
import { getVillageMillersByCell, getVillageMillStock } from "../src/extensions/economy/generators/villageMills";
import { advanceWorld, createNodeSimulationHost } from "../src/simulation/adapters/node";
import { getMarketSettings } from "../src/simulation/marketSettings";

/** Langdon: wind and water mills ground about 80% of the grain c.1300, the rest hand and horse mills. */
const MILLED_SHARE = 0.8;
/** Langdon: a pair of stones ground 250-500 quarters a year; a quarter of wheat about 218 kg. */
const STONE_PAIR_KG_YEAR = [250 * 218, 500 * 218] as const;
/** Langdon 1996: 15,000-25,000 full-time workers for about 10,000 mills c.1300, upkeep included. */
const WORKERS_PER_MILL = [1.5, 2.5] as const;
/** E1: millers 0.4% of the employed townspeople, 1.8 a thousand (urban-craft-staffing.md §4.3). */
const TOWN_MILLERS_PER_THOUSAND = 1.8;
/** Holt and Langdon: about 12,000 mills for 4.5-6 million people c.1300. */
const PEOPLE_PER_MILL = [375, 500] as const;

const [input, output, length = "12"] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const sim = host.simulation as { worldSettings?: Record<string, string> };
sim.worldSettings = { ...sim.worldSettings, "fmg-caravan-raids": "off" };
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const rows: unknown[] = [];
const lastMilled = new Map<number, number>();
for (let month = 1; month <= Number(length); month++) {
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const goods = getGoods();
  const flour = goods.find(g => g.name === "Flour")!;
  const grain = goods.find(g => g.tags?.includes("stapleFood"))!;
  const grainPerSack = grainPerFlourBatch(flour, grain);
  const sackKg = grainPerSack * WAIN_KG;
  const settings = getMarketSettings();
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  const rate = world.populationRate ?? 1000;
  const urbanization = world.urbanization ?? 1;
  // Village millers the rural workforce took, and those the planned mills ask for (grain-milling-methods.md §19).
  const column = getMarketCellColumn();
  const millerWorkers = getVillageMillerWorkers();
  const millersWanted = getVillageMillersByCell();
  const villageMillerWorkers = new Map<number, number>();
  const villageMillersWanted = new Map<number, number>();
  for (const cell of world.pack.cells.i) {
    const id = column[cell];
    if (!id) continue;
    villageMillerWorkers.set(id, (villageMillerWorkers.get(id) ?? 0) + (millerWorkers[cell] ?? 0));
    villageMillersWanted.set(id, (villageMillersWanted.get(id) ?? 0) + (millersWanted[cell] ?? 0));
  }
  for (const market of getMarkets()) {
    const towns = world.pack.burgs.filter(
      (b: { i?: number; removed?: boolean; market?: number }) => b?.i && !b.removed && b.market === market.i
    ) as { i: number; population?: number }[];
    let mills = 0;
    let waterMills = 0;
    let windMills = 0;
    let horseMills = 0;
    for (const town of towns) {
      const c = millCountsForBurg(town.i);
      mills += c.wind * (c.windUtilization ?? 1) + c.water + (c.horse ?? 0);
      horseMills += c.horse ?? 0;
      waterMills += c.water;
      windMills += c.wind;
    }
    const townPeople = towns.reduce((n, t) => n + (t.population ?? 0) * rate * urbanization, 0);
    const ruralPeople = getMarketRuralPopulation(world, market.i);
    const c = market.foodLedger?.monthlyConsumption;
    const townGrainKg = (c?.urbanNeed ?? 0) * WAIN_KG;
    const ruralGrainKg = (c?.ruralNeed ?? 0) * WAIN_KG;
    const milledTotal = totals[`${market.i}:${flour.i}`] ?? 0;
    const milled = milledTotal - (lastMilled.get(market.i) ?? 0);
    lastMilled.set(market.i, milledTotal);
    const townFlourWantSacks = (townGrainKg * settings.townBreadDietShare) / sackKg;
    const allMilledKg = (townGrainKg + ruralGrainKg) * MILLED_SHARE;
    const millsFor = (kg: number) => STONE_PAIR_KG_YEAR.map(cap => round((kg * 12) / cap, 1));
    const townMillsNeeded = millsFor(townGrainKg * MILLED_SHARE);
    const allMillsNeeded = millsFor(allMilledKg);
    rows.push({
      month,
      market: market.i,
      townPeople: Math.round(townPeople),
      ruralPeople: Math.round(ruralPeople),
      townGrainT: round(townGrainKg / 1000, 1),
      ruralGrainT: round(ruralGrainKg / 1000, 1),
      waterMills,
      windMills,
      horseMills,
      village: getVillageMillStock(market.i),
      millsAtWork: round(mills),
      capacitySacks: round(mills * settings.millSacksPerMonth),
      milledSacks: round(milled),
      townFlourWantSacks: round(townFlourWantSacks),
      townFlourEatenSacks: round((c?.urbanFlour ?? 0) / grainPerSack),
      // Mills (pairs of stones) the need takes at 500 and at 250 quarters a year.
      townMillsNeeded,
      allMillsNeeded,
      millsByPeople: PEOPLE_PER_MILL.map(p => round((townPeople + ruralPeople) / p, 1)),
      millWorkersNeeded: [
        round(allMillsNeeded[0] * WORKERS_PER_MILL[0], 1),
        round(allMillsNeeded[1] * WORKERS_PER_MILL[1], 1)
      ],
      townMillWorkers: [round(mills * WORKERS_PER_MILL[0], 1), round(mills * WORKERS_PER_MILL[1], 1)],
      townMillersE1: round((townPeople / 1000) * TOWN_MILLERS_PER_THOUSAND, 1),
      // P1 records (grain-milling-methods.md §4.6, §4.7).
      millersRecorded: market.foodLedger?.monthlyMilling?.millers ?? 0,
      villageMillerWorkers: round(villageMillerWorkers.get(market.i) ?? 0, 2),
      villageMillersWanted: round(villageMillersWanted.get(market.i) ?? 0, 2),
      dietForms: c?.dietForms ?? null
    });
  }
  writeFileSync(output, JSON.stringify(rows));
  console.error("month", month);
}
process.exit(0);
