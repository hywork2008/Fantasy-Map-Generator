/**
 * Freight of every cargo departure, by who would pay it and who carried it
 * (docs/plan/carrier-freight-payment.md F1). Only observers are attached; no money moves.
 * Each departure is one stage of its route: a shipment that reaches its port overland or by river
 * leaves twice, the inland stage and then the sea stage (`stageSegments()`), and each stage is
 * charged its own legs of the whole route's freight (`getTransportCost()`, split by leg length times
 * the way's rate, as `getSeaFreightShare()` does).
 * - kind: `trade` (market to market, freight already paid when booked, `payFreight()`), `town`
 *   (a town and its market, no freight paid), `coLoad` (staple food riding spare room).
 * - way: land (own carts and hired carts kept apart), river, sea.
 * - carrier: a hull's home port town; the dispatching market for its own carts and barges.
 * One JSON line a month: totals by kind and way, the town payers and the carriers by burg or market,
 * and money posted on the channels that frame them (towns' sales and purchases, trade freight).
 * Since F2 the carriage is paid (`carrierFreight.ts`): `paid` holds what each kind of payer owed and
 * paid by way, from `setCarrierFreightObserver`, and the payment channels are among the watched ones.
 * Since unpaid-payments.md the co-load staple price, the State's procurement and its carriage, State
 * ship materials and surplus ships are paid too: their channels are watched, with the States' and
 * markets' cash and the yard-days held for want of money (`stalled`).
 * Usage: tsx scripts/auditCarrierFreight.mts <archive.fmg> <output.jsonl> [months=36] [--commands scenario.json]
 * `--commands` runs a debug scenario (docs/plan/simulation-debug-commands.md §6) after the settings
 * are applied and before the watchers start, so the money it creates is not counted; each step's
 * result goes in the header, with the number of debug commands the world now records (§8)
 * (docs/plan/payment-verification-scenarios.md §5). A failing scenario stops the run.
 * FMG_CONFLICT_AUTONOMY=peace overrides the saved conflict policy; harvest variability is 0 and
 * caravan raids are off, as in scripts/auditShipEarnings.mts.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../src/extensions/economy/context/trade";
import { setMoneyLedger } from "../src/extensions/economy/generators/accounts";
import { setCarrierFreightObserver } from "../src/extensions/economy/generators/carrierFreight";
import type { Caravan, TradeRouteSegment } from "../src/extensions/economy/generators/marketTypes";
import { nominal } from "../src/extensions/economy/generators/moneyScale";
import { stageSegments } from "../src/extensions/economy/generators/seaRoutePorts";
import { getFreightModeFactor, getTransportCost } from "../src/extensions/economy/generators/tradeOpportunityEstimator";
import { setCargoDepartureObserver } from "../src/extensions/economy/generators/tradeStageObserver";
import {
  getRouteDistanceKm,
  getSegmentDistanceMapUnits
} from "../src/extensions/economy/generators/tradeRouteDuration";
import { getShipbuildingRuntimeState } from "../src/extensions/shipbuilding/shipbuildingContext";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { setMarketSettings } from "../src/simulation/marketSettings";
import { applyConflictAutonomyFromEnv } from "./lib/conflictAutonomyFromEnv.mts";

const argv = process.argv.slice(2);
const commandsAt = argv.indexOf("--commands");
const commands = commandsAt >= 0 ? argv.splice(commandsAt, 2)[1] : undefined;
const [input, output, length = "36"] = argv;
const months = Number(length);
if (!input || !output || !Number.isSafeInteger(months) || months < 1 || (commandsAt >= 0 && !commands))
  throw new Error("Usage: auditCarrierFreight.mts <archive.fmg> <output.jsonl> [months=36] [--commands scenario.json]");
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: Number(process.env.FMG_HARVEST_VARIABILITY ?? 0) });
const world = () => getWorldContext() as any;
const scenario = commands ? await host.runDebugScenario(JSON.parse(readFileSync(commands, "utf8"))) : undefined;
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    moneyScale: nominal(1),
    ...(scenario ? { commands, scenario } : {}),
    debugCommands: host.simulation.debug?.log.length ?? 0
  })}\n`
);
if (scenario && !scenario.ok) {
  console.error(`[carrier-freight] scenario ${commands} failed: ${JSON.stringify(scenario.results.at(-1))}`);
  process.exit(1);
}

type Way = "land" | "hiredLand" | "river" | "sea";
type Kind = "trade" | "town" | "coLoad";
type Row = { departures: number; slots: number; freight: number };
const wayOf = (type: TradeRouteSegment["type"]): Exclude<Way, "hiredLand"> =>
  type === "sea" || type === "water" ? "sea" : type === "river" ? "river" : "land";

let totals = new Map<string, Row>();
/** Town freight by paying burg: [as seller, as buyer]. */
let townPayers = new Map<number, [number, number]>();
/** Freight by carrier: `hull:<home burg>` or `market:<market id>`, split by kind. */
let carriers = new Map<string, Record<Kind, number>>();
/** Trade sea freight now paid to the exporter's centre town against the hull's home town. */
let tradeSeaMoves = { sameTown: 0, otherTown: 0 };

const add = (key: string, slots: number, freight: number, departure: boolean) => {
  const row = totals.get(key) ?? { departures: 0, slots: 0, freight: 0 };
  row.departures += departure ? 1 : 0;
  row.slots += slots;
  row.freight += freight;
  totals.set(key, row);
};
const credit = (carrier: string, kind: Kind, freight: number) => {
  const row = carriers.get(carrier) ?? { trade: 0, town: 0, coLoad: 0 };
  row[kind] += freight;
  carriers.set(carrier, row);
};

/** Each way's share of the whole route's freight that this stage's legs carry. */
function stageShares(caravan: Caravan): Record<Exclude<Way, "hiredLand">, number> {
  const weight = (segment: TradeRouteSegment) =>
    (segment.points?.length ? getSegmentDistanceMapUnits({ points: segment.points }) : 0) *
    getFreightModeFactor(segment.type);
  const all = caravan.routeSegments.reduce((sum, segment) => sum + weight(segment), 0);
  const shares = { land: 0, river: 0, sea: 0 };
  if (!(all > 0)) return shares;
  for (const segment of stageSegments(caravan)) shares[wayOf(segment.type)] += weight(segment) / all;
  return shares;
}

setCargoDepartureObserver(event => {
  const caravan = event as Caravan;
  const goods = new Map(getGoods().map(good => [good.i, good]));
  const distanceKm = getRouteDistanceKm(caravan.routeSegments, world().distanceScale);
  const shares = stageShares(caravan);
  const town = caravan.sellerType === "burg" || caravan.buyerType === "burg";
  const allocations = caravan.transportAllocations ?? [];
  const land = allocations.filter(allocation => allocation.mode === "land");
  const landUnits = land.reduce((sum, allocation) => sum + allocation.unitCount, 0);
  const hiredUnits = land.reduce((sum, allocation) => sum + (allocation.hiredUnits ?? 0), 0);
  const hiredShare = landUnits > 0 ? hiredUnits / landUnits : 0;
  const hulls = allocations.flatMap(allocation =>
    allocation.mode === "water" ? (allocation.shipHullIds ?? []).map(id => ({ id, allocation })) : []
  );
  const hullSlots = hulls.reduce(
    (sum, hull) => sum + (hull.allocation.usedSlots ?? 0) / Math.max(1, hull.allocation.shipHullIds!.length),
    0
  );
  const dispatcher = caravan.transportDispatcherMarketId;
  const exporterCentre =
    caravan.sellerType === "market" ? getMarkets().find(market => market.i === caravan.seller)?.centerBurgId : undefined;
  const runtime = getShipbuildingRuntimeState();
  const seen = new Set<string>();
  for (const item of caravan.payload) {
    const good = goods.get(item.goodId);
    if (!good || !(item.units > 0)) continue;
    const kind: Kind = item.isFoodCoLoad ? "coLoad" : town ? "town" : "trade";
    const slots = item.units * (item.cargoSlotsPerUnit ?? 0);
    const freight = getTransportCost(distanceKm, good, caravan.routeSegments) * item.units;
    for (const way of ["land", "river", "sea"] as const) {
      const amount = freight * shares[way];
      if (!(shares[way] > 0)) continue;
      const parts: [Way, number][] =
        way === "land"
          ? [
              ["land", amount * (1 - hiredShare)],
              ["hiredLand", amount * hiredShare]
            ]
          : [[way, amount]];
      for (const [part, value] of parts) {
        if (!(value > 0)) continue;
        const key = `${kind}|${part}`;
        add(key, slots * (value / amount), value, !seen.has(key));
        seen.add(key);
      }
      if (way === "sea" && hulls.length && hullSlots > 0) {
        for (const hull of hulls) {
          const share = (hull.allocation.usedSlots ?? 0) / hull.allocation.shipHullIds!.length / hullSlots;
          const home = runtime.hulls[hull.id]?.homeBurgId;
          credit(`hull:${home ?? "?"}`, kind, amount * share);
          if (kind === "trade") {
            if (home !== undefined && home === exporterCentre) tradeSeaMoves.sameTown += amount * share;
            else tradeSeaMoves.otherTown += amount * share;
          }
        }
      } else if (way === "sea") credit("noHull", kind, amount);
      else if (dispatcher !== undefined) credit(`market:${dispatcher}`, kind, way === "land" ? amount * (1 - hiredShare) : amount);
      if (kind === "town") {
        const paid = caravan.sellerType === "burg" ? 0 : 1;
        const payer = caravan.sellerType === "burg" ? caravan.seller : caravan.buyer;
        const row = townPayers.get(payer) ?? [0, 0];
        row[paid] += amount;
        townPayers.set(payer, row);
      }
    }
  }
});

let paid = new Map<string, { due: number; paid: number; byWay: Record<string, number> }>();
setCarrierFreightObserver(event => {
  const row = paid.get(event.kind) ?? { due: 0, paid: 0, byWay: {} };
  row.due += event.due;
  row.paid += event.paid;
  for (const [way, amount] of Object.entries(event.byWay)) row.byWay[way] = (row.byWay[way] ?? 0) + amount;
  paid.set(event.kind, row);
});

let channels = new Map<string, number>();
const WATCHED = new Set([
  "market.burgSale",
  "market.burgPurchase",
  "trade.freight",
  "craft.consignmentSettle",
  "trade.seaFreightHeld",
  "trade.seaFreight",
  "freight.townCargo",
  "freight.coLoad",
  "shipbuilding.materials",
  "food.coLoadPrice",
  "procurement.strategic",
  "procurement.freight",
  "procurement.shipbuildingSale",
  "shipbuilding.surplusSale"
]);
setMoneyLedger({
  post(kind, channel, delta) {
    if (!delta || !WATCHED.has(channel)) return;
    channels.set(`${kind}|${channel}`, (channels.get(`${kind}|${channel}`) ?? 0) + delta);
    // A transfer between two accounts of one kind nets to zero: its received side is kept apart too.
    if (delta > 0) channels.set(`${kind}|${channel}|in`, (channels.get(`${kind}|${channel}|in`) ?? 0) + delta);
  }
});

const burgMoney = () => {
  const burgs = (world().pack.burgs ?? []).filter((burg: any) => burg?.i && !burg.removed);
  return {
    burgs: burgs.length,
    treasury: round(burgs.reduce((sum: number, burg: any) => sum + (burg.treasury ?? 0), 0), 1)
  };
};

const sum = (values: number[]) => round(values.reduce((total, value) => total + value, 0), 1);
const cash = () => ({
  states: sum((world().pack.states ?? []).filter((state: any) => state?.i && !state.removed).map((state: any) => state.treasury ?? 0)),
  markets: sum(getMarkets().map(market => market.marketTreasury?.balance ?? 0))
});
/** Yard-days a queue waited for money, by queue (`state`/`market` own queues, `surplus`). */
let stalled = { state: 0, market: 0, surplus: 0 };
const countStalled = () => {
  const runtime = getShipbuildingRuntimeState() as any;
  for (const entry of Object.values(runtime.queues ?? {}) as any[])
    if (entry?.blockedReason === "insufficientFunds") stalled[entry.owner === "state" ? "state" : "market"]++;
  for (const entry of Object.values(runtime.surplusQueues ?? {}) as any[])
    if (entry?.blockedReason === "insufficientFunds") stalled.surplus++;
};

const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    countStalled();
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  const line = {
    month,
    date: [sim.currentYear, sim.currentMonth, sim.currentDay],
    days,
    totals: Object.fromEntries(
      [...totals].map(([key, row]) => [
        key,
        { departures: row.departures, slots: round(row.slots, 1), freight: round(row.freight) }
      ])
    ),
    townPayers: Object.fromEntries([...townPayers].map(([id, [sold, bought]]) => [id, [round(sold), round(bought)]])),
    carriers: Object.fromEntries(
      [...carriers].map(([key, row]) => [
        key,
        { trade: round(row.trade), town: round(row.town), coLoad: round(row.coLoad) }
      ])
    ),
    tradeSeaMoves: { sameTown: round(tradeSeaMoves.sameTown), otherTown: round(tradeSeaMoves.otherTown) },
    channels: Object.fromEntries([...channels].map(([key, value]) => [key, round(value, 2)])),
    paid: Object.fromEntries(
      [...paid].map(([kind, row]) => [
        kind,
        {
          due: round(row.due),
          paid: round(row.paid),
          byWay: Object.fromEntries(Object.entries(row.byWay).map(([way, amount]) => [way, round(amount)]))
        }
      ])
    ),
    towns: burgMoney(),
    cash: cash(),
    stalled
  };
  appendFileSync(output, `${JSON.stringify(line)}\n`);
  console.error(`[carrier-freight] month ${month} (${days} days)`);
  totals = new Map();
  townPayers = new Map();
  carriers = new Map();
  tradeSeaMoves = { sameTown: 0, otherTown: 0 };
  channels = new Map();
  paid = new Map();
  stalled = { state: 0, market: 0, surplus: 0 };
}
setCargoDepartureObserver(null);
setCarrierFreightObserver(null);
setMoneyLedger(null);
process.exit(0);
