/**
 * Who can buy luxuries (luxury-buyers-20261123.md): loads a saved world and counts the characters by
 * lifestyle tier with their wealth, living cost and luxury budget, against the town and rural
 * household purses, the town treasuries and the population.
 *
 *   npx tsx docs/analytics/luxury-buyers-20261123/count.mts <world.fmg> <out.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getSimulationCharacters } from "../../../src/extensions/characters/charactersContext";
import {
  computeLivingCost,
  resolveLifestyleTier,
  wealthReserveYears
} from "../../../src/extensions/economy/generators/characterLivingCosts";
import { characterLuxuryBudget } from "../../../src/extensions/economy/generators/characterLuxuryPurchases";
import { getHouseholdWealth } from "../../../src/extensions/economy/generators/burgMarketLedgers";
import { luxuryBudget } from "../../../src/extensions/economy/generators/luxuryDemand";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();

const world = getWorldContext();
const rate = world.populationRate ?? 1000;
const urbanization = world.urbanization ?? 1;
const burgs = (world.pack.burgs as any[]).filter(b => b?.i && !b.removed);
const townPeople = burgs.reduce((n, b) => n + (b.population ?? 0) * rate * urbanization, 0);
const ruralPeople = Array.from(world.pack.cells.pop as ArrayLike<number>).reduce((n, p) => n + (p || 0), 0) * rate;

const tiers: Record<string, { n: number; wealth: number; living: number; luxury: number; withWealth: number }> = {};
let alive = 0;
for (const c of getSimulationCharacters() as any[]) {
  if (!c || c.dead) continue;
  alive++;
  const tier = resolveLifestyleTier(c);
  const t = (tiers[tier] ??= { n: 0, wealth: 0, living: 0, luxury: 0, withWealth: 0 });
  const wealth = c.wealth || 0;
  const living = computeLivingCost(c);
  const reserve = living * 12 * wealthReserveYears(tier);
  t.n++;
  t.wealth += wealth;
  if (wealth > 0) t.withWealth++;
  t.living += living;
  if (wealth > 0) t.luxury += characterLuxuryBudget(tier, living, Math.max(0, wealth - living - reserve) * 0.1);
}

const townHouseholds = burgs.reduce((n, b) => n + getHouseholdWealth(b.i), 0);
const ruralHouseholds = getMarkets()
  .filter(Boolean)
  .reduce((n, m: any) => n + (m.foodLedger?.ruralHouseholdWealth ?? 0), 0);
const townTreasury = burgs.reduce((n, b) => n + Math.max(0, b.treasury ?? 0), 0);
const townLuxuryBudget = burgs.reduce((n, b) => n + Math.min(luxuryBudget(b), Math.max(0, b.treasury ?? 0)), 0);
const states = (world.pack.states as any[]).filter(s => s?.i && !s.removed);
const stateTreasury = states.reduce((n, s) => n + Math.max(0, s.treasury ?? 0), 0);

const result = {
  input,
  population: { town: Math.round(townPeople), rural: Math.round(ruralPeople), burgs: burgs.length, states: states.length },
  characters: { alive, tiers },
  purses: { townHouseholds, ruralHouseholds, townTreasury, stateTreasury },
  monthlyLuxuryBudgets: { towns: townLuxuryBudget }
};
writeFileSync(output, JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
