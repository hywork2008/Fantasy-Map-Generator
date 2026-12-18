// docs/analytics/n5-materials-20261218.md §6.3: per person, on a map just loaded, the market people, the wardrobes a
// person wears out, the homes' yearly wool need, the sheep and their yearly clip (kg). Usage (repo root):
// npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getOrCreateFaunaStockTable, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getAnnualWoolPotentialKg } from "../../../src/extensions/economy/generators/woolProduction";
import { getMarketTextileDemandProfile, getMarketBlanketDemandProfile } from "../../../src/extensions/economy/generators/textileDemand";
import { getWardrobesPerPersonYear } from "../../../src/extensions/economy/generators/wardrobeNeeds";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
const host = createNodeSimulationHost();
const bytes = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
let people = 0, garments = 0, blankets = 0, need = 0;
for (const m of getMarkets()) {
  const p = getMarketTextileDemandProfile(m.i);
  people += p.populationLots * 1000; garments += p.annualDemand; blankets += getMarketBlanketDemandProfile(m.i).annualDemand;
  need += (m.ruralTextileProduction?.woolNeedLots ?? 0) * 12;
}
let sheep = 0, potential = 0;
const stock = getOrCreateFaunaStockTable() ?? {};
for (const [key, c] of Object.entries(stock)) if (key.endsWith(":Sheep")) { sheep += c.young + c.breeding + c.old; potential += getAnnualWoolPotentialKg(Number(key.split(":")[0])); }
console.log(JSON.stringify({ people, wardrobes: getWardrobesPerPersonYear(), garmentLotsYear: garments, blanketLotsYear: blankets, homeWoolNeedKgYear: need * 1500, sheep, potentialClipKg: potential, kgPerSheep: potential / sheep, sheepPerPerson: sheep / people, potentialKgPerPerson: potential / people, homeNeedKgPerPerson: need * 1500 / people }));
process.exit(0);
