/**
 * Merchant hull earnings and sea cargo left for want of hulls (docs/plan/shipbuilding-viability.md
 * §4.1, Phase V2). Advances a world one day at a time and writes one JSON line a month:
 * - `hulls`: per merchant hull, days by state (lying free, reserved, sailing with cargo, sailing in
 *   ballast, under repair), voyages with cargo and in ballast, slots loaded against capacity, the
 *   sea-leg freight of its cargo split by own market's cargo and chartered cargo, lost voyages.
 * - `shortfall` / `booked`: sea cargo slots and their freight by exporter, importer, good and the
 *   port burg the sea leg leaves from, as trade matching saw them (`setSeaFreightObserver`).
 * - `ports`: free hulls lying at each port burg and their idle days; `markets`: price level.
 * - `yardCost`: each merchant yard market's material prices and the material cost of each merchant
 *   ship class, with the timber at the market price and at 0 (§2.3).
 * - `shipbuildingMoney`: household money posted while a shipbuilding tick step ran, by channel.
 * - `economy`: economy-wide measures to compare code changes (docs/plan/freight-per-km.md F2): trade
 *   matching's gate counts and struck deals, cargo departures by way (land, river, sea), money posted
 *   by account kind and channel, the merchants' grain runs, the spread of ln price across markets,
 *   population and household money.
 * - `portHullWaits`: per port burg, the last ended month of the saved hull-wait record
 *   (`portHullWaits.ts`, §9.2): trade cargo and town cargo that waited for a hull, slots and sea freight.
 * - `yardDays`: yard-days held for money (by owner; a finished surplus ship its market could not buy
 *   apart) and for materials (by owner and good, by market and good); `prices`: mean market price of
 *   the textile, iron and ship materials and the staple crops' price over value; `purses`: town
 *   households, town treasuries, States and markets (docs/plan/ship-value.md SV3).
 * - `materialRefusals`: merchant keels refused because a material does not reach the yard's market, by
 *   source, market and material (`:waiting` a keel that passed and waited for its first materials);
 *   `extraction`: the mines' and smelters' monthly gates by commodity, with a row for each iron mine
 *   and smelter; `metalTrade`: trade gates of Iron Ore, Iron Ingot and Nails (belowFlowBudget split by
 *   the side that left too little); `ironMarkets`: Iron Ingot, Nails and Tools in the markets with iron
 *   works and without (docs/plan/shipyard-nails-supply.md).
 * - `keels`: each merchant keel laid in the month with its cost and one more hull's year of freight by
 *   class (`shipViability.ts`, §9.2 4); the keels are laid whatever the estimate says.
 * The first line holds the classes and every port burg's berth capacity. Only observers are
 * attached; the simulation runs unchanged.
 * Usage: tsx scripts/auditShipEarnings.mts <archive.fmg> <output.jsonl> [months=36]
 * FMG_CONFLICT_AUTONOMY=peace overrides the saved conflict policy; harvest variability is 0 (FMG_HARVEST_VARIABILITY to change) and
 * caravan raids are off (FMG_CARAVAN_RAIDS=on to turn them on), as in the shipyard material measurements (docs/analytics/yard-price-20261207.md).
 * FMG_SHIPYARD_MATERIAL_REACH_CHECK=on|off overrides the material reach check of the map (default on).
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { getWorldContext } from "../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets, getMerchantTransportLedgers } from "../src/extensions/economy/context/trade";
import { setMoneyLedger } from "../src/extensions/economy/generators/accounts";
import { getHouseholdWealth } from "../src/extensions/economy/generators/burgMarketLedgers";
import { getMarketPriceLevel } from "../src/extensions/economy/generators/currencySufficiency";
import { Markets } from "../src/extensions/economy/generators/markets-generator";
import { MerchantYardMaterials } from "../src/extensions/economy/generators/merchantYardMaterials";
import { nominal } from "../src/extensions/economy/generators/moneyScale";
import { getPortHullWaitHistory, getPortHullWaitPortIds } from "../src/extensions/economy/generators/portHullWaits";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../src/extensions/economy/economyContext";
import {
  type MineMonthObservation,
  type SmelterMonthObservation,
  setExtractionObserver
} from "../src/extensions/economy/generators/extractionObserver";
import {
  type ShipViabilityEstimate,
  setKeelMaterialRefusalObserver,
  setShipViabilityObserver
} from "../src/extensions/economy/generators/shipViability";
import {
  setCargoDepartureObserver,
  setSeaFreightObserver,
  setTradeStageObserver
} from "../src/extensions/economy/generators/tradeStageObserver";
import { computePortCapacity } from "../src/extensions/shipbuilding/generators/portCapacity";
import { SHIP_CLASSES } from "../src/extensions/shipbuilding/generators/shipClasses";
import { getShipbuildingRuntimeState } from "../src/extensions/shipbuilding/shipbuildingContext";
import { setTickStepObserver } from "../src/generators/tickProfiler";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../src/simulation/adapters/node";
import { simEvents } from "../src/simulation/events";
import { setMarketSettings } from "../src/simulation/marketSettings";
import { SHIPBUILDING_MATERIAL_IDS } from "../src/types/shipbuildingMaterials";
import { applyConflictAutonomyFromEnv } from "./lib/conflictAutonomyFromEnv.mts";

const [input, output, length = "36"] = process.argv.slice(2);
const months = Number(length);
if (!input || !output || !Number.isSafeInteger(months) || months < 1)
  throw new Error("Usage: auditShipEarnings.mts <archive.fmg> <output.jsonl> [months=36]");
const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
// FMG_CARAVAN_RAIDS=on measures lost voyages and repairs (shipbuilding-viability.md §8.5 3).
const raids = process.env.FMG_CARAVAN_RAIDS === "on" ? "on" : "off";
// FMG_SHIPYARD_VIABILITY_CHECK=on lays merchant keels only when they pay back (shipbuilding-viability.md §9.7, V4).
const viabilityCheck = process.env.FMG_SHIPYARD_VIABILITY_CHECK === "on" ? "on" : "off";
// FMG_SHIPYARD_MATERIAL_REACH_CHECK=off lays keels whatever their materials (shipyard-nails-supply.md §3 option D);
// unset keeps the map's setting (default on).
const reachCheck = process.env.FMG_SHIPYARD_MATERIAL_REACH_CHECK;
// FMG_SHIPYARD_NAILS_FIRST=off lets the towns buy their nails before the yards (shipyard-nails-supply.md §12);
// unset keeps the map's setting (default on).
const nailsFirst = process.env.FMG_SHIPYARD_NAILS_FIRST;
// FMG_MINE_HAULAGE_FREIGHT=off cuts a mine's output by its accessibility instead of charging its carting
// (iron-supply.md §21); unset keeps the map's setting (default on).
const mineHaulage = process.env.FMG_MINE_HAULAGE_FREIGHT;
(host.simulation as any).worldSettings = {
  ...(host.simulation as any).worldSettings,
  "fmg-caravan-raids": raids,
  "fmg-shipyard-viability-check": viabilityCheck,
  ...(reachCheck === "on" || reachCheck === "off" ? { "fmg-shipyard-material-reach-check": reachCheck } : {}),
  ...(nailsFirst === "on" || nailsFirst === "off" ? { "fmg-shipyard-nails-first": nailsFirst } : {}),
  ...(mineHaulage === "on" || mineHaulage === "off" ? { "fmg-mine-haulage-freight": mineHaulage } : {})
};
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: Number(process.env.FMG_HARVEST_VARIABILITY ?? 0) });

const world = () => getWorldContext() as any;
const MERCHANT_CLASSES = SHIP_CLASSES.filter(shipClass => shipClass.role !== "warship");
const capacityOf = (classId: string) => SHIP_CLASSES.find(c => c.id === classId)?.cargoCapacitySlots ?? 0;

// --- Static: classes and berths -------------------------------------------------------------
const portBurgs = (world().pack.burgs ?? []).filter((burg: any) => burg?.i && !burg.removed && burg.port);
const berths = computePortCapacity(portBurgs.map((burg: any) => ({ burgId: burg.i })) as any);
writeFileSync(
  output,
  `${JSON.stringify({
    header: true,
    file: input,
    moneyScale: nominal(1),
    classes: MERCHANT_CLASSES.map(c => ({
      id: c.id,
      tier: c.tier,
      buildPoints: c.buildPointsRequired,
      cargoSlots: c.cargoCapacitySlots,
      materials: c.materials
    })),
    ports: portBurgs.map((burg: any) => ({
      burgId: burg.i,
      marketId: burg.market,
      population: round(burg.population ?? 0, 2),
      berths: berths.get(burg.i)
    }))
  })}\n`
);

// --- Sea freight in trade matching ----------------------------------------------------------
type FreightRow = { slots: number; freight: number; seaFreight: number };
let shortfall = new Map<string, FreightRow>();
let booked = new Map<string, FreightRow>();
const lotFreight = new Map<number, { seaPerSlot: number; port?: number }>();
const addFreight = (rows: Map<string, FreightRow>, key: string, slots: number, perSlot: number, seaPerSlot: number) => {
  const row = rows.get(key) ?? { slots: 0, freight: 0, seaFreight: 0 };
  row.slots += slots;
  row.freight += slots * perSlot;
  row.seaFreight += slots * seaPerSlot;
  rows.set(key, row);
};
setSeaFreightObserver(event => {
  const key = `${event.exporterId}|${event.importerId}|${event.goodId}|${event.portBurgId ?? ""}`;
  if (event.kind === "shortfall")
    addFreight(shortfall, key, event.cargoSlots, event.freightPerSlot, event.seaFreightPerSlot);
  else {
    addFreight(booked, key, event.cargoSlots, event.freightPerSlot, event.seaFreightPerSlot);
    if (event.lotId !== undefined)
      lotFreight.set(event.lotId, { seaPerSlot: event.seaFreightPerSlot, port: event.portBurgId });
  }
});

// --- Hulls ----------------------------------------------------------------------------------
type HullMonth = {
  days: Record<string, number>;
  voyages: number;
  ballastVoyages: number;
  usedSlots: number;
  capacitySlots: number;
  ownSeaFreight: number;
  charterSeaFreight: number;
  /** Cargo slots from lots booked before the run, whose freight is not known. */
  unknownSlots: number;
  lost: number;
  /** Reservations with no cargo departure (overseas expeditions). */
  otherReservations: number;
  /** Sea-leg freight by the port burg the cargo's sea leg left from. */
  fromPorts: Record<number, number>;
};
const newHullMonth = (): HullMonth => ({
  days: {},
  voyages: 0,
  ballastVoyages: 0,
  usedSlots: 0,
  capacitySlots: 0,
  ownSeaFreight: 0,
  charterSeaFreight: 0,
  unknownSlots: 0,
  lost: 0,
  otherReservations: 0,
  fromPorts: {}
});
let hullMonths = new Map<number, HullMonth>();
const hullMonth = (hullId: number) => {
  let row = hullMonths.get(hullId);
  if (!row) hullMonths.set(hullId, (row = newHullMonth()));
  return row;
};
const ownerOf = new Map<number, number>();
const indexOwners = () => {
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) ownerOf.set(asset.shipHullId, ledger.marketId);
};
type WayRow = { departures: number; slots: number; value: number };
let departuresByWay = new Map<string, WayRow>();
const wayOf = (segments: readonly { type: string }[] | undefined) => {
  const types = new Set((segments ?? []).map(segment => (segment.type === "water" ? "sea" : segment.type)));
  return types.has("sea") ? "sea" : types.has("river") ? "river" : "land";
};
setCargoDepartureObserver(event => {
  const caravan = event as any;
  const way = wayOf(caravan.routeSegments);
  const row = departuresByWay.get(way) ?? { departures: 0, slots: 0, value: 0 };
  row.departures++;
  for (const item of caravan.payload ?? []) {
    row.slots += (item.units ?? 0) * (item.cargoSlotsPerUnit ?? 0);
    row.value += item.value ?? 0;
  }
  departuresByWay.set(way, row);
  const water = (caravan.transportAllocations ?? []).filter((a: any) => a.mode === "water" && a.shipHullIds?.length);
  if (!water.length) return;
  indexOwners();
  const dispatcher = caravan.transportDispatcherMarketId;
  let sea = 0;
  let unknown = 0;
  const seaByPort = new Map<number, number>();
  for (const item of caravan.payload ?? []) {
    const slots = (item.units ?? 0) * (item.cargoSlotsPerUnit ?? 0);
    const lot = item.stagingLotId === undefined ? undefined : lotFreight.get(item.stagingLotId);
    if (!lot) {
      unknown += slots;
      continue;
    }
    sea += slots * lot.seaPerSlot;
    const port = lot.port ?? -1;
    seaByPort.set(port, (seaByPort.get(port) ?? 0) + slots * lot.seaPerSlot);
  }
  const used = water.reduce((sum: number, a: any) => sum + (a.usedSlots ?? 0), 0);
  for (const allocation of water)
    for (const hullId of allocation.shipHullIds) {
      pendingReservations.delete(hullId);
      const row = hullMonth(hullId);
      const share = used > 0 ? (allocation.usedSlots ?? 0) / used / allocation.shipHullIds.length : 0;
      row.voyages++;
      row.usedSlots += (allocation.usedSlots ?? 0) / allocation.shipHullIds.length;
      row.capacitySlots += allocation.capacitySlots ?? capacityOf(allocation.transportId);
      if (ownerOf.get(hullId) === dispatcher) row.ownSeaFreight += sea * share;
      else row.charterSeaFreight += sea * share;
      row.unknownSlots += unknown * share;
      for (const [port, freight] of seaByPort) row.fromPorts[port] = (row.fromPorts[port] ?? 0) + freight * share;
    }
});
// A cargo caravan reserves its hulls and then departs; a reservation no departure follows the same
// day is an overseas expedition's.
const pendingReservations = new Set<number>();
simEvents.addEventListener("fmg:shipbuilding-merchant-hull-reservation-request", event => {
  for (const id of (event as CustomEvent<any>).detail.hullIds) pendingReservations.add(id);
});
simEvents.addEventListener("fmg:shipbuilding-merchant-hull-release-request", event => {
  const detail = (event as CustomEvent<any>).detail;
  if (detail.outcome === "lost") for (const id of detail.hullIds) hullMonth(id).lost++;
});

const inBallast = new Set<number>();
const sampleDay = () => {
  for (const id of pendingReservations) hullMonth(id).otherReservations++;
  pendingReservations.clear();
  const runtime = getShipbuildingRuntimeState();
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) {
      ownerOf.set(asset.shipHullId, ledger.marketId);
      const status = runtime.hulls[asset.shipHullId]?.status;
      const state =
        status === "maintenance" || asset.state === "maintenance"
          ? "repair"
          : asset.ballast
            ? "ballast"
            : asset.state === "inTransit"
              ? "cargo"
              : asset.state === "reserved"
                ? "reserved"
                : "free";
      const row = hullMonth(asset.shipHullId);
      row.days[state] = (row.days[state] ?? 0) + 1;
      if (asset.ballast && !inBallast.has(asset.shipHullId)) row.ballastVoyages++;
      if (asset.ballast) inBallast.add(asset.shipHullId);
      else inBallast.delete(asset.shipHullId);
    }
};

// --- Household money in the shipbuilding step -----------------------------------------------
const stack: string[] = [];
setTickStepObserver({
  enter: label => stack.push(label),
  exit: () => stack.pop()
});
let shipbuildingMoney = new Map<string, number>();
let moneyChannels = new Map<string, number>();
setMoneyLedger({
  post(kind, channel, delta) {
    if (delta) moneyChannels.set(`${kind}|${channel}`, (moneyChannels.get(`${kind}|${channel}`) ?? 0) + delta);
    if (!delta || !stack.some(label => /ship/i.test(label))) return;
    const key = `${stack.findLast(label => /ship/i.test(label))}|${kind}|${channel}`;
    shipbuildingMoney.set(key, (shipbuildingMoney.get(key) ?? 0) + delta);
  }
});

// --- Yards held back, prices and purses (docs/plan/ship-value.md SV3) -----------------------
type YardDays = {
  /** Yard-days a queue waited for money, by owner; `surplusBuild` is a surplus ship's materials. */
  funds: Record<string, number>;
  /** Surplus-ship yard-days a finished ship waited for its market to buy it (unpaid-payments.md §3.5). */
  unsold: number;
  /** Yard-days waiting for materials, by `owner:good` and by `market:good`. */
  materials: Record<string, number>;
  materialsByMarket: Record<string, number>;
};
const newYardDays = (): YardDays => ({ funds: {}, unsold: 0, materials: {}, materialsByMarket: {} });
let yardDays = newYardDays();
const bump = (record: Record<string, number>, key: string) => {
  record[key] = (record[key] ?? 0) + 1;
};
const sampleYards = () => {
  const runtime = getShipbuildingRuntimeState() as any;
  const burgs = world().pack.burgs ?? [];
  const visit = (burgId: string, entry: any, surplus: boolean) => {
    if (!entry?.blockedReason) return;
    const owner = surplus ? "shipyard" : entry.owner;
    if (entry.blockedReason === "insufficientFunds") {
      const required = SHIP_CLASSES.find(c => c.id === entry.shipClassId)?.buildPointsRequired ?? Infinity;
      if (surplus && entry.progress >= required - 1e-6) yardDays.unsold++;
      else bump(yardDays.funds, surplus ? "surplusBuild" : owner);
      return;
    }
    const market = burgs[Number(burgId)]?.market;
    const missing = Object.keys(entry.missingMaterials ?? {});
    if (!missing.length) bump(yardDays.materials, `${owner}:${entry.blockedReason}`);
    for (const name of missing) {
      bump(yardDays.materials, `${owner}:${name}`);
      bump(yardDays.materialsByMarket, `${market}:${name}`);
    }
  };
  for (const [burgId, entry] of Object.entries(runtime.queues ?? {})) visit(burgId, entry, false);
  for (const [burgId, entry] of Object.entries(runtime.surplusQueues ?? {})) visit(burgId, entry, true);
};
const WATCHED_PRICES = ["Linen", "Hemp", "Flax", "Cloth", "Nails", "Sails", "Ropes", "Tar", "Wood"];
/** Mean market price by good (markets holding a price), and the staple crops' mean price over value. */
const goodPrices = () => {
  const markets = getMarkets().filter(Boolean);
  const out: Record<string, { mean: number; markets: number; value: number }> = {};
  const meanPrice = (goodId: number) => {
    const prices = markets
      .map(market => market.goods[goodId]?.price)
      .filter((price): price is number => typeof price === "number" && price > 0);
    return { mean: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0, markets: prices.length };
  };
  const ratios: number[] = [];
  for (const good of getGoods()) {
    if (WATCHED_PRICES.includes(good.name)) {
      const { mean, markets: count } = meanPrice(good.i);
      out[good.name] = { mean: round(mean), markets: count, value: good.value };
    }
    if (good.tags?.includes("stapleCrop") && good.value > 0) {
      const { mean, markets: count } = meanPrice(good.i);
      if (count) ratios.push(mean / good.value);
    }
  }
  const staple = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0;
  return { goods: out, stapleCropPriceOverValue: round(staple, 4) };
};
const purses = () => {
  const burgs = (world().pack.burgs ?? []).filter((burg: any) => burg?.i && !burg.removed);
  const total = (values: number[]) => round(values.reduce((a, b) => a + b, 0), 1);
  return {
    households: total(burgs.map((burg: any) => getHouseholdWealth(burg.i))),
    towns: total(burgs.map((burg: any) => burg.treasury ?? 0)),
    states: total(
      (world().pack.states ?? []).filter((state: any) => state?.i && !state.removed).map((state: any) => state.treasury ?? 0)
    ),
    markets: total(getMarkets().map(market => market.marketTreasury?.balance ?? 0))
  };
};

// --- Trade matching and the merchants' grain runs -------------------------------------------
let stages = new Map<string, number>();
let deals = { count: 0, units: 0, value: 0, km: 0, days: 0 };
setTradeStageObserver(event => {
  stages.set(event.stage, (stages.get(event.stage) ?? 0) + 1);
  const metal = goodNames.get(event.goodId);
  if (metal && METAL_TRADE_GOODS.has(metal)) {
    let stage: string = event.stage;
    if (event.stage === "belowFlowBudget" && event.flowBudgetUnits) {
      const { available, needed, exportBudget } = event.flowBudgetUnits;
      stage += Math.min(available, exportBudget ?? available) < 0.1 ? "/exporter" : needed < 0.1 ? "/importer" : "/lot";
    }
    bump(metalTrade, `${metal}:${stage}`);
    if (event.stage === "deal") metalTrade[`${metal}:dealUnits`] = round((metalTrade[`${metal}:dealUnits`] ?? 0) + (event.units ?? 0));
  }
  if (event.stage !== "deal") return;
  deals.count++;
  deals.units += event.units ?? 0;
  deals.value += event.value ?? 0;
  deals.km += event.distanceKm ?? 0;
  deals.days += event.durationDays ?? 0;
});

// --- Keels refused for their materials; mines, smelters and the iron trade (shipyard-nails-supply.md) ---
let materialRefusals: Record<string, number> = {};
setKeelMaterialRefusalObserver(refusal =>
  bump(
    materialRefusals,
    `${refusal.source}:${refusal.marketId}:${refusal.unreachable.join("+")}${refusal.reachOnly ? ":waiting" : ""}`
  )
);
type ExtractionTotals = { works: number; gates: Record<string, number>; units: number };
const newExtraction = () => ({
  mines: {} as Record<string, ExtractionTotals>,
  smelters: {} as Record<string, ExtractionTotals>,
  stoppedMines: {} as Record<string, number>,
  stoppedSmelters: {} as Record<string, number>,
  ironMines: [] as Record<string, unknown>[],
  ironSmelters: [] as Record<string, unknown>[]
});
let extraction = newExtraction();
const addTotals = (table: Record<string, ExtractionTotals>, commodity: string, gate: string, units: number) => {
  const row = (table[commodity] ??= { works: 0, gates: {}, units: 0 });
  row.works++;
  bump(row.gates, gate);
  row.units = round(row.units + units);
};
const isIron = (commodity: string) => commodity === "iron";
setExtractionObserver({
  mine: (observation: MineMonthObservation) => {
    if (observation.stoppedBy) bump(extraction.stoppedMines, observation.stoppedBy);
    for (const entry of observation.yields)
      addTotals(extraction.mines, entry.commodity, entry.gate, entry.suppliedUnits ?? 0);
    const iron = observation.yields.find(entry => isIron(entry.commodity));
    if (!iron && !observation.stoppedBy) return;
    if (!iron && observation.stoppedBy) {
      const deposit = getMineralDeposits().find(candidate => candidate.i === observation.depositId);
      if (!deposit?.commodities.includes("iron")) return;
    }
    extraction.ironMines.push({
      mine: observation.mineId,
      market: observation.marketId,
      stoppedBy: observation.stoppedBy ?? null,
      workers: observation.workers === undefined ? null : round(observation.workers, 1),
      required: observation.requiredWorkers === undefined ? null : round(observation.requiredWorkers, 1),
      factor: observation.extractionFactor === undefined ? null : round(observation.extractionFactor),
      factors: observation.factors
        ? Object.fromEntries(Object.entries(observation.factors).map(([key, value]) => [key, round(value)]))
        : null,
      haulageKm: observation.haulageKm === undefined ? null : round(observation.haulageKm, 1),
      gate: iron?.gate ?? null,
      priceRatio: iron?.priceRatio === undefined ? null : round(iron.priceRatio),
      supplied: round(iron?.suppliedUnits ?? 0)
    });
  },
  smelter: (observation: SmelterMonthObservation) => {
    if (observation.stoppedBy) bump(extraction.stoppedSmelters, observation.stoppedBy);
    for (const entry of observation.ores)
      addTotals(extraction.smelters, entry.commodity, entry.gate, entry.ingotsDelivered ?? 0);
    const iron = observation.ores.find(entry => isIron(entry.commodity));
    if (!iron) return;
    extraction.ironSmelters.push({
      smelter: observation.smelterId,
      market: observation.marketId,
      capacity: round(observation.monthlyCapacityTons ?? 0),
      gate: iron.gate,
      oreStock: round(iron.oreStock ?? 0),
      charcoalStock: round(iron.charcoalStock ?? 0),
      charcoalBound: round(iron.charcoalBoundTons ?? 0),
      ore: round(iron.oreConsumed ?? 0),
      ingots: round(iron.ingotsDelivered ?? 0),
      held: Boolean(iron.held)
    });
  }
});
/** Trade gates of the iron goods by good, stage and, for belowFlowBudget, the side that left too little. */
const METAL_TRADE_GOODS = new Set(["Iron Ore", "Iron Ingot", "Nails"]);
let metalTrade: Record<string, number> = {};
const goodNameById = () => new Map(getGoods().map(good => [good.i, good.name]));
let goodNames = goodNameById();

let grainRuns = { runs: 0, loaded: 0, delivered: 0, cost: 0, value: 0 };
const MP = Object.getPrototypeOf(Markets) as any;
const settleGrain = MP.settleGrainArbitrage;
MP.settleGrainArbitrage = function (...args: unknown[]) {
  const flows = settleGrain.apply(this, args);
  for (const flow of flows ?? []) {
    grainRuns.runs++;
    grainRuns.loaded += flow.loaded;
    grainRuns.delivered += flow.delivered;
    grainRuns.cost += flow.loaded * flow.costPerUnit;
    grainRuns.value += flow.loaded * flow.exporterPrice;
  }
  return flows;
};

/** Standard deviation of ln price across markets holding the good, by good. */
const priceSpread = () => {
  const markets = getMarkets().filter(Boolean);
  const out: { all: number[]; crops: number[] } = { all: [], crops: [] };
  for (const good of getGoods()) {
    const logs = markets
      .map(market => market.goods[good.i]?.price)
      .filter((price): price is number => typeof price === "number" && price > 0)
      .map(price => Math.log(price));
    if (logs.length < 5) continue;
    const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
    const sd = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / logs.length);
    out.all.push(sd);
    if (good.tags?.includes("stapleCrop")) out.crops.push(sd);
  }
  const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  return { goods: out.all.length, meanSd: mean(out.all), cropMeanSd: mean(out.crops) };
};

const economySnapshot = () => {
  const pack = world().pack;
  const burgs = (pack.burgs ?? []).filter((burg: any) => burg?.i && !burg.removed);
  let rural = 0;
  for (const value of pack.cells.pop ?? []) rural += value;
  const urban = burgs.reduce((sum: number, burg: any) => sum + (burg.population ?? 0), 0);
  const spread = priceSpread();
  return {
    population: round(urban + rural, 1),
    urbanPopulation: round(urban, 1),
    stages: Object.fromEntries(stages),
    deals: { ...deals, units: round(deals.units, 1), value: round(deals.value, 1), km: round(deals.km), days: round(deals.days) },
    departures: Object.fromEntries(
      [...departuresByWay].map(([way, row]) => [way, { ...row, slots: round(row.slots, 1), value: round(row.value, 1) }])
    ),
    grainRuns: Object.fromEntries(Object.entries(grainRuns).map(([key, value]) => [key, round(value, 2)])),
    priceSpread: { goods: spread.goods, meanSd: round(spread.meanSd ?? 0, 4), cropMeanSd: round(spread.cropMeanSd ?? 0, 4) },
    money: Object.fromEntries([...moneyChannels].map(([key, value]) => [key, round(value, 2)]))
  };
};

// --- Monthly snapshot -----------------------------------------------------------------------
const goodsByName = () => new Map(getGoods().map(good => [good.name, good]));
const snapshot = () => {
  const burgs = world().pack.burgs ?? [];
  const ports = new Map<number, { own: number; other: number; ownSlots: number; otherSlots: number; idle: number }>();
  const hulls: Record<string, unknown>[] = [];
  for (const ledger of getMerchantTransportLedgers())
    for (const asset of ledger.waterAssets ?? []) {
      const row = hullMonths.get(asset.shipHullId) ?? newHullMonth();
      hulls.push({
        id: asset.shipHullId,
        cls: asset.shipClassId,
        owner: ledger.marketId,
        home: asset.homeBurgId,
        berth: asset.berthBurgId,
        idleDays: asset.idleDays,
        ...row,
        usedSlots: round(row.usedSlots, 2),
        ownSeaFreight: round(row.ownSeaFreight),
        charterSeaFreight: round(row.charterSeaFreight),
        unknownSlots: round(row.unknownSlots, 2),
        fromPorts: Object.fromEntries(Object.entries(row.fromPorts).map(([port, freight]) => [port, round(freight)]))
      });
      if (asset.state !== "available" || asset.ballast || asset.berthBurgId === undefined) continue;
      const port = ports.get(asset.berthBurgId) ?? { own: 0, other: 0, ownSlots: 0, otherSlots: 0, idle: 0 };
      const own = burgs[asset.berthBurgId]?.market === ledger.marketId;
      port[own ? "own" : "other"]++;
      port[own ? "ownSlots" : "otherSlots"] += capacityOf(asset.shipClassId);
      port.idle += asset.idleDays ?? 0;
      ports.set(asset.berthBurgId, port);
    }
  const freightRows = (rows: Map<string, FreightRow>) =>
    [...rows].map(([key, row]) => {
      const [exporter, importer, good, port] = key.split("|");
      return {
        exporter: Number(exporter),
        importer: Number(importer),
        good: Number(good),
        port: port === "" ? null : Number(port),
        slots: round(row.slots, 2),
        freight: round(row.freight),
        seaFreight: round(row.seaFreight)
      };
    });
  const byName = goodsByName();
  const yardCost = MerchantYardMaterials.getMarketIds().flatMap(marketId => {
    const market = getMarkets().find(entry => entry.i === marketId);
    if (!market) return [];
    const prices: Record<string, number> = {};
    for (const name of SHIPBUILDING_MATERIAL_IDS) {
      const good = byName.get(name);
      if (good) prices[name] = round(Markets.quoteMarket(market, good.i).buyPrice);
    }
    const hullCost = (shipClass: (typeof MERCHANT_CLASSES)[number], withWood: boolean) =>
      Object.entries(shipClass.materials).reduce(
        (sum, [name, amount]) => sum + (name === "Wood" && !withWood ? 0 : amount * (prices[name] ?? 0)),
        0
      );
    return [
      {
        market: marketId,
        prices,
        cost: Object.fromEntries(
          MERCHANT_CLASSES.map(c => [
            c.id,
            { wood: round(hullCost(c, true)), noWood: round(hullCost(c, false)) }
          ])
        )
      }
    ];
  });
  return {
    hulls,
    shortfall: freightRows(shortfall),
    booked: freightRows(booked),
    ports: [...ports].map(([burgId, port]) => ({ burgId, ...port })),
    markets: getMarkets()
      .filter(Boolean)
      .map(market => ({ market: market.i, priceLevel: round(getMarketPriceLevel(market), 4) })),
    moneyScale: nominal(1),
    yardCost,
    yardDays,
    prices: goodPrices(),
    purses: purses(),
    materialRefusals,
    extraction,
    metalTrade,
    ironMarkets: ironMarkets(),
    shipbuildingMoney: Object.fromEntries([...shipbuildingMoney].map(([key, value]) => [key, round(value, 2)])),
    economy: economySnapshot(),
    portHullWaits: getPortHullWaitPortIds().flatMap(burgId => {
      const last = getPortHullWaitHistory(burgId, 1)[0];
      if (!last || last.tradeSlots + last.townSlots <= 0) return [];
      return [
        {
          burgId,
          monthKey: last.monthKey,
          tradeSlots: round(last.tradeSlots, 2),
          tradeSeaFreight: round(last.tradeSeaFreight),
          townSlots: round(last.townSlots, 2),
          townSeaFreight: round(last.townSeaFreight),
          townFirstSlots: round(last.townFirstSlots, 2),
          townFirstSeaFreight: round(last.townFirstSeaFreight)
        }
      ];
    })
  };
};

/**
 * Iron Ingot and Nails in the markets with an iron mine or smelter at work and in those without:
 * markets, stock, mean price over value (shipyard-nails-supply.md §5).
 */
const ironMarkets = () => {
  const ironDeposits = new Set(
    getMineralDeposits()
      .filter(deposit => deposit.commodities.includes("iron"))
      .map(deposit => deposit.i)
  );
  const works = new Set(
    [...getMineOperations(), ...getSmelterOperations()]
      .filter(work => work.active && ironDeposits.has(work.depositId))
      .map(work => work.marketId)
  );
  const byName = goodsByName();
  const out: Record<string, Record<string, { markets: number; stock: number; priceOverValue: number; empty: number }>> = {};
  for (const name of ["Iron Ingot", "Nails", "Tools"]) {
    const good = byName.get(name);
    if (!good) continue;
    for (const side of ["iron", "noIron"] as const) {
      const markets = getMarkets().filter(market => market && works.has(market.i) === (side === "iron"));
      const rows = markets.map(market => market.goods[good.i]).filter(Boolean);
      const priced = rows.filter(row => row.price > 0);
      (out[name] ??= {})[side] = {
        markets: markets.length,
        stock: round(rows.reduce((sum, row) => sum + row.stock, 0), 2),
        priceOverValue: priced.length
          ? round(priced.reduce((sum, row) => sum + row.price, 0) / priced.length / (good.value || 1))
          : 0,
        empty: markets.filter(market => !((market.goods[good.i]?.stock ?? 0) > 0.05)).length
      };
    }
  }
  return out;
};

let keels: Record<string, unknown>[] = [];
const roundStats = (stats: ShipViabilityEstimate["classes"][number]["annual"]["trade"]) => ({
  mean: round(stats.mean),
  median: round(stats.median),
  p25: round(stats.p25)
});
setShipViabilityObserver(estimate => {
  keels.push({
    ...estimate,
    classes: estimate.classes.map(entry => ({
      id: entry.id,
      cargoSlots: entry.cargoSlots,
      cost: round(entry.cost, 2),
      trade: roundStats(entry.annual.trade),
      withTown: roundStats(entry.annual.withTown),
      withTownFirst: roundStats(entry.annual.withTownFirst)
    })),
    day: [sim.currentYear, sim.currentMonth, sim.currentDay]
  });
});

const sim = host.simulation as any;
for (let month = 1; month <= months; month++) {
  const startMonth = sim.currentMonth;
  let days = 0;
  do {
    await advanceWorld(host, { days: 1 });
    sampleDay();
    sampleYards();
    days++;
  } while (sim.currentMonth === startMonth && days < 40);
  appendFileSync(
    output,
    `${JSON.stringify({ month, date: [sim.currentYear, sim.currentMonth, sim.currentDay], days, ...snapshot(), keels })}\n`
  );
  keels = [];
  yardDays = newYardDays();
  console.error(`[ship-earnings] month ${month} (${days} days)`);
  shortfall = new Map();
  booked = new Map();
  hullMonths = new Map();
  shipbuildingMoney = new Map();
  moneyChannels = new Map();
  stages = new Map();
  materialRefusals = {};
  extraction = newExtraction();
  metalTrade = {};
  goodNames = goodNameById();
  deals = { count: 0, units: 0, value: 0, km: 0, days: 0 };
  grainRuns = { runs: 0, loaded: 0, delivered: 0, cost: 0, value: 0 };
  departuresByWay = new Map();
}
setSeaFreightObserver(null);
setShipViabilityObserver(null);
setCargoDepartureObserver(null);
setTradeStageObserver(null);
setTickStepObserver(null);
setExtractionObserver(null);
setKeelMaterialRefusalObserver(null);
setMoneyLedger(null);
process.exit(0);
