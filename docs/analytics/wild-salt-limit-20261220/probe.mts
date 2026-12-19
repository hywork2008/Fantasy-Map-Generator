// The salt limit on wild herds and on capture, and the salt retail margin (docs/plan/livestock-salt-shortage.md §10).
// The Salt part is salt-margin-20261219/saltProbe.mts unchanged. Each month it adds, by biome: land area, wild Game and
// its cap, wild horses (Game x getWildHorseShareOfGame), domestic heads by species (young as one) and the horses'
// pasture target and salt need and deficit; and, world-wide, the Game produced (market production totals). Each year,
// the capture record (getLastWildCaptureRecord). On code without getWildHorseShareOfGame (the baseline), wild horses
// use the biome share alone.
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
import {
  getOrCreateFaunaStockTable,
  getOrCreateLivestockFeedTable,
  getOrCreateMarketGoodProductionTotals
} from "../../../src/extensions/economy/context/cellTables";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import { calculatePhysicalAreaHectares } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import * as fauna from "../../../src/extensions/economy/generators/faunaPopulation";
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
const SPECIES = ["Cattle", "Sheep", "Goats", "Horses", "Camels"];
const heads = (c: any) => (c ? Math.max(0, c.young) + Math.max(0, c.breeding) + Math.max(0, c.old) : 0);
const horseGood = getGoods().find(good => good.name === "Horses");
const gameGood = getGoods().find(good => good.name === "Game");
const wildHorseShare = (id: number): number => {
  const f = (fauna as any).getWildHorseShareOfGame;
  if (typeof f === "function") return f(id);
  const world = getWorldContext();
  const tags: string[] = world.biomesData.tags?.[world.pack.cells.biomeCode[id] ?? 0] ?? [];
  return tags.reduce((m, t) => Math.max(m, (fauna.WILD_HORSE_SHARE_OF_GAME_BY_TAG as any)[t] ?? 0), 0);
};
const gameProduced = () => {
  const totals = getOrCreateMarketGoodProductionTotals() ?? {};
  let sum = 0;
  for (const [key, v] of Object.entries(totals)) if (gameGood && key.endsWith(`:${gameGood.i}`)) sum += v;
  return sum;
};
let lastGame = gameProduced();
let lastCaptureYear: number | undefined;
const wild = () => {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const table = getOrCreateFaunaStockTable() ?? {};
  const feed = getOrCreateLivestockFeedTable() ?? {};
  const groups: Record<string, Record<string, number>> = {};
  for (const id of cells.i) {
    if ((cells.h[id] ?? 0) < 20) continue;
    const biome = cells.biomeCode[id] ?? 0;
    const g = (groups[world.biomesData.name?.[biome] ?? String(biome)] ??= {});
    const add = (k: string, v: number) => (g[k] = (g[k] ?? 0) + v);
    add("cells", 1);
    add("areaKm2", calculatePhysicalAreaHectares(world, id) / 100);
    const game = heads(table[`${id}:Game`]);
    add("game", game);
    add("gameCap", fauna.getWildCarryingCapacity(id));
    add("wildHorses", game * wildHorseShare(id));
    for (const sp of SPECIES) add(sp, heads(table[`${id}:${sp}`]));
    const herd = heads(table[`${id}:Horses`]);
    if (horseGood && herd > 0) add("horseTarget", fauna.getDomesticatedCarryingCapacity(id, horseGood, 0));
    add("horseSaltNeedKg", feed[id]?.saltNeedKg?.Horses ?? 0);
    add("horseSaltDeficitKg", feed[id]?.saltDeficitKg?.Horses ?? 0);
  }
  const capture = fauna.getLastWildCaptureRecord();
  const fresh = capture && capture.year !== lastCaptureYear ? capture : null;
  if (fresh) lastCaptureYear = fresh.year;
  const produced = gameProduced();
  const game = produced - lastGame;
  lastGame = produced;
  return {
    gameProduced: Math.round(game),
    capture: fresh,
    biomes: Object.fromEntries(
      Object.entries(groups).map(([k, g]) => [k, Object.fromEntries(Object.entries(g).map(([f, v]) => [f, Math.round(v)]))])
    )
  };
};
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
      ...snapshot(),
      wild: wild()
    })}\n`
  );
  console.error(`[salt] month ${month}`);
}
process.exit(0);
