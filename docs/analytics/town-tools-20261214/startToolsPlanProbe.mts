// The start Tools (docs/plan/iron-distribution.md §5 J-1.11) on a measurement map: by state, the start treasury and the
// value of the start Tools its markets would get with the whole paid (`planStartToolsStock`), and by market the sets
// asked and seeded at the default settings, with the town's and farms' monthly ask.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { planStartToolsStock } from "../../../src/extensions/economy/generators/startToolsStock";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getMarketSettings, setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const tools = getGoods().find((good: any) => good.name === "Tools") as any;
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;
const seededStock = Object.fromEntries(getMarkets().map((m: any) => [m.i, round(m.goods[tools.i]?.stock ?? 0, 2)]));
// A tiny share leaves every state's scale unclamped: scale / share = treasury / cost.
const share = 1e-6;
const base = getMarketSettings().startToolsTreasuryShare;
setMarketSettings({ startToolsTreasuryShare: share });
const plan = planStartToolsStock()!;
setMarketSettings({ startToolsTreasuryShare: base });
const states = (getWorldContext().pack.states ?? []) as any[];
const out = {
  toolsValue: tools.value,
  defaultShare: base,
  states: [...plan.stateScale].map(([id, scale]) => ({
    i: id,
    name: states[id]?.name ?? "",
    treasury: round(states[id]?.treasury ?? 0, 1),
    treasuryOverCost: round(scale / share, 3)
  })),
  markets: [...plan.asked].map(([id, asked]) => ({ i: id, asked: round(asked, 1), stockAfterLoad: seededStock[id] }))
};
writeFileSync(output, `${JSON.stringify(out, null, 1)}\n`);
const ratios = out.states.filter(s => s.i).map(s => s.treasuryOverCost).sort((a, b) => a - b);
console.log(`${input.split("/").pop()}: states ${ratios.length}, treasury/cost min ${ratios[0]} median ${ratios[Math.floor(ratios.length / 2)]} max ${ratios.at(-1)}; asked ${round(out.markets.reduce((s, m) => s + m.asked, 0), 0)} sets`);
process.exit(0);
