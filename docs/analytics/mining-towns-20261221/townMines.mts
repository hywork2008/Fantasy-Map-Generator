// The mines of the mining towns after N months (docs/analytics/mining-towns-20261221.md): their haul to the market's
// centre, the pithead price ÷ value of each output net of that haul (getMineHeadPriceRatio), the workers and the
// last annual output, and the town's people. Usage (repo root): npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { getGoods, getMineOperations, getMineralDeposits, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getMarketPriceRatio, getMineHaul, getMineHeadPriceRatio } from "../../../src/extensions/economy/generators/mineOperations";
import { getMinedGoodName } from "../../../src/extensions/economy/generators/mineralResources";
import { MINING_TOWN_GROUP } from "../../../src/generators/burgDemographics";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const [input, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
const report = (label: string) => {
  const world = getWorldContext();
  const goods = new Map(getGoods().map(g => [g.name.toLowerCase(), g]));
  const deposits = new Map(getMineralDeposits().map(d => [d.i, d]));
  console.log(`${input.split("/").pop()} ${label}`);
  for (const town of world.pack.burgs.filter(b => b?.i && !b.removed && b.group === MINING_TOWN_GROUP)) {
    console.log(`  town ${town.i} people ${Math.round((town.population ?? 0) * world.populationRate)}`);
    for (const m of getMineOperations().filter(op => op.burgId === town.i)) {
      const d = deposits.get(m.depositId)!;
      const haul = getMineHaul(m, d);
      const prices = d.yields
        .map(y => goods.get(getMinedGoodName(y.commodity)))
        .filter(g => g)
        .map(g => `${g!.name} ${getMarketPriceRatio(m.marketId, g!).toFixed(2)}→${getMineHeadPriceRatio(m.marketId, g!, haul).toFixed(2)}`);
      console.log(`    mine ${m.i} ${d.type} active ${m.active} workers ${Math.round(m.workers)} haulKm ${Math.round(haul.km)} out ${JSON.stringify(m.annualOutputTons)} ${prices.join(", ")}`);
    }
  }
};
report("month 0");
await advanceWorld(host, { months: Number(months) });
report(`month ${months}`);
