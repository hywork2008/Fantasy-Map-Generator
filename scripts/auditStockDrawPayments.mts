/**
 * Goods users draw from market stock and what they pay for them (docs/plan/market-stock-draw-payments.md M3).
 * Only observers are attached. One JSON line a month:
 * - `draws`: the value (units at the market's price) drawn by goods-flow sink category: construction, funeral,
 *   recipeInput, military, burgDemand, shipbuilding, smelting, minting.
 * - `money`: posted money by channel and account kind, the out side (`<channel>|<kind>|out`) and the in side
 *   (`|in`) apart, for the channels that pay for the draws and those the change moved (craft wages and
 *   ingredients a State paid, the arrival sale of a forge procurement).
 * - `cash`: the towns' households, the rural households, the towns' treasuries, the States and the markets.
 * - `construction`: mean `buildingStock` and summed `dwellingStock`; `military`: the States' unmet supply demand
 *   and supplies drawn by resource; `metallurg`: State and town orders' outstanding units.
 * Also used for docs/plan/construction-wages.md (the builders' wages and the town treasury's flows) and
 * docs/plan/uneaten-live-animal-payment.md (the farms paid for horses and camels, `farmReturn` among the draws) and
 * docs/plan/state-facility-payments.md (State facilities' wages and materials).
 * Usage: tsx scripts/auditStockDrawPayments.mts <archive.fmg> <output.jsonl> [months=36]
 * As scripts/auditCarrierFreight.mts: FMG_CONFLICT_AUTONOMY=peace overrides the saved conflict policy, harvest
 * variability is 0 and caravan raids are off. It runs unchanged before the change, where the new channels are 0.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getMilitaryResourceLedgers } from "../src/extensions/economy/context/fiscal";
import { getConstructionOperations, getMetallurgWorkOrders } from "../src/extensions/economy/context/industry";
import { getBurgMarketLedgers, getMarkets } from "../src/extensions/economy/context/trade";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { setMoneyLedger } from "../src/extensions/economy/generators/accounts";
import { setGoodFlowObserver } from "../src/extensions/economy/generators/goodsBalanceLedger";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { setMarketSettings } from "../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "./lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "36"] = process.argv.slice(2);
const months = Number(length);
if (!input || !output || !Number.isSafeInteger(months) || months < 1)
  throw new Error("Usage: auditStockDrawPayments.mts <archive.fmg> <output.jsonl> [months=36]");
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: Number(process.env.FMG_HARVEST_VARIABILITY ?? 0) });
writeFileSync(output, `${JSON.stringify({ header: true, file: input, months })}\n`);

const DRAW_CATEGORIES = new Set([
  "construction",
  "funeral",
  "recipeInput",
  "military",
  "burgDemand",
  "shipbuilding",
  "smelting",
  "minting",
  // Live animals above the market's keep sent back to the farms (docs/plan/uneaten-live-animal-payment.md).
  "farmReturn"
]);
const CHANNELS = new Set([
  "construction.materials",
  "funeral.goods",
  "processing.recipeInput",
  "metallurg.purchase",
  "military.supplies",
  "procurement.metallurgSale",
  "procurement.shipbuildingSale",
  "shipbuilding.materials",
  "winterSlaughter.ruralPurchase",
  "craft.ingredients",
  "craft.wages",
  "craft.reuse",
  // The builders' wages the town treasury pays (docs/plan/construction-wages.md), and the treasury's other
  // main flows they compete with.
  "construction.wages",
  "household.urbanSpend",
  "town.works",
  // The farms paid for the horses and camels the market takes, and their buying back of those above the
  // keep (docs/plan/uneaten-live-animal-payment.md), beside the other rural goods' farmgate payment.
  "rural.liveAnimalPurchase",
  "rural.liveAnimalReturn",
  "rural.goodsPurchase",
  // State facilities' budgets paid as wages to their towns' households, and their materials
  // (docs/plan/state-facility-payments.md).
  "chemMed.spend",
  "chemMed.materials"
]);

let draws = new Map<string, number>();
let money = new Map<string, number>();
setGoodFlowObserver(flow => {
  if (flow.direction !== "sink" || !DRAW_CATEGORIES.has(flow.category)) return;
  const market = getMarkets().find(candidate => candidate.i === flow.marketId);
  const price = market?.goods[flow.goodId]?.price ?? 0;
  draws.set(flow.category, (draws.get(flow.category) ?? 0) + flow.units * price);
});
setMoneyLedger({
  post(kind, channel, delta) {
    if (!CHANNELS.has(channel) || !delta) return;
    const key = `${channel}|${kind}|${delta > 0 ? "in" : "out"}`;
    money.set(key, (money.get(key) ?? 0) + Math.abs(delta));
  }
});

function cash() {
  const { pack } = getWorldContext() as any;
  const sum = (values: number[]) => round(values.reduce((total, value) => total + (Number(value) || 0), 0));
  return {
    urbanHouseholds: sum(getBurgMarketLedgers().map(ledger => ledger.householdWealth ?? 0)),
    ruralHouseholds: sum(getMarkets().map(market => market.foodLedger?.ruralHouseholdWealth ?? 0)),
    towns: sum((pack.burgs ?? []).filter((burg: any) => burg?.i && !burg.removed).map((burg: any) => burg.treasury ?? 0)),
    states: sum((pack.states ?? []).filter((state: any) => state?.i && !state.removed).map((state: any) => state.treasury ?? 0)),
    markets: sum(getMarkets().map(market => market.marketTreasury?.balance ?? 0))
  };
}

function snapshot(month: number) {
  const operations = getConstructionOperations();
  const military: Record<string, { unmet: number; drawn: number }> = {};
  for (const ledger of getMilitaryResourceLedgers()) {
    for (const [resource, unmet] of Object.entries(ledger.unmetDemand ?? {})) {
      const row = (military[resource] ??= { unmet: 0, drawn: 0 });
      row.unmet += Number(unmet) || 0;
      row.drawn += Number(ledger.lastConsumed?.[resource as keyof typeof ledger.lastConsumed]) || 0;
    }
  }
  const metallurg = { state: 0, burg: 0 };
  for (const order of getMetallurgWorkOrders()) {
    if (order.status === "completed") continue;
    metallurg[order.ownerKind === "state" ? "state" : "burg"] += Math.max(0, order.requestedUnits - order.completedUnits);
  }
  const line = {
    month,
    draws: Object.fromEntries([...draws].map(([key, value]) => [key, round(value)])),
    money: Object.fromEntries([...money].sort().map(([key, value]) => [key, round(value)])),
    cash: cash(),
    construction: {
      buildingStock: round(operations.reduce((sum, op) => sum + (op.buildingStock ?? 0), 0) / Math.max(1, operations.length), 4),
      dwellingStock: round(operations.reduce((sum, op) => sum + (op.dwellingStock ?? 0), 0))
    },
    military: Object.fromEntries(
      Object.entries(military).map(([key, row]) => [key, { unmet: round(row.unmet, 3), drawn: round(row.drawn, 3) }])
    ),
    metallurg: { state: round(metallurg.state, 3), burg: round(metallurg.burg, 3) }
  };
  appendFileSync(output, `${JSON.stringify(line)}\n`);
  draws = new Map();
  money = new Map();
}

snapshot(0);
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  snapshot(month);
  console.error(`[stock-draws] ${input} ${month}/${months}`);
}
setGoodFlowObserver(null);
setMoneyLedger(null);
host.dispose();
