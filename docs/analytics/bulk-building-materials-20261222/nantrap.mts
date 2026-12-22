// Runs <months - 1> months, then traps the first non-finite write to a market's good price or stock, its treasury
// balance or its mint ledger's price level, and prints the stack. Usage: npx tsx <this> <map.fmg> <months> <marketId>
import { readFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { Markets } from "../../../src/extensions/economy/generators/markets-generator";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, length, marketArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
await advanceWorld(host, { months: Number(length) - 1 });
const names = new Map(getGoods().map(g => [g.i, g.name]));
const trap = (obj: any, key: string, label: string) => {
  if (!obj) return;
  let value = obj[key];
  Object.defineProperty(obj, key, {
    configurable: true,
    enumerable: true,
    get: () => value,
    set: (v: any) => {
      if (typeof v === "number" && !Number.isFinite(v)) {
        console.error("TRAP", label, key, v, "was", value, new Error().stack?.split("\n").slice(2, 16).join("\n"));
        process.exit(0);
      }
      value = v;
    }
  });
};
for (const m of getMarkets()) {
  if (marketArg && m.i !== Number(marketArg)) continue;
  for (const [id, row] of Object.entries(m.goods ?? {})) {
    trap(row, "price", `m${m.i} ${names.get(Number(id))}`);
    trap(row, "stock", `m${m.i} ${names.get(Number(id))}`);
  }
  trap(m.marketTreasury, "balance", `m${m.i} treasury`);
}
const sell = Markets.sell.bind(Markets);
(Markets as any).sell = (args: any) => {
  const market = Markets.get(args.burg.market);
  const row = market?.goods[args.good.i];
  const price = (Markets as any).customerSellPrice(row?.price ?? args.good.value, args.burg.i, args.good.i);
  if (!Number.isFinite(args.units) || !(price > 0) || !Number.isFinite(args.taxRate))
    console.error("SELLARGS", args.good.name, "units", args.units, "budget", args.budget, "tax", args.taxRate, "rowPrice", row?.price, "customerPrice", price, "maint", market?.maintenanceCondition);
  return sell(args);
};
await advanceWorld(host, { months: 1 });
console.error("no trap");
process.exit(0);
