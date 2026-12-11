// The states' monthly farm budget (treasury × STATE_BUDGET_SHARE_OF_TREASURY ÷ 12) against the monthly cost of the
// grown horses' shoes and harness, after the first month (docs/plan/arms-stockpile.md §8).
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { STATE_BUDGET_SHARE_OF_TREASURY } from "../../../src/extensions/economy/generators/farmToolsDemand";
import { getStateHorseIronwareYearCost } from "../../../src/extensions/economy/generators/ironwareBuyers";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
const host = createNodeSimulationHost();
const b = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
const sim = host.simulation as any; const start = sim.currentMonth; let d = 0;
do { await advanceWorld(host, { days: 1 }); d++; } while (sim.currentMonth === start && d < 40);
const states = getWorldContext().pack.states;
let budget = 0, treasury = 0;
for (const s of states) if (s?.i && !s.removed) { treasury += Math.max(0, s.treasury ?? 0); budget += Math.max(0, s.treasury ?? 0) * STATE_BUDGET_SHARE_OF_TREASURY / 12; }
const cost = [...getStateHorseIronwareYearCost().values()].reduce((a, c) => a + c, 0) / 12;
const shoes = getGoods().find(g => g.name === "Horseshoes")!;
console.log(JSON.stringify({ treasury: Math.round(treasury), share: STATE_BUDGET_SHARE_OF_TREASURY, monthFarmBudget: Math.round(budget), monthHorseIronwareCost: Math.round(cost), shoeValue: shoes.value, meanShoePrice: getMarkets().reduce((a, m) => a + (m.goods[shoes.i]?.price ?? 0), 0) / getMarkets().length }));
