// N3 of docs/plan/town-employment-and-poor.md §7.3 (docs/plan/labor-per-good.md §7): the inputs a town's needed
// craft and service workers are counted from. Loads a map, runs one month (so the markets, horses and budgets exist)
// and writes, per town, what today's code asks a town person a year of each calibrated good
// (`getAnnualLotsPerTownPerson`, the market's countryside, iron share and horse budgets included), the market's
// people and climate, its millers, and the urban table's workers (`expectedByPool`) per thousand town people.
// The workers themselves are counted by summarize.py, which holds the per-person needs and the labour of each case.
// Changes nothing in the simulation.
// Rows: header { file, rate, settings, laborPersonMonthsPerLot: {good}, ... }, then one { town } per town.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import {
  GOOD_DEMAND_CALIBRATION,
  getAnnualLotsPerTownPerson,
  getLaborPointsPerLotAtDefaultRate,
  UNCALIBRATED_LABOR_POINTS_PER_LOT
} from "../../../src/extensions/economy/generators/craftDemandCalibration";
import {
  getMarketBuyerFactor,
  getRuralShoemakerPeople
} from "../../../src/extensions/economy/generators/footwearDemand";
import { getGrownHorsesByMarket } from "../../../src/extensions/economy/generators/horseshoeDemand";
import { marketTownFlourSacksPerMonth, millersForSacks } from "../../../src/extensions/economy/generators/millCapacity";
import { getEffectiveFootwearPairsPerPerson } from "../../../src/extensions/economy/generators/livestockBodyPolicy";
import {
  type BurgProductionEndEvent,
  setBurgProductionEndObserver
} from "../../../src/extensions/economy/generators/production-generator";
import { URBAN_MEAT_KG_PER_PERSON_YEAR } from "../../../src/extensions/economy/generators/slaughter";
import {
  getMarketBlanketDemandProfile,
  getMarketTextileDemandProfile
} from "../../../src/extensions/economy/generators/textileDemand";
import { getWardrobesPerPersonYear } from "../../../src/extensions/economy/generators/textileHouseholdPolicy";
import { HISTORICAL_TOWN_FULL_GRAIN_NEED_KG } from "../../../src/generators/grainRation";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";
import { getTownAlePoorLiters, getTownAleTaxedShare } from "../../../src/simulation/townAleSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output] = process.argv.slice(2);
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

const round = (value: number, digits = 6) => (Number.isFinite(value) ? Number(value.toPrecision(digits)) : null);

let ends = new Map<number, BurgProductionEndEvent>();
setBurgProductionEndObserver(event => ends.set(event.burgId, event));
await advanceWorld(host, { months: 1 });
setBurgProductionEndObserver(null);

const world = getWorldContext();
const rate = Math.max(1, world.populationRate || 1);
const settings = getMarketSettings();
const burgs = (world.pack.burgs as any[]).filter(burg => burg?.i && !burg.removed);
const markets = new Map(getMarkets().map(market => [market.i, market]));
const horses = getGrownHorsesByMarket();
const marketTownPeople = new Map<number, number>();
for (const burg of burgs)
  marketTownPeople.set(burg.market, (marketTownPeople.get(burg.market) ?? 0) + Math.max(0, burg.population ?? 0) * rate);

// A labour point at the default rate is 1,000 person-months (craftScale.ts); the settings set some goods' labour.
const laborPersonMonthsPerLot: Record<string, number> = {};
for (const [good, points] of Object.entries(UNCALIBRATED_LABOR_POINTS_PER_LOT)) laborPersonMonthsPerLot[good] = points * 1000;
for (const row of GOOD_DEMAND_CALIBRATION)
  laborPersonMonthsPerLot[row.goodName] =
    (getLaborPointsPerLotAtDefaultRate(row.goodName) ?? row.laborPointsPerLotAtDefaultRate) * 1000;

writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    rate,
    laborPersonMonthsPerLot,
    wardrobesPerPersonYear: getWardrobesPerPersonYear(),
    footwearPairsPerPerson: getEffectiveFootwearPairsPerPerson(),
    townGrainKgPerPersonYear: HISTORICAL_TOWN_FULL_GRAIN_NEED_KG * settings.townGrainDietShare,
    townBreadGrainKgPerPersonYear:
      HISTORICAL_TOWN_FULL_GRAIN_NEED_KG * settings.townGrainDietShare * settings.townBreadDietShare,
    urbanMeatKgPerPersonYear: URBAN_MEAT_KG_PER_PERSON_YEAR,
    townAle: {
      litersPerAdult: 300,
      taxedShare: getTownAleTaxedShare(),
      poorLiters: getTownAlePoorLiters()
    },
    ruralShoemakersPerThousand: settings.ruralShoemakersPerThousand
  })}\n`
);

for (const burg of burgs) {
  const end = ends.get(burg.i);
  const market = markets.get(burg.market);
  if (!end || !market) continue;
  const population = Math.max(0, burg.population ?? 0);
  if (!(population > 0)) continue;
  const people = population * rate;
  const townPeople = marketTownPeople.get(market.i) ?? people;
  const lots: Record<string, number | null> = {};
  for (const row of GOOD_DEMAND_CALIBRATION) {
    const value = getAnnualLotsPerTownPerson(row, market);
    if (value != null && value > 0) lots[row.goodName] = round(value);
  }
  const table: Record<string, number | null> = {};
  for (const [pool, points] of end.expectedByPool) if (points > 0) table[pool] = round((points * 1000) / population, 4);
  appendFileSync(
    output,
    `${JSON.stringify({
      b: burg.i,
      p: round(population, 5),
      people: round(people, 5),
      market: market.i,
      port: Boolean(burg.port),
      capital: Boolean(burg.capital),
      buyerFactor: round(getMarketBuyerFactor(market), 5),
      climate: round(getMarketTextileDemandProfile(market.i).climateMultiplier, 4),
      blanketsPerHousehold: round(getMarketBlanketDemandProfile(market.i).climateMultiplier * 2, 4),
      horsesPerTownPerson: round((horses.get(market.i) ?? 0) / townPeople, 5),
      // The market's millers, a month, shared by its towns' people.
      millersPerThousand: round((millersForSacks(marketTownFlourSacksPerMonth(market.i)) / townPeople) * 1000, 5),
      ruralShoemakersPerThousand: round((getRuralShoemakerPeople(people, market) / people) * 1000, 5),
      lots,
      table
    })}\n`
  );
}
console.error(`[needs] ${burgs.length} towns`);
process.exit(0);
