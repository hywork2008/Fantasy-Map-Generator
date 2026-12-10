// Horseshoes by market in the third month: the smiths' floor, what the state's budget buys, what was made and bought,
// and the month-end stocks of shoes and Iron Ingot (docs/plan/arms-stockpile.md §9.4).
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getAnnualLotsPerTownPerson, getGoodDemandCalibration } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { laborPeople } from "../../../src/extensions/economy/generators/craftScale";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getAffordableHorseGoodLots } from "../../../src/extensions/economy/generators/horseIronwareBudget";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
const host = createNodeSimulationHost();
const b = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
const sim = host.simulation as any;
const shoes = getGoods().find(g => g.name === "Horseshoes")!;
const ingot = getGoods().find(g => g.name === "Iron Ingot")!;
const made = new Map<number, number>(); const bought = new Map<number, number>();
let rec = false;
setGoodFlowObserver(f => { if (!rec || f.goodId !== shoes.i) return; const m = f.category === "burgCraft" ? made : f.category === "marketInvestment" ? bought : null; if (m) m.set(f.marketId!, (m.get(f.marketId!) ?? 0) + f.units); });
for (let m = 1; m <= 3; m++) {
  rec = m === 3;
  const start = sim.currentMonth; let d = 0;
  do { await advanceWorld(host, { days: 1 }); d++; } while (sim.currentMonth === start && d < 40);
}
const world = getWorldContext(); const rate = world.populationRate;
const row = getGoodDemandCalibration("Horseshoes")!;
const out: any[] = []; let tf = 0, ta = 0, tm = 0;
for (const market of getMarkets()) {
  const people = world.pack.burgs.filter((x: any) => x?.i && !x.removed && x.market === market.i).reduce((a: number, x: any) => a + laborPeople(x.population ?? 0, rate), 0);
  const floor = (people * (getAnnualLotsPerTownPerson(row, market) ?? 0)) / 12;
  const aff = getAffordableHorseGoodLots(market.i, shoes.i);
  tf += floor; ta += aff; tm += made.get(market.i) ?? 0;
  out.push({ m: market.i, townPeople: Math.round(people), floor: +floor.toFixed(1), affordable: +aff.toFixed(1), made: +(made.get(market.i) ?? 0).toFixed(1), bought: +(bought.get(market.i) ?? 0).toFixed(1), shoeStock: +(market.goods[shoes.i]?.stock ?? 0).toFixed(1), ingotStock: +(market.goods[ingot.i]?.stock ?? 0).toFixed(1) });
}
console.log(JSON.stringify({ totalFloor: +tf.toFixed(1), totalAffordable: +ta.toFixed(1), totalMade: +tm.toFixed(1) }));
for (const r of out.sort((a, b) => b.affordable - a.affordable)) console.log(JSON.stringify(r));
