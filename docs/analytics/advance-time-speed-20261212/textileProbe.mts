// Household wardrobes and blankets against need, a month at a time (advance-time-speed-20261212.md §7 item 1):
// for each, summed over markets and split town / country, the need, what was supplied (home work, commissions and
// market purchases), what was bought in the market and paid, and the gaps by cause from the settlement's buyer
// records (`TextileLedger.settlementDiagnostics`). Also the market stock of household garments and blankets.
// Same conditions as scripts/auditShipEarnings.mts (raids off unless FMG_CARAVAN_RAIDS=on, viability check with
// FMG_SHIPYARD_VIABILITY_CHECK=on, FMG_CONFLICT_AUTONOMY, harvest variability 0). Only reads the world.
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> [months=36]
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import type { TextileLedger } from "../../../src/extensions/economy/generators/marketTypes";
import { HOUSEHOLD_GARMENT_NAMES } from "../../../src/extensions/economy/generators/textileRecipeContracts";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "36"] = process.argv.slice(2);
const months = Number(length);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": process.env.FMG_CARAVAN_RAIDS === "on" ? "on" : "off",
  "fmg-shipyard-viability-check": process.env.FMG_SHIPYARD_VIABILITY_CHECK === "on" ? "on" : "off"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: Number(process.env.FMG_HARVEST_VARIABILITY ?? 0) });

const FIELDS = ["need", "supplied", "marketSupplied", "marketPaid", "unmet", "priorityGap", "budgetGap", "stockGap"] as const;
const round = (value: number) => Math.round(value * 100) / 100;

function sumLedgers(pick: (market: any) => TextileLedger | undefined) {
  const out: Record<string, Record<string, number>> = { town: {}, country: {} };
  let home = 0;
  let commissions = 0;
  for (const market of getMarkets()) {
    const ledger = market && pick(market);
    if (!ledger) continue;
    home += ledger.ruralHomeProduction ?? 0;
    commissions += ledger.commissionDeliveries ?? 0;
    for (const buyer of ledger.settlementDiagnostics?.buyers ?? []) {
      const side = out[buyer.rural ? "country" : "town"];
      for (const field of FIELDS) side[field] = (side[field] ?? 0) + (buyer[field] ?? 0);
    }
  }
  for (const side of Object.values(out)) for (const field of FIELDS) side[field] = round(side[field] ?? 0);
  return { ...out, ruralHomeProduction: round(home), commissionDeliveries: round(commissions) };
}

function stockOf(names: (name: string) => boolean): number {
  const ids = getGoods()
    .filter(good => names(good.name))
    .map(good => good.i);
  let total = 0;
  for (const market of getMarkets()) for (const id of ids) total += Math.max(0, market?.goods?.[id]?.stock ?? 0);
  return round(total);
}

const sim = host.simulation as any;
writeFileSync(output, `${JSON.stringify({ header: true, file: input, months })}\n`);
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      date: `${sim.currentYear}-${sim.currentMonth}`,
      garments: sumLedgers(market => market.textileLedger),
      blankets: sumLedgers(market => market.blanketLedger),
      stock: {
        garments: stockOf(name => HOUSEHOLD_GARMENT_NAMES.has(name)),
        blankets: stockOf(name => name === "Wool Blankets")
      }
    })}\n`
  );
  console.error(`[textile] month ${month}`);
}
host.dispose();
