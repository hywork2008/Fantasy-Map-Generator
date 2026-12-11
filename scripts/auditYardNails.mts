/**
 * Why the merchants' yards of markets without iron wait for Nails (docs/plan/shipyard-nails-supply.md §2).
 * Advances a world one day at a time and writes one JSON line a month for the watched markets:
 * - `goods`: [stock, price] of Nails, Iron Ingot, Iron Ore, Charcoal and the other ironware.
 * - `yardDemand` / `yardShortfall`: the merchant yards' material demand (`MerchantYardMaterials`) by good.
 * - `made`: the market's towns' output of the ironware and Charcoal, by good, from the production diagnostics;
 *   `stops`: the planner and execution rows of the same goods by their constraints.
 * - `stages`: trade matching gates for Nails and Iron Ingot into (`in<id>`) or out of (`out<id>`) the
 *   market, with the units of the deals; `flowBudget`: what each belowFlowBudget leg had on both sides.
 * - `yardWait`: yard-days by yard, queue (`q` own and ordered, `s` surplus), reason and missing materials.
 * - `world`: markets holding more than half a unit of Nails or Iron Ingot, with stock and price; the
 *   month's deals of the two goods anywhere.
 * Only observers are attached; the simulation runs unchanged.
 * Usage: tsx scripts/auditYardNails.mts <archive.fmg> <output.jsonl> <months> <marketId,...>
 * Peace (FMG_CONFLICT_AUTONOMY), no raids, the viability check on and no harvest variability, as in
 * docs/analytics/ship-value-sv3-20261210.md.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../src/extensions/economy/context/trade";
import { MerchantYardMaterials } from "../src/extensions/economy/generators/merchantYardMaterials";
import { setTradeStageObserver } from "../src/extensions/economy/generators/tradeStageObserver";
import { getUrbanCraftCapacityRecords } from "../src/extensions/economy/generators/urbanCraftCapacity";
import { getShipbuildingRuntimeState } from "../src/extensions/shipbuilding/shipbuildingContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { setMarketSettings } from "../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "./lib/conflictAutonomyFromEnv.mts";

const [input, output, length, watched] = process.argv.slice(2);
const months = Number(length);
if (!input || !output || !Number.isSafeInteger(months) || months < 1 || !watched)
  throw new Error("Usage: auditYardNails.mts <archive.fmg> <output.jsonl> <months> <marketId,...>");
const targets = new Set(watched.split(",").map(Number));
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": "off",
  "fmg-shipyard-viability-check": "on"
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });

const WATCHED_GOODS = ["Nails", "Iron Ingot", "Iron Ore", "Charcoal", "Tools", "Horseshoes", "Cauldrons"];
const TRADED = new Set(["Nails", "Iron Ingot"]);
const goodName = new Map(getGoods().map(good => [good.i, good.name]));
const goodIds = new Map(getGoods().map(good => [good.name, good.i]));
const byName = (map: ReadonlyMap<number, number>) =>
  Object.fromEntries([...map].map(([id, units]) => [goodName.get(id) ?? String(id), round(units)]));
writeFileSync(output, "");

let stages: Record<string, number> = {};
let flowBudget: Record<string, unknown>[] = [];
let dealsAnywhere: Record<string, number> = {};
setTradeStageObserver(event => {
  const name = goodName.get(event.goodId);
  if (!name || !TRADED.has(name)) return;
  if (event.stage === "deal") dealsAnywhere[name] = round((dealsAnywhere[name] ?? 0) + (event.units ?? 0));
  const inbound = targets.has(event.importerId);
  if (!inbound && !targets.has(event.exporterId)) return;
  const side = inbound ? `in${event.importerId}` : `out${event.exporterId}`;
  const key = `${side}:${name}:${event.stage}${event.reason ? `/${event.reason}` : ""}`;
  stages[key] = (stages[key] ?? 0) + 1;
  if (event.stage === "deal") stages[`${key}:units`] = round((stages[`${key}:units`] ?? 0) + (event.units ?? 0));
  if (event.stage === "belowFlowBudget" && inbound) {
    const units = event.flowBudgetUnits;
    flowBudget.push({
      good: name,
      exporter: event.exporterId,
      importer: event.importerId,
      days: round(event.durationDays ?? 0, 1),
      available: round(units?.available ?? 0),
      needed: round(units?.needed ?? 0),
      exportBudget: units?.exportBudget === undefined ? null : round(units.exportBudget)
    });
  }
});

let yardWait: Record<string, number> = {};
const sampleYards = () => {
  const runtime = getShipbuildingRuntimeState() as any;
  const burgs = (getWorldContext() as any).pack.burgs ?? [];
  for (const [kind, table] of [
    ["q", runtime.queues],
    ["s", runtime.surplusQueues]
  ] as const) {
    for (const [burgId, entry] of Object.entries(table ?? {}) as [string, any][]) {
      const market = burgs[Number(burgId)]?.market;
      if (!targets.has(market) || !entry?.blockedReason) continue;
      const key = `${market}:${burgId}:${kind}:${entry.blockedReason}:${JSON.stringify(entry.missingMaterials ?? {})}`;
      yardWait[key] = (yardWait[key] ?? 0) + 1;
    }
  }
};

const snapshot = () => {
  const markets = getMarkets().filter(Boolean);
  const out: Record<string, unknown> = {};
  const craftRecords = getUrbanCraftCapacityRecords();
  for (const market of markets.filter(candidate => targets.has(candidate.i))) {
    const goods: Record<string, [number, number] | null> = {};
    for (const name of WATCHED_GOODS) {
      const row = market.goods[goodIds.get(name) ?? -1];
      goods[name] = row ? [round(row.stock), round(row.price)] : null;
    }
    const made: Record<string, number> = {};
    const stops: Record<string, number> = {};
    for (const record of craftRecords.filter(row => row.marketId === market.i)) {
      for (const row of record.productionDiagnostics?.rows ?? []) {
        const name = row.goodId === null ? undefined : goodName.get(row.goodId);
        if (!name || !WATCHED_GOODS.includes(name)) continue;
        if (row.stage === "execution") made[name] = round((made[name] ?? 0) + (row.outputLots ?? 0));
        const key = `${name}:${row.stage}:${row.constraints.join(",") || "ok"}`;
        stops[key] = (stops[key] ?? 0) + row.count;
      }
    }
    out[market.i] = {
      goods,
      yardDemand: byName(MerchantYardMaterials.getDemandByGood(market.i)),
      yardShortfall: byName(MerchantYardMaterials.getShortfallByGood(market.i)),
      made,
      stops
    };
  }
  const holding = (name: string) => {
    const id = goodIds.get(name) ?? -1;
    return markets
      .map(market => [market.i, round(market.goods[id]?.stock ?? 0, 2), round(market.goods[id]?.price ?? 0, 2)])
      .filter(([, stock]) => stock > 0.5);
  };
  out.world = { nails: holding("Nails"), ingot: holding("Iron Ingot"), deals: dealsAnywhere };
  return out;
};

appendFileSync(output, `${JSON.stringify({ month: 0, ...snapshot() })}\n`);
const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    sampleYards();
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  appendFileSync(output, `${JSON.stringify({ month, stages, flowBudget, yardWait, ...snapshot() })}\n`);
  console.error(`[yard-nails] month ${month}`);
  stages = {};
  flowBudget = [];
  dealsAnywhere = {};
  yardWait = {};
}
setTradeStageObserver(null);
process.exit(0);
