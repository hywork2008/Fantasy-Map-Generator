// The States' money and price level month by month (docs/analytics/coinage-price-level-20261222.md): each State's mint
// ledger (price level P, money, 12 months of demand, coin minted and worn) and its people, and the markets' Lead Ingot
// stock, price and the lead the furnaces poured. Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets, getMintLedgers, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { setExtractionObserver } from "../../../src/extensions/economy/generators/extractionObserver";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
writeFileSync(output, "");
const ingots: Record<string, number> = {};
setExtractionObserver({
  smelter: o => {
    for (const ore of o.ores) ingots[ore.commodity] = (ingots[ore.commodity] ?? 0) + (ore.ingotsDelivered ?? 0);
  }
});
const LEAD = getGoods().find(g => g.name === "Lead Ingot")!;
for (let month = 1; month <= Number(months); month++) {
  for (const key of Object.keys(ingots)) delete ingots[key];
  await advanceWorld(host, { months: 1 });
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1);
  const states = getMintLedgers().map(l => {
    const state = world.pack.states[l.stateId];
    const people = ((state?.rural ?? 0) + (state?.urban ?? 0)) * rate;
    return {
      stateId: l.stateId,
      people: Math.round(people),
      priceLevel: l.priceLevel ?? 1,
      money: Math.round(l.circulation),
      yearDemand: Math.round(l.currencyDemand * 12),
      minted: Math.round(l.lastMintedValue),
      wear: Math.round(l.lastWear ?? 0)
    };
  });
  const lead = getMarkets().filter(m => m).map(m => m.goods[LEAD.i] ?? { stock: 0, price: 0 });
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      states,
      lead: {
        stock: Math.round(lead.reduce((s, g) => s + g.stock, 0)),
        medianPrice: lead.map(g => g.price).filter(p => p > 0).sort((a, b) => a - b)[Math.floor(lead.length / 2)] ?? 0,
        value: LEAD.value
      },
      ingots: Object.fromEntries(Object.entries(ingots).map(([k, v]) => [k, Number(v.toFixed(2))]))
    })}\n`
  );
}
