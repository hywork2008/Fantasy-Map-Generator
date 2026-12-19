// What the markets pay for Salt and what they sell it at (docs/plan/labor-per-good.md §10.28 の 3). Each month:
// - the shipments dispatched this month (new ids), by kind (fresh output from the works or old stock moved) and
//   whether they cross markets: bags, wholesale paid, freight paid;
// - each state's salt ledger summed: household paid (with tax), tax, livestock paid, household and livestock bags,
//   the livestock demand and its unmet bags (§10.38: the model's herds do not change with unmet salt);
// - the market account postings of the salt channels (`addMoneyLedger`);
// - the per-good market money events for Salt (`setMarketGoodMoneyObserver`);
// - at the month's end, per market: Salt stock, price, the pricing reference (value × price levels, or the landed
//   cost when higher), the landed cost (`saltLandedUnitCost`), the Salt payable and the livestock salt receivable;
// - the saltworks' unit cost of output (wages + fuel per bag, from monthlyWagesPaid / monthlyFuelPaid and output).
// Usage (repo root): npx tsx <this> <map.fmg> <out.jsonl> <months>
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { getSaltShipments, getSaltworks, getStateSaltLedgers } from "../../../src/extensions/economy/context/industry";
import { getApi } from "../../../src/extensions/economy/economyContext";
import { addMoneyLedger } from "../../../src/extensions/economy/generators/accounts";
import {
  getMarketPriceLevel,
  getMoneyPriceLevelForMarket
} from "../../../src/extensions/economy/generators/currencySufficiency";
import { setMarketGoodMoneyObserver } from "../../../src/extensions/economy/generators/marketGoodMoney";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";

const [input, output, length] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const salt = getGoods().find(good => good.name === "Salt");
if (!salt) throw new Error("No Salt");
let channels = new Map<string, number>();
let goodEvents = new Map<string, [number, number]>();
addMoneyLedger({
  post(kind, channel, delta) {
    if (kind !== "market" || !channel.startsWith("salt.")) return;
    channels.set(channel, (channels.get(channel) ?? 0) + delta);
  }
});
setMarketGoodMoneyObserver(event => {
  if (event.goodId !== salt.i) return;
  const row = goodEvents.get(event.channel) ?? [0, 0];
  row[0] += event.amount;
  row[1] += event.units;
  goodEvents.set(event.channel, row);
});
const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const sumClaim = (v: unknown): number =>
  typeof v === "number"
    ? v
    : v && typeof v === "object"
      ? Object.values(v).reduce((t: number, x) => t + sumClaim(x), 0)
      : 0;
let lastShipmentId = Math.max(0, ...getSaltShipments().map(s => s.i));
const snapshot = () => {
  const markets = getMarkets().map(m => {
    const row = m.goods[salt.i];
    const reference = salt.value * getMarketPriceLevel(m) * getMoneyPriceLevelForMarket(m);
    return {
      i: m.i,
      stock: r2(row?.stock ?? 0),
      price: r4(row?.price ?? 0),
      reference: r4(Math.max(reference, m.saltLandedUnitCost ?? 0)),
      valueReference: r4(reference),
      landed: r4(m.saltLandedUnitCost ?? 0),
      payable: r2(sumClaim(m.marketTreasury?.claims?.salt)),
      livestockReceivable: r2(sumClaim(m.marketTreasury?.claims?.ruralSaltReceivable))
    };
  });
  const works = getSaltworks()
    .filter(o => o.active)
    .map(o => ({
      i: o.i,
      market: o.marketId,
      kind: o.kind,
      output: r2(o.monthlyOutputBags ?? 0),
      wages: r2(o.monthlyWagesPaid ?? 0),
      fuel: r2(o.monthlyFuelPaid ?? 0),
      wholesale: r2(o.monthlyWholesaleReceived ?? 0),
      freight: r2(o.monthlyFreightPaid ?? 0)
    }));
  return { markets, works };
};
writeFileSync(output, `${JSON.stringify({ header: true, file: input, saltValue: salt.value, ...snapshot() })}\n`);
for (let month = 1; month <= Number(length); month++) {
  channels = new Map();
  goodEvents = new Map();
  await advanceWorld(host, { months: 1 });
  const shipments: Record<string, { n: number; bags: number; wholesale: number; freight: number }> = {};
  let maxId = lastShipmentId;
  for (const s of getSaltShipments()) {
    maxId = Math.max(maxId, s.i);
    if (s.i <= lastShipmentId) continue;
    const key = `${s.sellerOwner ? "fresh" : "stock"}|${s.fromMarketId === s.toMarketId ? "same" : "cross"}`;
    const row = (shipments[key] ??= { n: 0, bags: 0, wholesale: 0, freight: 0 });
    row.n++;
    row.bags += s.bags;
    row.wholesale += s.wholesalePaid ?? 0;
    row.freight += s.freightPaid ?? 0;
  }
  lastShipmentId = maxId;
  const ledgers = {
    householdPaid: 0,
    tax: 0,
    livestockPaid: 0,
    householdBags: 0,
    livestockBags: 0,
    unmetHousehold: 0,
    livestockDemand: 0,
    unmetLivestock: 0
  };
  for (const l of getStateSaltLedgers()) {
    ledgers.householdPaid += l.monthlyHouseholdPaid ?? 0;
    ledgers.tax += l.monthlySaltTaxPaid ?? 0;
    ledgers.livestockPaid += l.monthlyLivestockPaid ?? 0;
    ledgers.householdBags += l.monthlyHouseholdSalesBags ?? 0;
    ledgers.livestockBags += l.monthlyLivestockSuppliedBags ?? 0;
    ledgers.unmetHousehold += l.monthlyUnmetHouseholdBags ?? 0;
    ledgers.livestockDemand += l.monthlyLivestockDemandBags ?? 0;
    ledgers.unmetLivestock += l.monthlyUnmetLivestockBags ?? 0;
  }
  const context = getApi().simulationContext as any;
  appendFileSync(
    output,
    `${JSON.stringify({
      month,
      calendar: `${context?.currentYear}-${context?.currentMonth}`,
      shipments,
      ledgers: Object.fromEntries(Object.entries(ledgers).map(([k, v]) => [k, r2(v)])),
      channels: Object.fromEntries([...channels].map(([k, v]) => [k, r2(v)])),
      goodEvents: Object.fromEntries([...goodEvents].map(([k, [a, u]]) => [k, [r2(a), r2(u)]])),
      ...snapshot()
    })}\n`
  );
  console.error(`[salt] month ${month}`);
}
process.exit(0);
