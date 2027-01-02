import {
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getMineralDeposits,
  getOrCreateCumulativeMarketIntake,
  getOrCreateFaunaStockTable,
  getOrCreateLivestockFeedTable,
  getOrCreateMarketGoodProductionTotals,
  getSaltShipments,
  getSaltworks,
  getWorldContext,
  setSaltShipments,
  setSaltworks,
  setStateSaltLedgers
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getPerPersonNeeds } from "@/simulation/regionalNeeds";
import { postMarketCash } from "./accounts";
import { type Good, isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import { type CellLivestockSodium, getCellLivestockSodium, settleLivestockSaltDeficit } from "./livestockSodium";
import { readClaim, writeClaim } from "./marketClaims";
import { observeMarketGoodMoney } from "./marketGoodMoney";
import type { Market } from "./marketTypes";
import { getOpenAccountCommitments } from "./merchantTradeCapital";
import { settlePayables } from "./payables";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import {
  buyHouseholdSalt,
  getSaltRoute,
  getSaltValuePrice,
  paySaltWholesale,
  priceSalt,
  recordSaltLanding,
  SALT_LIVESTOCK_CREDIT_MONTHS,
  saltCreditRoom,
  saltFreightPerBag,
  saltInvoice,
  saltMarketCash,
  saltPayable,
  saltRetailPrice
} from "./saltFinance";
import type { SaltShipment, Saltworks, StateSaltLedger } from "./saltLogisticsTypes";
import { getSaltworksOperator } from "./saltOwnership";
import { settleSaltResistance, updateSaltPolicies } from "./saltPolicy";
import { createSaltProductionBudget } from "./saltProduction";
import { postStock, setStock } from "./stockMoves";
import { recordTownHaulage } from "./townHaulageLedger";

/** The normalized physical quantity represented by Salt's `bag` Good unit. */
export const SALT_KILOGRAMS_PER_BAG = 60;
/** Ordinary household cooking and dietary use: 3.6 kg/person/year (10 g/day planning baseline). */
export const getHouseholdSaltKgPerPersonYear = (): number => getPerPersonNeeds().householdSalt.amount;
/**
 * Customary salt given a head a year on top of the grass (ancient estimates: cattle 20–30 kg), not the body's need,
 * which is far less (livestockSodium.ts, docs/plan/livestock-salt-shortage.md §3.1). Sheep and goats take a value from
 * the body's range instead of the ancient 4.5 kg (§7 の2, decided after S0).
 */
export const SALT_LIVESTOCK_ANNUAL_KG: Readonly<Record<string, number>> = {
  Cattle: 20,
  Sheep: 1.4,
  Goats: 1.4,
  // Uncalibrated forage-intake scaling from the cattle assumption; fauna cohorts are real heads.
  Horses: (20 * 3500) / 3000,
  Camels: (20 * 6000) / 3000
};
/**
 * The customary supplement counts nothing for the grass: the keepers' salt is given on top of it. The salt the grass
 * and salt licks give against the body's need is livestockSodium.ts (docs/plan/livestock-salt-shortage.md §5.1).
 */
export const SALT_LIVESTOCK_NATURAL_SHARE = 0;
/**
 * Share of the customary salt supplement (SALT_LIVESTOCK_ANNUAL_KG, ancient estimates of salt given on top of the
 * grass, not the body's need) that farmers bought; the rest went ungiven by custom.
 * With 3.6 kg a person for households it puts bought salt near the 18 livres (8.8 kg) a head that
 * Necker found in the cheap-salt pays rédimés (docs/plan/salt-supply-calibration.md §3.10).
 */
export const SALT_LIVESTOCK_PURCHASED_SHARE = 0.4;
/**
 * Share of a Market's rural household wallet a month's livestock salt may take, across all states, as for bought Fodder
 * (docs/plan/livestock-salt-cash-share.md). Uncapped, salt took the whole purse before the towns saw any of it.
 */
export const SALT_LIVESTOCK_CASH_SHARE = 0.05;

function livestockSalt(cellId: number): { total: number; natural: number; purchase: number } {
  const stocks = getOrCreateFaunaStockTable();
  let total = 0;
  for (const [name, annualKg] of Object.entries(SALT_LIVESTOCK_ANNUAL_KG)) {
    const herd = stocks?.[`${cellId}:${name}`];
    if (herd)
      total +=
        ((Math.max(0, herd.young) * 0.5 + Math.max(0, herd.breeding) + Math.max(0, herd.old)) * annualKg) /
        12 /
        SALT_KILOGRAMS_PER_BAG;
  }
  return {
    total,
    natural: total * SALT_LIVESTOCK_NATURAL_SHARE,
    purchase: total * (1 - SALT_LIVESTOCK_NATURAL_SHARE) * SALT_LIVESTOCK_PURCHASED_SHARE
  };
}

/**
 * Each herd cell's salt deficit for the month, species by species (docs/plan/livestock-salt-shortage.md §5.4). The salt
 * bought is the cell's order (`livestockSalt().purchase`) times the share of its market's and state's order supplied.
 * The keepers give it first where the grass and salt licks fall short of the body's need, the working horses and the
 * cows in milk, in proportion to the shortfall; what is left goes to all by their order. Shared by order alone, the
 * cows took twice their need while the horses went short.
 */
function settleHerdSaltBalance(
  bodySaltByCell: ReadonlyMap<number, CellLivestockSodium>,
  suppliedShare: ReadonlyMap<string, number>
): void {
  const table = getOrCreateLivestockFeedTable();
  if (!table) return;
  const { pack } = getWorldContext();
  const marketColumn = getMarketCellColumn();
  const herds = getOrCreateFaunaStockTable();
  for (const [cellId, body] of bodySaltByCell) {
    const row = table[cellId];
    if (!row) continue;
    const share = suppliedShare.get(`${marketColumn[cellId]}:${pack.cells.state[cellId]}`) ?? 0;
    const species = Object.entries(body.bySpecies).map(([name, balance]) => {
      const herd = herds?.[`${cellId}:${name}`];
      const heads = herd ? Math.max(0, herd.young) * 0.5 + Math.max(0, herd.breeding) + Math.max(0, herd.old) : 0;
      // The species' own order, as livestockSalt() buys it.
      const orderKg =
        (heads *
          (SALT_LIVESTOCK_ANNUAL_KG[name] ?? 0) *
          (1 - SALT_LIVESTOCK_NATURAL_SHARE) *
          SALT_LIVESTOCK_PURCHASED_SHARE) /
        12;
      return { name, balance, orderKg, shortKg: Math.max(0, balance.needKg - balance.grassKg - balance.lickKg) };
    });
    const boughtKg = species.reduce((sum, entry) => sum + entry.orderKg, 0) * share;
    const shortKg = species.reduce((sum, entry) => sum + entry.shortKg, 0);
    const toShort = Math.min(boughtKg, shortKg);
    const left = boughtKg - toShort;
    const orderKg = species.reduce((sum, entry) => sum + entry.orderKg, 0);
    for (const entry of species) {
      const given =
        (shortKg > 0 ? (toShort * entry.shortKg) / shortKg : 0) + (orderKg > 0 ? (left * entry.orderKg) / orderKg : 0);
      const dead = settleLivestockSaltDeficit(
        row,
        entry.name,
        entry.balance.needKg,
        entry.balance.grassKg + entry.balance.lickKg + given
      );
      // Animals dead of the want of salt give neither meat nor hide (§5.4 の7).
      const herd = herds?.[`${cellId}:${entry.name}`];
      if (herd && dead > 0) {
        herd.young *= 1 - dead;
        herd.breeding *= 1 - dead;
        herd.old *= 1 - dead;
      }
    }
  }
}

/** The state most of each market's land people belong to, among living states; absent where none live there. */
function getMarketHostStates(): Map<number, number> {
  const { pack } = getWorldContext();
  const column = getMarketCellColumn();
  const people = new Map<number, Map<number, number>>();
  for (const id of pack.cells.i) {
    const state = pack.cells.state[id];
    if (pack.cells.h[id] < 20 || !state || !pack.states[state]?.i || pack.states[state].removed) continue;
    const byState = people.get(column[id]) ?? new Map<number, number>();
    byState.set(state, (byState.get(state) ?? 0) + (pack.cells.pop[id] ?? 0));
    people.set(column[id], byState);
  }
  const hosts = new Map<number, number>();
  for (const [market, byState] of people) {
    let best = 0;
    let most = -1;
    for (const [state, count] of byState)
      if (count > most || (count === most && state < best)) [best, most] = [state, count];
    if (best) hosts.set(market, best);
  }
  return hosts;
}

function statePopulation(stateId: number): number {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1);
  return (
    Array.from(world.pack.cells.i).reduce(
      (sum, id) =>
        sum +
        (world.pack.cells.h[id] >= 20 && world.pack.cells.state[id] === stateId ? world.pack.cells.pop[id] * rate : 0),
      0
    ) +
    world.pack.burgs.reduce(
      (sum, burg) =>
        sum +
        (burg?.i && !burg.removed && (burg.state ?? 0) === stateId
          ? (burg.population ?? 0) * rate * Math.max(1, world.urbanization ?? 1)
          : 0),
      0
    )
  );
}

/** Rural households first pay down the livestock salt they owe, from the month's allowance. */
function repayRuralSaltReceivable(market: Market, allowance: number): number {
  return settlePayables(market, { phase: "ruralSaltReceivable", allowance });
}

const SALTWORK_ANNUAL_CAPACITY_BAGS = 900;
const SALTWORK_OPERATING_RESERVE = 1.15;
/**
 * Months of their need the markets keep in salt (setting `saltReserveMonths`): the summer's salt from
 * the pans has to carry the winter (docs/plan/salt-season-trade.md §3.2).
 */
function saltReserveMonths(): number {
  return getMarketSettings().saltReserveMonths;
}
const PRODUCTION_CYCLE_DAYS = 30;

type MarketDemand = {
  market: Market;
  population: number;
  provisionBags: number;
  householdBags: number;
  livestockBags: number;
  processingBags: number;
};

function getSaltGood() {
  return getGoods().find(good => good.name === "Salt" && isGoodEnabled(good));
}

/** Read-only demand boundary audit. Unserved residents are not silently assigned free state salt. */
export function auditSaltPopulationCoverage() {
  const world = getWorldContext();
  const markets = new Set(getMarkets().map(market => market.i));
  const states = new Set((world.pack.states ?? []).filter(state => state?.i && !state.removed).map(state => state.i));
  const column = getMarketCellColumn();
  const rate = Math.max(1, world.populationRate ?? 1);
  const urbanization = Math.max(1, world.urbanization ?? 1);
  const result = { coveredPeople: 0, neutralPeople: 0, inactiveStatePeople: 0, unmarketedPeople: 0 };
  const add = (people: number, state: number, market: number) => {
    if (!state) result.neutralPeople += people;
    else if (!states.has(state)) result.inactiveStatePeople += people;
    else if (!markets.has(market)) result.unmarketedPeople += people;
    else result.coveredPeople += people;
  };
  for (const id of world.pack.cells.i) {
    if (world.pack.cells.h[id] >= 20) add(world.pack.cells.pop[id] * rate, world.pack.cells.state[id], column[id]);
  }
  for (const burg of world.pack.burgs) {
    if (burg?.i && !burg.removed) add((burg.population ?? 0) * rate * urbanization, burg.state ?? 0, burg.market ?? 0);
  }
  return result;
}

function getMarketPopulation(marketId: number): number {
  const world = getWorldContext();
  const column = getMarketCellColumn();
  const rate = Math.max(1, world.populationRate ?? 1);
  return (
    Array.from(world.pack.cells.i).reduce(
      (sum, id) =>
        sum + (world.pack.cells.h[id] >= 20 && column[id] === marketId ? world.pack.cells.pop[id] * rate : 0),
      0
    ) +
    world.pack.burgs.reduce(
      (sum, burg) =>
        sum +
        (burg?.i && !burg.removed && burg.market === marketId
          ? (burg.population ?? 0) * rate * Math.max(1, world.urbanization ?? 1)
          : 0),
      0
    )
  );
}

function stateMarketDemands(stateId: number): MarketDemand[] {
  const world = getWorldContext();
  const markets = getMarkets();
  const byId = new Map(markets.map(market => [market.i, market]));
  const populationByMarket = new Map<number, number>();
  const marketColumn = getMarketCellColumn();
  const populationRate = Math.max(1, world.populationRate ?? 1);
  const urbanization = Math.max(1, world.urbanization ?? 1);

  for (const cellId of world.pack.cells.i) {
    if (world.pack.cells.h[cellId] < 20 || world.pack.cells.state[cellId] !== stateId) continue;
    const marketId = marketColumn[cellId];
    if (!byId.has(marketId)) continue;
    populationByMarket.set(
      marketId,
      (populationByMarket.get(marketId) ?? 0) + world.pack.cells.pop[cellId] * populationRate
    );
  }
  for (const burg of world.pack.burgs) {
    if (!burg.i || burg.removed || (burg.state ?? 0) !== stateId || !burg.market || !byId.has(burg.market)) continue;
    populationByMarket.set(
      burg.market,
      (populationByMarket.get(burg.market) ?? 0) + (burg.population ?? 0) * populationRate * urbanization
    );
  }

  return [...populationByMarket.entries()]
    .map(([marketId, population]) => {
      const market = byId.get(marketId);
      if (!market || population <= 0) return null;
      return {
        market,
        population,
        provisionBags: 0,
        livestockBags: Array.from(world.pack.cells.i).reduce(
          (sum, id) =>
            sum +
            (world.pack.cells.h[id] >= 20 && world.pack.cells.state[id] === stateId && marketColumn[id] === marketId
              ? livestockSalt(id).purchase
              : 0),
          0
        ),
        processingBags:
          ((market.saltProcessingForecastBags ?? 0) * population) / Math.max(1, getMarketPopulation(marketId)),
        householdBags: (population * getHouseholdSaltKgPerPersonYear()) / SALT_KILOGRAMS_PER_BAG / 12
      };
    })
    .filter((demand): demand is MarketDemand => demand !== null)
    .map(demand => ({ ...demand, provisionBags: demand.householdBags + demand.livestockBags + demand.processingBags }))
    .sort((a, b) => a.market.i - b.market.i);
}

function getSaltworkKind(cellId: number): Saltworks["kind"] {
  if (hasSaltSourceWaterAccess(cellId)) return "saltPan";
  // Evaporite is a geological candidate, not a conversion of saltpeter into edible Salt.
  const deposit = getMineralDeposits().find(d => d.cell === cellId && d.type === "evaporite");
  return deposit?.groundwaterPressure && deposit.groundwaterPressure >= 0.5 ? "brineWell" : "rockSaltMine";
}

/** True only for a sea shore or a shore of a feature classified by the host as a salt lake. */
function hasSaltSourceWaterAccess(cellId: number): boolean {
  const { pack } = getWorldContext();
  for (const neighbor of pack.cells.c[cellId] ?? []) {
    if (pack.cells.h[neighbor] >= 20) continue;
    const feature = pack.features?.[pack.cells.f?.[neighbor] ?? 0];
    // Older imported maps can lack feature metadata. Their only water body is treated as sea so
    // saved coastal states do not lose their established saltworks during migration.
    if (!feature) return true;
    if (feature.type === "ocean") return true;
    if (feature.type === "lake" && feature.group === "salt") return true;
  }
  return false;
}

function stateCandidateCells(stateId: number): number[] {
  const world = getWorldContext();
  const marketColumn = getMarketCellColumn();
  const marketIds = new Set(getMarkets().map(market => market.i));
  const candidates: { cellId: number; score: number }[] = [];
  const evaporites = new Set(
    getMineralDeposits()
      .filter(d => d.type === "evaporite")
      .map(d => d.cell)
  );
  for (const cellId of world.pack.cells.i) {
    if (world.pack.cells.h[cellId] < 20 || world.pack.cells.state[cellId] !== stateId) continue;
    if (!marketIds.has(marketColumn[cellId])) continue;
    if (!hasSaltSourceWaterAccess(cellId) && !evaporites.has(cellId)) continue;
    const kind = getSaltworkKind(cellId);
    const score = kind === "saltPan" ? 3 : kind === "rockSaltMine" ? 2 : 1;
    candidates.push({ cellId, score });
  }
  return candidates.sort((a, b) => b.score - a.score || a.cellId - b.cellId).map(candidate => candidate.cellId);
}

function getMarketGood(market: Market, goodId: number, defaultPrice: number): Market["goods"][number] {
  const existing = market.goods[goodId];
  if (existing) return existing;
  const created = { stock: 0, price: defaultPrice };
  market.goods[goodId] = created;
  return created;
}

/** Whole days Salt takes on its route between the two markets (`getSaltRoute`). */
function marketTravelDays(from: Market, to: Market): number {
  if (from.i === to.i) return 0;
  const route = getSaltRoute(from, to);
  return route ? Math.max(1, Math.round(route.durationDays)) : 0;
}

/**
 * World birth (docs/plan/start-provisioning.md §3.2): last year's salt already sits in each market,
 * a reserve of its people's and herds' need, and the works are sized to the herds placed after them.
 */
export function seedWorldBirthSaltStock(): void {
  const salt = getGoods().find(good => good.name === "Salt" && isGoodEnabled(good));
  if (!salt) return;
  const demandsByStateId = new Map<number, MarketDemand[]>();
  for (const state of getWorldContext().pack.states ?? []) {
    if (!state?.i || state.removed) continue;
    demandsByStateId.set(state.i, stateMarketDemands(state.i));
  }
  resizeSaltworksToNeed(getSaltworks(), demandsByStateId);
  const needByMarket = new Map<number, number>();
  for (const demands of demandsByStateId.values())
    for (const demand of demands)
      needByMarket.set(demand.market.i, (needByMarket.get(demand.market.i) ?? 0) + demand.provisionBags);
  for (const market of getMarkets()) {
    const reserve = (needByMarket.get(market.i) ?? 0) * saltReserveMonths();
    if (!(reserve > 0)) continue;
    const good = getMarketGood(market, salt.i, salt.value);
    setStock(good, salt.i, rn(Math.max(good.stock, reserve), 4), "salt.seedReserve");
  }
}

/**
 * The most a market orders from other markets' works: what its people and herds will want over the reserve's months
 * beyond the salt it holds and what its own works can make by then. Each market's pans have their own best months.
 * Ordering the whole reserve in the first month other pans had salt to spare paid the freight of a far haul, several
 * times the salt's cost, and left the market's own pans idle in their season a month later
 * (docs/analytics/salt-price-20261227.md).
 */
export function getFarSaltOrderLimit(
  monthlyNeedBags: number,
  heldBags: number,
  /** What the market's own works can make this month and in each of the reserve's months after it. */
  ownCapacityBags: readonly number[]
): number {
  let limit = 0;
  let made = 0;
  ownCapacityBags.forEach((bags, month) => {
    made += Math.max(0, bags);
    limit = Math.max(limit, monthlyNeedBags * (month + 1) - heldBags - made);
  });
  return limit;
}

function addSaltMarketOutput(market: Market, saltGoodId: number, bags: number): void {
  if (bags <= 0) return;
  const cumulativeIntake = getOrCreateCumulativeMarketIntake();
  if (cumulativeIntake) cumulativeIntake[saltGoodId] = rn((cumulativeIntake[saltGoodId] ?? 0) + bags, 2);
  const marketProduction = getOrCreateMarketGoodProductionTotals();
  if (marketProduction) {
    const key = `${market.i}:${saltGoodId}`;
    marketProduction[key] = rn((marketProduction[key] ?? 0) + bags, 2);
  }
}

function getShipmentImporterStateId(shipment: SaltShipment): number {
  return shipment.importerStateId ?? shipment.stateId ?? 0;
}

function getShipmentExporterStateId(shipment: SaltShipment): number {
  return shipment.exporterStateId ?? shipment.stateId ?? 0;
}

function advanceShipments(
  shipments: readonly SaltShipment[],
  marketsById: ReadonlyMap<number, Market>,
  saltGoodId: number,
  defaultPrice: number
): { inTransit: SaltShipment[]; delivered: SaltShipment[] } {
  const inTransit: SaltShipment[] = [];
  const delivered: SaltShipment[] = [];
  for (const shipment of shipments) {
    if (shipment.status !== "inTransit") continue;
    const remainingDays = Math.max(0, shipment.remainingDays - PRODUCTION_CYCLE_DAYS);
    if (remainingDays > 0) {
      inTransit.push({ ...shipment, remainingDays });
      continue;
    }
    const destination = marketsById.get(shipment.toMarketId);
    if (!destination) continue;
    const destinationGood = getMarketGood(destination, saltGoodId, defaultPrice);
    postStock(destinationGood, saltGoodId, shipment.bags, "salt.arrival", 4);
    delivered.push({ ...shipment, remainingDays: 0, status: "delivered", unitPrice: destinationGood.price });
  }
  return { inTransit, delivered };
}

/** The porters' work of a load of salt sent from one market to another: loaded there and landed here. */
function recordSaltHaulage(source: Market, destination: Market, salt: Good, bags: number): void {
  if (source.i === destination.i) return;
  recordTownHaulage(source, salt, {
    direction: "sink",
    category: "exportDeparture",
    goodId: salt.i,
    units: bags,
    marketId: source.i
  });
  recordTownHaulage(destination, salt, {
    direction: "source",
    category: "importArrival",
    goodId: salt.i,
    units: bags,
    marketId: destination.i
  });
}

/**
 * Annual Salt each producing state's works must make: its own provision plus the whole provision of
 * every landlocked state contracted to it (the nearest producer by travel time).
 */
function annualCapacityNeedByProducer(
  demandsByStateId: ReadonlyMap<number, MarketDemand[]>,
  producerStateIds: readonly number[]
): Map<number, number> {
  const annualCapacityNeedByProducerId = new Map<number, number>();
  for (const stateId of producerStateIds) {
    const annualNeed = (demandsByStateId.get(stateId) ?? []).reduce(
      (sum, demand) => sum + demand.provisionBags * 12,
      0
    );
    annualCapacityNeedByProducerId.set(stateId, annualNeed);
  }
  // A landlocked state's entire normal provision is contracted to the nearest salt-producing
  // country at generation time. The receiving state's works therefore have real export capacity,
  // rather than silently manufacturing only their own domestic ration.
  for (const [stateId, demands] of demandsByStateId) {
    if (producerStateIds.includes(stateId)) continue;
    const annualNeed = demands.reduce((sum, demand) => sum + demand.provisionBags * 12, 0);
    const destination = demands[0]?.market;
    if (!destination || annualNeed <= 0) continue;
    const supplierStateId = producerStateIds
      .map(candidateStateId => ({
        stateId: candidateStateId,
        market: demandsByStateId.get(candidateStateId)?.[0]?.market
      }))
      .filter((candidate): candidate is { stateId: number; market: Market } => candidate.market !== undefined)
      .toSorted(
        (left, right) =>
          marketTravelDays(left.market, destination) - marketTravelDays(right.market, destination) ||
          left.stateId - right.stateId
      )[0]?.stateId;
    if (supplierStateId === undefined) continue;
    annualCapacityNeedByProducerId.set(
      supplierStateId,
      (annualCapacityNeedByProducerId.get(supplierStateId) ?? 0) + annualNeed
    );
  }
  return annualCapacityNeedByProducerId;
}

/**
 * Keeps each producer's installed capacity at the current provision of the states it serves, people and
 * herds, with the operating reserve (docs/plan/salt-supply-calibration.md §3.7). Sized once at
 * generation, capacity missed herds placed later and stayed at the human ration on old saves.
 */
function resizeSaltworksToNeed(
  operations: Saltworks[],
  demandsByStateId: ReadonlyMap<number, MarketDemand[]>,
  marketHostStateById: ReadonlyMap<number, number> = new Map()
): void {
  const producers = [...new Set(operations.filter(o => o.active && o.stateId > 0).map(o => o.stateId))];
  const states = new Map([...demandsByStateId].filter(([stateId]) => stateId > 0).map(([id, d]) => [id, [...d]]));
  // The households of no state order through their market's host state, whose works are sized for them too.
  for (const demand of demandsByStateId.get(0) ?? []) {
    const host = marketHostStateById.get(demand.market.i);
    if (host) states.set(host, [...(states.get(host) ?? []), demand]);
  }
  const need = annualCapacityNeedByProducer(states, producers);
  for (const stateId of producers) {
    const works = operations.filter(o => o.active && o.stateId === stateId);
    const target = (need.get(stateId) ?? 0) * SALTWORK_OPERATING_RESERVE;
    const installed = works.reduce((sum, o) => sum + Math.max(0, o.annualCapacityBags), 0);
    for (const operation of works)
      operation.annualCapacityBags = rn(
        installed > 0 ? (target * Math.max(0, operation.annualCapacityBags)) / installed : target / works.length,
        2
      );
  }
}

/** State-owned saltworks replace Salt's former biome-scatter production. */
export class SaltLogisticsModule {
  generate(): void {
    const operations: Saltworks[] = [];
    const states = getWorldContext().pack.states ?? [];
    const demandsByStateId = new Map<number, MarketDemand[]>();
    for (const state of states) {
      if (!state?.i || state.removed) continue;
      const demands = stateMarketDemands(state.i);
      if (demands.length) demandsByStateId.set(state.i, demands);
    }
    const producerStateIds = [...demandsByStateId.keys()].filter(id => id > 0 && stateCandidateCells(id).length > 0);
    const annualCapacityNeedByProducerId = annualCapacityNeedByProducer(demandsByStateId, producerStateIds);
    for (const stateId of producerStateIds) {
      const demands = demandsByStateId.get(stateId) ?? [];
      const annualNeed = annualCapacityNeedByProducerId.get(stateId) ?? 0;
      if (annualNeed <= 0) continue;

      const candidates = stateCandidateCells(stateId);
      const cells = candidates;
      const validCells = cells.filter((cellId): cellId is number => Number.isInteger(cellId));
      if (!validCells.length) continue;

      const siteCount = Math.min(validCells.length, Math.max(1, Math.ceil(annualNeed / SALTWORK_ANNUAL_CAPACITY_BAGS)));
      const annualCapacityBags = (annualNeed * SALTWORK_OPERATING_RESERVE) / siteCount;
      for (let index = 0; index < siteCount; index++) {
        const cellId = validCells[index];
        const marketId = getMarketCellColumn()[cellId] || demands[0].market.i;
        operations.push({
          i: operations.length + 1,
          stateId,
          owner: { kind: "state", id: stateId },
          marketId,
          cellId,
          kind: getSaltworkKind(cellId),
          annualCapacityBags: rn(annualCapacityBags, 2),
          monthlyOutputBags: 0,
          active: true
        });
      }
    }
    setSaltworks(operations);
    setSaltShipments([]);
    setStateSaltLedgers([]);
  }

  clear(): void {
    setSaltworks([]);
    setSaltShipments([]);
    setStateSaltLedgers([]);
  }

  /**
   * Advances merchant cargo, dispatches only the stock each market can absorb, and records household sales.
   * Processing forecasts follow actual prior recipe inputs; unused capacity never becomes
   * physical stock: the next batch is made only after household sales or recipe inputs create room for it.
   */
  settleMonth(): Map<number, number> {
    const salt = getSaltGood();
    if (!salt) return new Map();
    updateSaltPolicies();
    const production = createSaltProductionBudget();

    for (const market of getMarkets()) {
      market.saltProcessingForecastBags = Math.max(0, market.saltProcessingInputBags ?? 0);
      market.saltProcessingInputBags = 0;
      delete market.saltOrderLimit;
    }
    const marketsById = new Map(getMarkets().map(market => [market.i, market]));
    const committedCash = getOpenAccountCommitments();
    const operations = getSaltworks();
    // Discover inland sources on legacy maps without resetting works, cargo, or installed capacity.
    for (const state of getWorldContext().pack.states ?? []) {
      if (!state?.i || state.removed || operations.some(o => o.stateId === state.i)) continue;
      const cellId = stateCandidateCells(state.i).find(cell => !hasSaltSourceWaterAccess(cell));
      if (cellId === undefined) continue;
      const annualNeed = stateMarketDemands(state.i).reduce((sum, d) => sum + d.provisionBags * 12, 0);
      if (!(annualNeed > 0)) continue;
      operations.push({
        i: Math.max(0, ...operations.map(o => o.i)) + 1,
        stateId: state.i,
        owner: { kind: "state", id: state.i },
        marketId: getMarketCellColumn()[cellId],
        cellId,
        kind: getSaltworkKind(cellId),
        annualCapacityBags: Math.min(SALTWORK_ANNUAL_CAPACITY_BAGS, annualNeed * SALTWORK_OPERATING_RESERVE),
        monthlyOutputBags: 0,
        active: true
      });
    }
    // The debt itself is not spent cash: repay from free cash before it is set aside.
    for (const market of getMarkets())
      settlePayables(market, {
        phase: "salt",
        operations,
        cash: Math.max(0, saltMarketCash(market, committedCash) + saltPayable(market) - 0.02)
      });
    const advanced = advanceShipments(getSaltShipments(), marketsById, salt.i, salt.value);
    const shipments: SaltShipment[] = [...advanced.inTransit, ...advanced.delivered];
    let nextShipmentId = shipments.reduce((maximum, shipment) => Math.max(maximum, shipment.i), 0) + 1;

    for (const operation of operations) {
      operation.monthlyOutputBags = 0;
      operation.monthlyLimitBags = { ordered: 0, capacity: 0, buyerCash: 0, ownerCash: 0, labour: 0, fuel: 0 };
    }

    const ledgers: StateSaltLedger[] = [];
    const demandsByStateId = new Map<number, MarketDemand[]>();
    const marketHostStateById = getMarketHostStates();
    const marketReserveBagsById = new Map<number, number>();
    const pricedNeedBagsById = new Map<number, number>();
    const livestockNeedBagsById = new Map<number, number>();
    const remainingHouseholdByMarket = new Map<number, number>();
    // One month's livestock salt allowance per Market, shared by every state whose herds buy there.
    const livestockAllowanceByMarket = new Map<number, number>();
    for (const state of [
      { i: 0, removed: false },
      ...(getWorldContext().pack.states ?? []).filter(state => state?.i)
    ]) {
      if (state.removed) continue;
      const demands = stateMarketDemands(state.i);
      if (!demands.length && statePopulation(state.i) <= 0) continue;
      demandsByStateId.set(state.i, demands);
      for (const demand of demands) {
        remainingHouseholdByMarket.set(
          demand.market.i,
          (remainingHouseholdByMarket.get(demand.market.i) ?? 0) + demand.householdBags
        );
        pricedNeedBagsById.set(
          demand.market.i,
          (pricedNeedBagsById.get(demand.market.i) ?? 0) + demand.householdBags + demand.processingBags
        );
        livestockNeedBagsById.set(
          demand.market.i,
          (livestockNeedBagsById.get(demand.market.i) ?? 0) + demand.livestockBags
        );
      }
    }
    // A market with people of no state alone takes the state of its nearest works as its host.
    for (const demand of demandsByStateId.get(0) ?? []) {
      if (marketHostStateById.has(demand.market.i)) continue;
      let nearest: Saltworks | undefined;
      let days = Number.POSITIVE_INFINITY;
      for (const operation of operations) {
        if (!operation.active || !(operation.stateId > 0)) continue;
        const source = getMarkets().find(market => market.i === operation.marketId);
        const travel = source ? marketTravelDays(source, demand.market) : Number.POSITIVE_INFINITY;
        if (travel < days || (travel === days && nearest && operation.i < nearest.i))
          [nearest, days] = [operation, travel];
      }
      if (nearest) marketHostStateById.set(demand.market.i, nearest.stateId);
    }
    resizeSaltworksToNeed(operations, demandsByStateId, marketHostStateById);
    const remainingCapacityBySaltworksId = new Map(
      operations.map(operation => [operation.i, production.capacity(operation)])
    );
    // Price, orders, reserves and credit all follow the full physical need: herds take their salt on
    // account and repay from the month's allowance (docs/plan/salt-supply-calibration.md §3.8–3.9).
    const livestockCreditRoomByMarket = new Map<number, number>();
    for (const market of getMarkets()) {
      const need = (pricedNeedBagsById.get(market.i) ?? 0) + (livestockNeedBagsById.get(market.i) ?? 0);
      pricedNeedBagsById.set(market.i, need);
      marketReserveBagsById.set(market.i, need * saltReserveMonths());
      const allowance = getRuralHouseholdWealth(market) * SALT_LIVESTOCK_CASH_SHARE;
      livestockAllowanceByMarket.set(market.i, Math.max(0, allowance - repayRuralSaltReceivable(market, allowance)));
    }
    // Secure each salt-producing state's domestic reserve before landlocked buyers enter the same
    // merchant pool. This makes foreign Salt an actual surplus purchase rather than an implicit levy.
    // Producers go from the best supplied this month (capacity over need) down, and a state buys abroad
    // only from states already served, so it never takes salt a producer still needs for its own
    // (docs/plan/salt-season-trade.md §3.1).
    const monthCapacityByStateId = new Map<number, number>();
    for (const operation of operations)
      if (operation.active)
        monthCapacityByStateId.set(
          operation.stateId,
          (monthCapacityByStateId.get(operation.stateId) ?? 0) + (remainingCapacityBySaltworksId.get(operation.i) ?? 0)
        );
    const supplyRatio = (stateId: number) => {
      const need = (demandsByStateId.get(stateId) ?? []).reduce((sum, demand) => sum + demand.provisionBags, 0);
      return (monthCapacityByStateId.get(stateId) ?? 0) / Math.max(1e-9, need);
    };
    const stateIds = [...demandsByStateId.keys()].sort((left, right) => {
      const leftProduces = operations.some(operation => operation.active && operation.stateId === left);
      const rightProduces = operations.some(operation => operation.active && operation.stateId === right);
      return (
        Number(left === 0) - Number(right === 0) ||
        Number(rightProduces) - Number(leftProduces) ||
        supplyRatio(right) - supplyRatio(left) ||
        left - right
      );
    });
    const servedStateIds = new Set<number>();
    const importsShortfall = getMarketSettings().saltImports === "shortfall";
    for (const market of getMarkets()) {
      priceSalt(market, salt, pricedNeedBagsById.get(market.i) ?? 0);
      market.saltOrderLimit = {
        needBags: pricedNeedBagsById.get(market.i) ?? 0,
        orderedBags: 0,
        filledBags: 0,
        buyerCashBags: 0,
        cash: 0,
        credit: 0
      };
      const price = saltRetailPrice(Math.max(0.0001, market.goods[salt.i]?.price ?? salt.value));
      livestockCreditRoomByMarket.set(
        market.i,
        Math.max(
          0,
          (livestockNeedBagsById.get(market.i) ?? 0) * price * SALT_LIVESTOCK_CREDIT_MONTHS -
            (readClaim(market.marketTreasury, "ruralSaltReceivable") ?? 0)
        )
      );
    }
    const dispatchedShipmentIds = new Set<number>();
    // The herds' body balance for salt (docs/plan/livestock-salt-shortage.md §5.4): each cell's need and natural salt,
    // and the share of each market's and state's livestock salt order that was supplied.
    const bodySaltByCell = new Map<number, CellLivestockSodium>();
    const livestockSuppliedShare = new Map<string, number>();
    for (const stateId of stateIds) {
      const stateOperations = operations.filter(operation => operation.active && operation.stateId === stateId);
      const demands = demandsByStateId.get(stateId) ?? [];
      const inboundBagsByMarketId = new Map<number, number>();
      for (const shipment of shipments) {
        if (shipment.status !== "inTransit" || getShipmentImporterStateId(shipment) !== stateId) continue;
        inboundBagsByMarketId.set(
          shipment.toMarketId,
          (inboundBagsByMarketId.get(shipment.toMarketId) ?? 0) + shipment.bags
        );
      }

      let dispatched = 0;
      let householdSales = 0;
      let householdPaid = 0;
      let saltTaxPaid = 0,
        saltFarmPaid = 0,
        smuggledBags = 0,
        legalBags = 0,
        taxAffordabilityGap = 0;
      let livestockPaid = 0;
      const unmarketedPeople = Math.max(
        0,
        statePopulation(stateId) - demands.reduce((sum, demand) => sum + demand.population, 0)
      );
      const unmarketedHouseholdBags =
        (unmarketedPeople * getHouseholdSaltKgPerPersonYear()) / SALT_KILOGRAMS_PER_BAG / 12;
      let unmetHousehold = unmarketedHouseholdBags;
      let livestockSupplied = 0;
      const livestockTotals = Array.from(getWorldContext().pack.cells.i).reduce(
        (sum, id) => {
          if (getWorldContext().pack.cells.h[id] >= 20 && getWorldContext().pack.cells.state[id] === stateId) {
            const need = livestockSalt(id);
            sum.total += need.total;
            sum.purchase += need.purchase;
            // The body's need and what the grass and salt licks give, in bags (livestock-salt-shortage.md §5.1–§5.2).
            const body = getCellLivestockSodium(id);
            sum.bodyNeed += body.needKg / SALT_KILOGRAMS_PER_BAG;
            sum.natural += (body.grassKg + body.lickKg) / SALT_KILOGRAMS_PER_BAG;
            if (body.needKg > 0) bodySaltByCell.set(id, body);
          }
          return sum;
        },
        { total: 0, natural: 0, purchase: 0, bodyNeed: 0 }
      );
      let livestockUnmet = Math.max(
        0,
        livestockTotals.purchase - demands.reduce((sum, demand) => sum + demand.livestockBags, 0)
      );

      for (const demand of demands) {
        const destinationGood = getMarketGood(demand.market, salt.i, salt.value);
        const needBags = demand.householdBags + demand.processingBags + demand.livestockBags;
        const reserveBags = needBags * saltReserveMonths();
        const inboundBags = inboundBagsByMarketId.get(demand.market.i) ?? 0;
        // A market split between states is stocked by each for its own people: each counts only its
        // share of the stock, or every state would count the whole shelf as its own reserve.
        const stockShare = Math.min(1, needBags / Math.max(1e-9, pricedNeedBagsById.get(demand.market.i) ?? 0));
        let remaining = Math.max(
          0,
          demand.householdBags + demand.livestockBags + reserveBags - destinationGood.stock * stockShare - inboundBags
        );
        // Households of no state order through the state most of the market's people belong to, from its works; in a
        // market of no state at all, through the state of the nearest works (docs/plan/livestock-salt-shortage.md §8,
        // decided 2026-12-19). Before, they ordered nothing and their market's herds went without salt.
        const byTravel = (left: Saltworks, right: Saltworks) => {
          const leftMarket = marketsById.get(left.marketId);
          const rightMarket = marketsById.get(right.marketId);
          return (
            marketTravelDays(leftMarket ?? demand.market, demand.market) -
              marketTravelDays(rightMarket ?? demand.market, demand.market) || left.i - right.i
          );
        };
        const foreignOperations = () =>
          operations
            .filter(
              operation =>
                operation.active &&
                operation.stateId !== stateId &&
                getWorldContext().pack.states[operation.stateId]?.i &&
                !getWorldContext().pack.states[operation.stateId].removed &&
                (!importsShortfall || !stateOperations.length || servedStateIds.has(operation.stateId))
            )
            .toSorted(byTravel);
        // Own works first; abroad when there are none, or for the shortfall with `saltImports` shortfall.
        const neutralHost = stateId === 0 ? (marketHostStateById.get(demand.market.i) ?? 0) : 0;
        const supplierOperations =
          stateId === 0
            ? operations.filter(operation => operation.active && operation.stateId === neutralHost).toSorted(byTravel)
            : !stateOperations.length
              ? foreignOperations()
              : [...stateOperations.toSorted(byTravel), ...(importsShortfall ? foreignOperations() : [])];

        const homeStateId = stateId || neutralHost;
        const ownWorks = supplierOperations.filter(
          operation => operation.marketId === demand.market.i && operation.stateId === homeStateId
        );
        let farOrderLimit = getFarSaltOrderLimit(
          needBags,
          destinationGood.stock * stockShare + inboundBags,
          Array.from({ length: Math.ceil(saltReserveMonths()) + 1 }, (_, ahead) =>
            ownWorks.reduce((sum, operation) => sum + production.seasonCapacity(operation, ahead), 0)
          )
        );

        // First release historical surplus. A source market retains its own reserve, so rebalancing old
        // stock cannot starve the city that hosts a saltworks or export a producer state's ration.
        for (const operation of supplierOperations) {
          if (remaining <= 0) break;
          const source = marketsById.get(operation.marketId);
          if (!source) continue;
          const sourceGood = getMarketGood(source, salt.i, salt.value);
          const sourceReserve = marketReserveBagsById.get(source.i) ?? 0;
          const travelDays = marketTravelDays(source, demand.market);
          const freight = saltFreightPerBag(source, demand.market, salt);
          const quote = Math.max(0.0001, sourceGood.price);
          const cashLimit =
            source.i === demand.market.i
              ? Infinity
              : Math.max(0, saltMarketCash(demand.market, committedCash) - 0.02) / (quote + freight);
          const isFar = source.i !== demand.market.i;
          const wanted = isFar ? Math.min(remaining, farOrderLimit) : remaining;
          const bags = Math.min(wanted, Math.max(0, sourceGood.stock - sourceReserve), cashLimit);
          if (bags <= 0) continue;
          if (isFar) farOrderLimit -= bags;
          postStock(sourceGood, salt.i, -bags, "salt.dispatch", 4);
          recordSaltHaulage(source, demand.market, salt, bags);
          remaining -= bags;
          dispatched += bags;
          const payment = paySaltWholesale(operation, source, demand.market, stateId, bags, quote, freight, false);
          if (source.i !== demand.market.i)
            recordSaltLanding(
              demand.market,
              salt,
              bags,
              quote + freight,
              destinationGood.stock + (inboundBagsByMarketId.get(demand.market.i) ?? 0)
            );
          const shipment: SaltShipment = {
            i: nextShipmentId++,
            exporterStateId: operation.stateId,
            importerStateId: stateId,
            saltworksId: operation.i,
            ...(getWorldContext().pack.states[operation.stateId]?.saltPolicy?.mode === "monopoly"
              ? { monopolyStateId: operation.stateId }
              : {}),
            fromMarketId: source.i,
            toMarketId: demand.market.i,
            bags: rn(bags, 4),
            wholesalePaid: payment.goods,
            freightPaid: payment.freight,
            travelDays,
            remainingDays: travelDays,
            status: travelDays === 0 ? "delivered" : "inTransit",
            unitPrice: destinationGood.price
          };
          if (shipment.status === "delivered") postStock(destinationGood, salt.i, bags, "salt.arrival", 4);
          else {
            inboundBagsByMarketId.set(demand.market.i, (inboundBagsByMarketId.get(demand.market.i) ?? 0) + bags);
          }
          shipments.push(shipment);
          dispatchedShipmentIds.add(shipment.i);
        }

        // Make only the shortfall that existing domestic stock could not cover, limited by each
        // saltwork's sustainable monthly capacity. This is what prevents unused preservation capacity
        // from accumulating indefinitely at the origin market.
        demand.market.saltOrderLimit ??= {
          needBags: 0,
          orderedBags: 0,
          filledBags: 0,
          buyerCashBags: 0,
          cash: 0,
          credit: 0
        };
        const orderLimit = demand.market.saltOrderLimit;
        const orderedBags = remaining;
        let firstQuote = true;
        for (const operation of supplierOperations) {
          if (remaining <= 0) break;
          const source = marketsById.get(operation.marketId);
          if (!source) continue;
          const remainingCapacity = remainingCapacityBySaltworksId.get(operation.i) ?? 0;
          const freight = saltFreightPerBag(source, demand.market, salt);
          // Inelastic provision is fulfilled when funded; a low retail quote does not erase need.
          // Require cost recovery for new wholesale batches, not a speculative profit maximizer. The works sell
          // from the value at the source's price levels, not its retail price: that rose with the far hauls'
          // landed cost and the works sold at three times their cost (labor-per-good.md §10.36). Above their
          // wages and fuel the owner keeps the rent of the pans, about a tenth of the salt's worth (§10.38).
          const quote = Math.max(
            salt.value * 0.5,
            getSaltValuePrice(source, salt) * 0.8,
            production.unitCost(operation) / (1 - getMarketSettings().saltworksRentShare)
          );
          const cash = Math.max(0, saltMarketCash(demand.market, committedCash) - 0.02);
          const credit = saltCreditRoom(
            demand.market,
            (demand.householdBags + demand.processingBags + demand.livestockBags) * (quote + freight),
            stockShare
          );
          const cashLimit = (cash + credit) / (quote + freight);
          if (firstQuote) {
            orderLimit.cash += cash;
            orderLimit.credit += credit;
            firstQuote = false;
          }
          const limits = operation.monthlyLimitBags;
          const isFar = source.i !== demand.market.i;
          const wanted = isFar ? Math.min(remaining, Math.max(0, farOrderLimit)) : remaining;
          const afterCapacity = Math.min(wanted, remainingCapacity);
          if (limits) {
            limits.ordered += wanted;
            limits.capacity += wanted - afterCapacity;
            limits.buyerCash += afterCapacity - Math.min(afterCapacity, cashLimit);
          }
          const output = production.produce(operation, Math.min(wanted, remainingCapacity, cashLimit), {
            pricePerBag: quote,
            freightPerBag: freight,
            buyerCash: cash
          });
          if (output <= 0) continue;
          const payment = paySaltWholesale(
            operation,
            source,
            demand.market,
            stateId,
            output,
            quote,
            freight,
            true,
            cash
          );
          recordSaltLanding(
            demand.market,
            salt,
            output,
            quote + freight,
            destinationGood.stock + (inboundBagsByMarketId.get(demand.market.i) ?? 0)
          );
          const sourceGood = getMarketGood(source, salt.i, salt.value);
          postStock(sourceGood, salt.i, output, "salt.production", 4);
          operation.monthlyOutputBags = rn(operation.monthlyOutputBags + output, 4);
          addSaltMarketOutput(source, salt.i, output);
          recordGoodFlow({
            direction: "source",
            category: "mineSupply",
            goodId: salt.i,
            units: output,
            marketId: source.i
          });

          postStock(sourceGood, salt.i, -output, "salt.dispatch", 4);
          recordSaltHaulage(source, demand.market, salt, output);
          remainingCapacityBySaltworksId.set(operation.i, Math.max(0, remainingCapacity - output));
          remaining -= output;
          if (isFar) farOrderLimit -= output;
          dispatched += output;
          const travelDays = marketTravelDays(source, demand.market);
          const shipment: SaltShipment = {
            i: nextShipmentId++,
            exporterStateId: operation.stateId,
            importerStateId: stateId,
            saltworksId: operation.i,
            ...(getWorldContext().pack.states[operation.stateId]?.saltPolicy?.mode === "monopoly"
              ? { monopolyStateId: operation.stateId }
              : {}),
            fromMarketId: source.i,
            toMarketId: demand.market.i,
            bags: rn(output, 4),
            sellerOwner: { ...getSaltworksOperator(operation) },
            wholesalePaid: payment.goods,
            freightPaid: payment.freight,
            travelDays,
            remainingDays: travelDays,
            status: travelDays === 0 ? "delivered" : "inTransit",
            unitPrice: destinationGood.price
          };
          if (shipment.status === "delivered") postStock(destinationGood, salt.i, output, "salt.arrival", 4);
          else inboundBagsByMarketId.set(demand.market.i, (inboundBagsByMarketId.get(demand.market.i) ?? 0) + output);
          shipments.push(shipment);
          dispatchedShipmentIds.add(shipment.i);
        }
        if (orderedBags > 0) {
          // What the works could still have made of the order, had the buyer paid: from afar no more than it asked there.
          const left = (far: boolean) =>
            supplierOperations.reduce(
              (sum, operation) =>
                (operation.marketId !== demand.market.i) === far
                  ? sum + (remainingCapacityBySaltworksId.get(operation.i) ?? 0)
                  : sum,
              0
            );
          const capacityLeft = left(false) + Math.min(left(true), Math.max(0, farOrderLimit));
          orderLimit.orderedBags += orderedBags;
          orderLimit.filledBags += orderedBags - Math.max(0, remaining);
          orderLimit.buyerCashBags += Math.min(Math.max(0, remaining), capacityLeft);
        }

        const purchase = buyHouseholdSalt(
          demand.market,
          stateId,
          demand.householdBags,
          destinationGood.stock,
          saltRetailPrice(destinationGood.price)
        );
        const sold = purchase.bags;
        householdPaid += purchase.paid;
        saltTaxPaid += purchase.tax;
        saltFarmPaid += purchase.farm;
        smuggledBags += purchase.smuggled;
        legalBags += purchase.legal;
        taxAffordabilityGap += purchase.affordabilityGap;
        postStock(destinationGood, salt.i, -sold, "salt.householdSale", 4);
        householdSales += sold;
        unmetHousehold += Math.max(0, demand.householdBags - sold);
        if (sold > 0) {
          recordGoodFlow({
            direction: "sink",
            category: "householdFood",
            goodId: salt.i,
            units: sold,
            marketId: demand.market.i
          });
        }
        const pendingHouseholds = Math.max(
          0,
          (remainingHouseholdByMarket.get(demand.market.i) ?? 0) - demand.householdBags
        );
        remainingHouseholdByMarket.set(demand.market.i, pendingHouseholds);
        const livestockAllowance = livestockAllowanceByMarket.get(demand.market.i) ?? 0;
        const livestockCredit = livestockCreditRoomByMarket.get(demand.market.i) ?? 0;
        const livestockPrice = saltRetailPrice(destinationGood.price);
        const livestockLimit = Math.min(
          demand.livestockBags,
          Math.max(0, destinationGood.stock - pendingHouseholds),
          (livestockAllowance + livestockCredit) / Math.max(0.0001, livestockPrice)
        );
        const livestockBill = saltInvoice(livestockLimit * livestockPrice);
        const paid = debitRuralHouseholdWealth(
          demand.market,
          Math.min(livestockBill, livestockAllowance),
          "salt.livestock"
        );
        const owed = Math.min(livestockCredit, Math.max(0, livestockBill - paid));
        const livestock = livestockBill > 0 ? (livestockLimit * (paid + owed)) / livestockBill : 0;
        livestockAllowanceByMarket.set(demand.market.i, Math.max(0, livestockAllowance - paid));
        livestockCreditRoomByMarket.set(demand.market.i, Math.max(0, livestockCredit - owed));
        livestockPaid += paid;
        demand.market.marketTreasury ??= { balance: 0 };
        postMarketCash(demand.market.marketTreasury, paid, "salt.livestockSale", null);
        // The part taken on account is the market's too, owed by the farms (ruralSaltReceivable).
        observeMarketGoodMoney({
          marketId: demand.market.i,
          goodId: salt.i,
          channel: "salt.livestockSale",
          amount: paid + owed,
          units: livestock
        });
        if (owed > 0)
          writeClaim(
            demand.market.marketTreasury,
            "ruralSaltReceivable",
            rn((readClaim(demand.market.marketTreasury, "ruralSaltReceivable") ?? 0) + owed, 2)
          );
        postStock(destinationGood, salt.i, -livestock, "salt.livestockSale", 4);
        livestockSupplied += livestock;
        livestockUnmet += demand.livestockBags - livestock;
        if (demand.livestockBags > 0)
          livestockSuppliedShare.set(`${demand.market.i}:${stateId}`, Math.min(1, livestock / demand.livestockBags));
        if (livestock > 0)
          recordGoodFlow({
            direction: "sink",
            category: "livestockFeed",
            goodId: salt.i,
            units: livestock,
            marketId: demand.market.i
          });
      }

      const population = statePopulation(stateId);
      const delivered = shipments
        .filter(shipment => shipment.status === "delivered" && getShipmentImporterStateId(shipment) === stateId)
        .reduce((sum, shipment) => sum + shipment.bags, 0);
      const inTransit = shipments
        .filter(shipment => shipment.status === "inTransit" && getShipmentImporterStateId(shipment) === stateId)
        .reduce((sum, shipment) => sum + shipment.bags, 0);
      ledgers.push({
        stateId,
        population: rn(population, 0),
        monthlyHouseholdPaid: rn(householdPaid, 2),
        monthlySaltTaxPaid: rn(saltTaxPaid, 2),
        monthlySaltTaxFarmPaid: rn(saltFarmPaid, 2),
        monthlySaltTaxNet: rn(saltTaxPaid - saltFarmPaid, 2),
        monthlySmuggledBags: rn(smuggledBags, 4),
        monthlyLegalHouseholdBags: rn(legalBags, 4),
        monthlyTaxAffordabilityGapBags: rn(taxAffordabilityGap, 4),
        monthlyUnmetQuotaBags: getWorldContext().pack.states[stateId]?.saltPolicy?.compulsoryPurchase
          ? rn(unmetHousehold + smuggledBags, 4)
          : 0,
        monthlyLivestockPaid: rn(livestockPaid, 2),
        unmarketedPeople: rn(unmarketedPeople, 0),
        monthlyProcessingForecastBags: rn(
          demands.reduce((sum, demand) => sum + demand.processingBags, 0),
          4
        ),
        monthlyLivestockTotalRequirementBags: rn(livestockTotals.total, 4),
        monthlyLivestockNaturalBags: rn(livestockTotals.natural, 4),
        monthlyLivestockBodyNeedBags: rn(livestockTotals.bodyNeed, 4),
        monthlyLivestockDemandBags: rn(livestockSupplied + livestockUnmet, 4),
        monthlyLivestockSuppliedBags: rn(livestockSupplied, 4),
        monthlyUnmetLivestockBags: rn(livestockUnmet, 4),
        monthlyProvisionBags: rn(
          demands.reduce((sum, demand) => sum + demand.provisionBags, 0) +
            unmarketedHouseholdBags +
            Math.max(0, livestockTotals.purchase - demands.reduce((sum, demand) => sum + demand.livestockBags, 0)),
          4
        ),
        monthlyHouseholdDemandBags: rn(
          demands.reduce((sum, demand) => sum + demand.householdBags, 0) + unmarketedHouseholdBags,
          4
        ),
        monthlyOutputBags: rn(
          stateOperations.reduce((sum, operation) => sum + operation.monthlyOutputBags, 0),
          4
        ),
        monthlyDispatchedBags: rn(dispatched, 4),
        monthlyDeliveredBags: rn(delivered, 4),
        monthlyImportedBags: rn(
          shipments
            .filter(
              shipment =>
                dispatchedShipmentIds.has(shipment.i) &&
                getShipmentImporterStateId(shipment) === stateId &&
                getShipmentExporterStateId(shipment) !== stateId
            )
            .reduce((sum, shipment) => sum + shipment.bags, 0),
          4
        ),
        monthlyExportedBags: rn(
          shipments
            .filter(
              shipment =>
                dispatchedShipmentIds.has(shipment.i) &&
                getShipmentExporterStateId(shipment) === stateId &&
                getShipmentImporterStateId(shipment) !== stateId
            )
            .reduce((sum, shipment) => sum + shipment.bags, 0),
          4
        ),
        monthlyHouseholdSalesBags: rn(householdSales, 4),
        monthlyUnmetHouseholdBags: rn(unmetHousehold, 4),
        inTransitBags: rn(inTransit, 4),
        saltworksIds: stateOperations.map(operation => operation.i)
      });
      servedStateIds.add(stateId);
    }
    settleHerdSaltBalance(bodySaltByCell, livestockSuppliedShare);
    for (const ledger of ledgers) {
      ledger.monthlyImportsPaid = rn(
        shipments
          .filter(
            sh =>
              dispatchedShipmentIds.has(sh.i) &&
              getShipmentImporterStateId(sh) === ledger.stateId &&
              getShipmentExporterStateId(sh) !== ledger.stateId
          )
          .reduce((sum, sh) => sum + (sh.wholesalePaid ?? 0), 0),
        2
      );
      ledger.monthlyExportsReceived = rn(
        shipments
          .filter(
            sh =>
              dispatchedShipmentIds.has(sh.i) &&
              getShipmentExporterStateId(sh) === ledger.stateId &&
              getShipmentImporterStateId(sh) !== ledger.stateId
          )
          .reduce((sum, sh) => sum + (sh.wholesalePaid ?? 0), 0),
        2
      );
      ledger.monthlyOutputBags = rn(
        operations
          .filter(operation => operation.active && operation.stateId === ledger.stateId)
          .reduce((sum, operation) => sum + operation.monthlyOutputBags, 0),
        4
      );
      ledger.monthlyDispatchedBags = rn(
        shipments
          .filter(
            shipment => dispatchedShipmentIds.has(shipment.i) && getShipmentExporterStateId(shipment) === ledger.stateId
          )
          .reduce((sum, shipment) => sum + shipment.bags, 0),
        4
      );
      ledger.monthlyImportedBags = rn(
        shipments
          .filter(
            shipment =>
              dispatchedShipmentIds.has(shipment.i) &&
              getShipmentImporterStateId(shipment) === ledger.stateId &&
              getShipmentExporterStateId(shipment) !== ledger.stateId
          )
          .reduce((sum, shipment) => sum + shipment.bags, 0),
        4
      );
      ledger.monthlyExportedBags = rn(
        shipments
          .filter(
            shipment =>
              dispatchedShipmentIds.has(shipment.i) &&
              getShipmentExporterStateId(shipment) === ledger.stateId &&
              getShipmentImporterStateId(shipment) !== ledger.stateId
          )
          .reduce((sum, shipment) => sum + shipment.bags, 0),
        4
      );
    }
    for (const ledger of ledgers) {
      const state = getWorldContext().pack.states[ledger.stateId];
      if (state?.i && !state.removed) settleSaltResistance(state, ledger);
    }
    setSaltShipments(shipments);
    setStateSaltLedgers(ledgers.toSorted((left, right) => left.stateId - right.stateId));
    return production.charged;
  }
}

export const SaltLogistics = new SaltLogisticsModule();
